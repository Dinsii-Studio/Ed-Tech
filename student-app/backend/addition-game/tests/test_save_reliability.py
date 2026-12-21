"""C1 regression tests: a round is only ever reported as saved (with mastery
or unlocks) after the progress file was actually written."""

from __future__ import annotations

import json
import threading

import pytest
from fastapi.testclient import TestClient

# Student App integration: the terminal CLI (dinsii_addition_game_FIXED.py) is
# deliberately not copied. Its tests skip explicitly (see the skipped test_cli_* tests).
from dinsii.api import create_app
from dinsii.storage import ProgressStore, StorageUnavailableError
from tests.conftest import correct_answer_for


class Disk:
    """Switchable write failure on a store (simulates OneDrive/AV/disk full)."""

    def __init__(self, store):
        self.store, self.real, self.writes = store, store._write, 0

    def fail(self):
        def boom(data):
            raise StorageUnavailableError("simulated: file locked by sync client")
        self.store._write = boom

    def heal(self):
        def counted(data):
            self.writes += 1
            self.real(data)
        self.store._write = counted


@pytest.fixture
def env(progress_path):
    app = create_app(progress_path, backup_on_start=False)
    client = TestClient(app, raise_server_exceptions=False)
    return app, client, Disk(app.state.store), progress_path


def play_to_last(app, client, student="83", correct=12):
    aid = client.post(f"/api/students/{student}/attempts").json()["attempt_id"]
    for n in range(1, 12):
        client.get(f"/api/attempts/{aid}/question")
        ans = correct_answer_for(app, aid) if n <= correct else "wrong"
        assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": n, "answer": ans}).status_code == 200
    client.get(f"/api/attempts/{aid}/question")
    return aid, correct_answer_for(app, aid)


def on_disk(path, sid="83"):
    return json.loads(path.read_text())["students"][sid]


def test_save_failure_is_reported_and_nothing_claims_success(env):
    app, client, disk, path = env
    before = path.read_bytes()
    aid, last = play_to_last(app, client)
    disk.fail()
    r = client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last})
    assert r.status_code == 200  # the child still gets feedback for the answer
    assert r.json()["finished"] and r.json()["save_status"] == "pending_save"
    res = client.get(f"/api/attempts/{aid}/results")
    assert res.status_code == 409 and res.json()["code"] == "save_pending"
    fin = client.post(f"/api/attempts/{aid}/finalize")
    assert fin.status_code == 503 and fin.json()["code"] == "storage_busy"
    assert "mastery" not in json.dumps(res.json()) + json.dumps(fin.json())
    assert path.read_bytes() == before  # nothing half-written


def test_retry_after_failure_saves_exactly_once(env):
    app, client, disk, path = env
    aid, last = play_to_last(app, client)
    disk.fail()
    client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last})
    client.post(f"/api/attempts/{aid}/finalize")
    disk.heal()
    fin = client.post(f"/api/attempts/{aid}/finalize").json()
    assert fin["saved"] and fin["save_status"] == "saved" and fin["mastery_after"] == 75.0
    again = client.post(f"/api/attempts/{aid}/finalize").json()
    assert again == fin and disk.writes == 1  # idempotent: no second write
    assert client.get(f"/api/attempts/{aid}/results").json() == fin
    profile = on_disk(path)
    assert profile["stage_progress"] == 75.0 and profile["total_attempts"] == 3
    assert len(profile["attempt_history"]) == 3


def test_concurrent_finalize_calls_apply_mastery_once(env):
    app, client, disk, path = env
    aid, last = play_to_last(app, client)
    disk.fail()
    client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last})
    disk.heal()
    barrier, codes = threading.Barrier(10), []

    def hit():
        barrier.wait()
        codes.append(client.post(f"/api/attempts/{aid}/finalize").status_code)

    threads = [threading.Thread(target=hit) for _ in range(10)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert codes == [200] * 10 and disk.writes == 1
    assert on_disk(path)["total_attempts"] == 3


def test_unlock_is_not_shown_until_saved(env):
    app, client, disk, path = env
    with app.state.store.transaction() as data:  # one perfect round already banked
        data["students"]["7316"]["stage_progress"] = 50.0
    aid, last = play_to_last(app, client, "7316")
    disk.fail()
    client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last})
    assert client.get("/api/students/7316").json()["stage_number"] == 4
    assert client.get(f"/api/attempts/{aid}/results").status_code == 409
    disk.heal()
    res = client.post(f"/api/attempts/{aid}/finalize").json()
    assert res["stage_completed"] and res["next_stage"]["number"] == 5
    assert client.get("/api/students/7316").json()["stage_number"] == 5


