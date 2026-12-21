"""Phase 3a: backend parity. The same deterministic scenario is played through
the real API on the JSON backend and on PostgreSQL; every response, the final
stored data (byte for byte, as the JSON backend writes it) and the attempt
journal must be identical.

Determinism: a fake clock for the attempt service, numbered attempt IDs,
fixed timestamps, and a fixed random seed for question generation.
Synthetic data only.
"""

from __future__ import annotations

import copy
import itertools
import json
import random
import uuid

import pytest
from fastapi.testclient import TestClient

from dinsii import attempts as attempts_module
from dinsii import mastery, storage
from dinsii.api import create_app
from dinsii.migrate import render
from dinsii.storage import StorageUnavailableError
from tests.conftest import correct_answer_for
from tests.pg_support import make_backend, pg_server  # noqa: F401  (fixtures)
from tests.test_repository_contract import SEED


class _Env:
    """Fake clock + deterministic IDs/timestamps, reset for each backend run."""

    def __init__(self, monkeypatch):
        self.mp = monkeypatch

    def reset(self) -> None:
        # Anchored at real time: Attempt's default timestamps use the real
        # clock, and rounds must not look expired. Only time DIFFERENCES
        # (response times) reach the stored data, and those are fixed steps.
        import time as real_time
        clock = {"t": float(int(real_time.time()))}
        ids = itertools.count(1)
        stamps = itertools.count(1)

        class FakeTime:
            @staticmethod
            def time() -> float:
                clock["t"] += 1.25
                return clock["t"]

        def fake_now() -> str:
            n = next(stamps)
            return f"2026-12-16T{n // 3600 % 24:02d}:{n // 60 % 60:02d}:{n % 60:02d}+00:00"

        self.mp.setattr(attempts_module, "time", FakeTime)
        self.mp.setattr(attempts_module.uuid, "uuid4", lambda: uuid.UUID(int=next(ids)))
        self.mp.setattr(mastery, "utc_now", fake_now)
        self.mp.setattr(storage, "utc_now", fake_now)
        random.seed(20261216)


def play_scenario(repo, env: _Env) -> tuple[list, dict]:
    env.reset()
    log: list = []
    seen = {"pending": 0, "resumed": 0, "quarantine_409": 0, "stage_ups": 0}
    app = create_app(repository=repo, backup_on_start=False)
    client = TestClient(app)

    def rec(response):
        log.append((response.request.method, response.request.url.path, response.status_code, response.json()))
        return response

    def answer_round(c, a, aid, sid, rnd, start_at=1, stop_after=12):
        for q in range(start_at, stop_after + 1):
            rec(c.get(f"/api/attempts/{aid}/question"))
            if q == 3:
                rec(c.get(f"/api/attempts/{aid}/hint"))
            correct = rnd >= 3 or (rnd * 7 + q) % 5 != 0
            answer = correct_answer_for(a, aid) if correct else "999999"
            body = rec(c.post(f"/api/attempts/{aid}/answer", json={"question_number": q, "answer": answer})).json()
            if body.get("save_status") == "pending_save":
                seen["pending"] += 1

    rec(client.post("/api/students", json={"student_id": "P-1", "student_name": "Kabir", "class_level": "2"}))
    for rnd in range(5):
        start = rec(client.post("/api/students/P-1/attempts")).json()
        aid = start["attempt_id"]
        if rnd == 1:  # leave and come back mid-round
            answer_round(client, app, aid, "P-1", rnd, 1, 6)
            seen["resumed"] += rec(client.post("/api/students/P-1/attempts")).json()["resumed"]
            answer_round(client, app, aid, "P-1", rnd, 7, 12)
        else:
            answer_round(client, app, aid, "P-1", rnd)
        results = rec(client.get(f"/api/attempts/{aid}/results")).json()
        seen["stage_ups"] += bool(results.get("stage_completed"))
        rec(client.post(f"/api/attempts/{aid}/finalize"))  # idempotent: no second application

    # Quarantined profile: refused everywhere, kept unchanged.
    for response in (client.post("/api/students/Q/attempts"), client.get("/api/students/Q"),
                     client.post("/api/students", json={"student_id": "Q", "student_name": "x", "class_level": "1"})):
        seen["quarantine_409"] += rec(response).status_code == 409

    # A save that fails once: the round waits (pending_save), then saves once.
    real = repo.student_transaction
    failures = {"left": 1}

    def flaky(student_id):
        if failures["left"]:
            failures["left"] -= 1
            raise StorageUnavailableError("simulated outage")
        return real(student_id)

    repo.student_transaction = flaky
    try:
        aid = rec(client.post("/api/students/A1/attempts")).json()["attempt_id"]
        answer_round(client, app, aid, "A1", 4)
        rec(client.get(f"/api/attempts/{aid}/results"))       # 409 save_pending
    finally:
        del repo.student_transaction
    rec(client.post(f"/api/attempts/{aid}/finalize"))           # saved now
    rec(client.post(f"/api/attempts/{aid}/finalize"))           # and only once

    # Restart mid-round: a new app on the same storage resumes the round.
    aid = rec(client.post("/api/students/B2/attempts")).json()["attempt_id"]
    answer_round(client, app, aid, "B2", 4, 1, 5)
    app2 = create_app(repository=repo, backup_on_start=False)
    client2 = TestClient(app2)
    resumed = rec(client2.post("/api/students/B2/attempts")).json()
    seen["resumed"] += resumed["resumed"] and resumed["attempt_id"] == aid
    answer_round(client2, app2, aid, "B2", 4, 6, 12)
    rec(client2.get(f"/api/attempts/{aid}/results"))

    for path in ("/api/health", "/api/students/P-1", "/api/students/P-1/progress", "/api/students/A1",
                 "/api/students/B2"):
        rec(client2.get(path))
    journal = {aid: {k: v for k, v in rec.items() if k not in ("created_at", "updated_at")}
               for aid, rec in repo.attempt_journal().read_all().items()}  # absolute clock values
    final = {"render": render(repo.load()), "journal": journal, "seen": seen}
    return log, final


def test_json_and_postgres_behave_identically(request, tmp_path, monkeypatch):
    env = _Env(monkeypatch)
    json_repo = make_backend("json", request, tmp_path, copy.deepcopy(SEED))
    pg_repo = make_backend("postgres", request, tmp_path, copy.deepcopy(SEED))

    json_log, json_final = play_scenario(json_repo, env)
    pg_log, pg_final = play_scenario(pg_repo, env)

    # The scenario really exercised the paths it claims to.
    seen = json_final["seen"]
    assert seen == {"pending": 1, "resumed": 2, "quarantine_409": 3, "stage_ups": seen["stage_ups"]}
    assert seen["stage_ups"] >= 1
    assert len(json_log) > 200

    assert len(pg_log) == len(json_log)
    for i, (a, b) in enumerate(zip(json_log, pg_log)):
        assert a == b, f"response {i} differs: {a[:3]} vs {b[:3]}"
    assert pg_final == json_final
    # The JSON file on disk is byte-identical to PostgreSQL's export.
    assert json_repo.path.read_text(encoding="utf-8") == pg_final["render"]
    stored = json.loads(pg_final["render"])
    assert stored["students"]["Q"] == {"student_id": "Q", "stage_index": -1}
    assert stored["students"]["A1"]["attempt_history"][1] == "a malformed entry that must survive"
    aids = [h["attempt_id"] for s in stored["students"].values() if isinstance(s, dict)
            for h in s.get("attempt_history", []) if isinstance(h, dict) and "attempt_id" in h]
    assert len(aids) == len(set(aids))  # every round applied exactly once