def test_new_round_saves_the_pending_one_first(env):
    app, client, disk, path = env
    aid, last = play_to_last(app, client)
    disk.fail()
    client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last})
    blocked = client.post("/api/students/83/attempts")
    assert blocked.status_code == 409 and blocked.json()["code"] == "save_pending"
    disk.heal()
    started = client.post("/api/students/83/attempts")
    assert started.status_code == 200 and not started.json()["resumed"]
    assert on_disk(path)["stage_progress"] == 75.0  # pending round was saved first
    assert client.get(f"/api/attempts/{aid}/results").json()["saved"] is True


def test_pending_attempt_is_not_purged_by_ttl(env):
    app, client, disk, path = env
    aid, last = play_to_last(app, client)
    disk.fail()
    client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last})
    app.state.attempts.ttl = -1  # everything is "expired"
    disk.heal()
    assert client.post(f"/api/attempts/{aid}/finalize").json()["saved"] is True


def test_not_applied_round_writes_nothing_and_shows_no_mastery(env):
    app, client, disk, path = env
    aid, last = play_to_last(app, client)
    with app.state.store.transaction() as data:  # stage advanced elsewhere (CLI)
        data["students"]["83"]["stage_index"] = 1
        data["students"]["83"]["stage_progress"] = 0.0
    before = path.read_bytes()
    disk.heal()
    client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last})
    res = client.get(f"/api/attempts/{aid}/results").json()
    assert res["saved"] is False and res["save_status"] == "not_applied" and res["note"] == "stage-changed"
    assert res["mastery_gained"] is None and res["mastery_after"] is None and not res["stage_completed"]
    assert disk.writes == 0 and path.read_bytes() == before


def test_successful_round_is_unchanged_behaviour(env):
    app, client, disk, path = env
    disk.heal()
    aid, last = play_to_last(app, client)
    r = client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": last}).json()
    assert r["save_status"] == "saved"
    res = client.get(f"/api/attempts/{aid}/results").json()
    assert res["saved"] and res["mastery_gained"] == 50 and res["mastery_after"] == 75.0


# ------------------------------------------------------------------- CLI

def _cli_inputs(monkeypatch, captured, extra):
    """Answer every question correctly, then feed `extra` to later prompts."""
    real_build = cli.build_stage_questions
    monkeypatch.setattr(cli, "build_stage_questions", lambda st: captured.extend(real_build(st)) or captured)
    script = iter([""] + [None] * 12 + list(extra))
    answered = {"n": 0}

    def fake_input(prompt=""):
        value = next(script)
        if value is None:
            value = captured[answered["n"]].expected_input
            answered["n"] += 1
        return value

    monkeypatch.setattr("builtins.input", fake_input)


def test_cli_retries_a_failed_save_and_reports_only_after_success(progress_path, monkeypatch, capsys):
    cli = pytest.importorskip("dinsii_addition_game_FIXED", reason=(
        "Terminal CLI is not part of the Student App integration (file not copied). "
        "Engine behaviour stays covered by test_retry_after_failure_saves_exactly_once."))
    store = ProgressStore(progress_path)
    real, calls = store._write, {"n": 0}

    def flaky(data):
        calls["n"] += 1
        if calls["n"] == 1:
            raise StorageUnavailableError("simulated lock")
        real(data)

    store._write = flaky
    _cli_inputs(monkeypatch, [], [""])  # press Enter once to retry
    cli.play_attempt(store, "83")
    out = capsys.readouterr().out
    assert "NOT saved yet" in out
    assert out.index("NOT saved yet") < out.index("Mastery gained")  # results only after success
    assert store.get_student("83")["stage_progress"] == 75.0 and store.get_student("83")["total_attempts"] == 3


def test_cli_never_shows_mastery_when_save_is_abandoned(progress_path, monkeypatch, capsys):
    cli = pytest.importorskip("dinsii_addition_game_FIXED", reason=(
        "Terminal CLI is not part of the Student App integration (file not copied). "
        "Engine behaviour stays covered by test_unlock_is_not_shown_until_saved and test_not_applied_round_writes_nothing_and_shows_no_mastery."))
    store = ProgressStore(progress_path)
    before = progress_path.read_bytes()
    store._write = lambda data: (_ for _ in ()).throw(StorageUnavailableError("simulated lock"))
    _cli_inputs(monkeypatch, [], ["q"])
    cli.play_attempt(store, "83")
    out = capsys.readouterr().out
    assert "was NOT saved" in out and "Mastery gained" not in out and "Stage completed" not in out
    assert progress_path.read_bytes() == before
