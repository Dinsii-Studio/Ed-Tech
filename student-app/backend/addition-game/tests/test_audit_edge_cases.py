"""Edge-case tests added by the production-readiness audit (2026-12-15).

Two kinds of test live here:

* Plain tests pin down behaviour the audit verified as CORRECT
  (concurrency, crash safety, backup restore, duplicate protection ...).
* `xfail(strict=True)` tests reproduce CONFIRMED DEFECTS from the audit
  (docs/AUDIT.md). They are expected to fail today; when a defect is fixed
  the test starts passing, pytest reports XPASS-strict as a failure, and the
  fixer must remove the marker. That keeps the backlog honest.
"""

from __future__ import annotations

import itertools
import json
import random
import shutil
import subprocess
import sys
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dinsii.api import create_app
from dinsii.mastery import apply_attempt_result
from dinsii.questions import build_stage_questions
from dinsii.stages import LEARNING_STAGES, count_carries, digit_range
from dinsii.storage import ProgressStore, StorageError
from tests.conftest import correct_answer_for

ROOT = Path(__file__).resolve().parent.parent
TIMES = [1.0] * 12


def defect(reason: str):
    return pytest.mark.xfail(strict=True, reason="AUDIT DEFECT: " + reason)


def _fresh():
    return {"stage_index": 0, "stage_progress": 0.0, "attempts_in_stage": 0,
            "total_attempts": 0, "completed_stages": 0, "attempt_history": []}


def _run(code: str) -> int:
    return subprocess.run([sys.executable, "-c", code], cwd=ROOT, timeout=120).returncode


# =========================== verified correct ===============================

def test_mastery_unlocks_exactly_when_cumulative_score_reaches_24_of_24():
    for seq in itertools.product(range(13), repeat=3):
        profile, unlocked = _fresh(), None
        for i, score in enumerate(seq):
            if profile["stage_index"]:
                break
            if apply_attempt_result(profile, 0, score, TIMES).stage_completed:
                unlocked = i
        expected = next((i for i in range(3) if sum(seq[: i + 1]) >= 24), None)
        assert unlocked == expected, seq


def test_simultaneous_duplicate_submissions_record_one_answer(client, app):
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    client.get(f"/api/attempts/{aid}/question")
    codes, barrier = [], threading.Barrier(20)

    def hit():
        barrier.wait()
        codes.append(client.post(f"/api/attempts/{aid}/answer",
                                 json={"question_number": 1, "answer": "1"}).status_code)

    threads = [threading.Thread(target=hit) for _ in range(20)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(codes) == [200] + [409] * 19
    assert len(app.state.attempts.get(aid).results) == 1


def test_cross_process_writers_never_lose_updates(progress_path):
    code = (f"import sys; sys.path.insert(0, {str(ROOT)!r})\n"
            "from dinsii.storage import ProgressStore\n"
            f"s = ProgressStore({str(progress_path)!r})\n"
            "for _ in range(40):\n"
            "    with s.transaction() as d: d['students']['7316']['total_attempts'] += 1\n")
    procs = [subprocess.Popen([sys.executable, "-c", code]) for _ in range(3)]
    assert all(p.wait(timeout=120) == 0 for p in procs)
    data = ProgressStore(progress_path).load()
    assert data["students"]["7316"]["total_attempts"] == 127  # 7 + 3 x 40
    assert data["students"]["83"]["stage_progress"] == 25.0


def test_writer_killed_mid_write_leaves_original_file_intact(progress_path):
    rc = _run(f"import sys, os; sys.path.insert(0, {str(ROOT)!r})\n"
              "from dinsii.storage import ProgressStore\n"
              "os.replace = lambda *a: os._exit(9)\n"
              f"with ProgressStore({str(progress_path)!r}).transaction() as d:\n"
              "    d['students']['83']['stage_progress'] = 99\n")
    assert rc == 9
    assert ProgressStore(progress_path).get_student("83")["stage_progress"] == 25.0


def test_crashed_lock_holder_does_not_block_others(progress_path):
    _run(f"import sys, os; sys.path.insert(0, {str(ROOT)!r})\n"
         "from dinsii.storage import ProgressStore\n"
         f"with ProgressStore({str(progress_path)!r}).transaction() as d: os._exit(9)\n")
    with ProgressStore(progress_path).transaction() as data:
        data["students"]["83"]["class_level"] = "6"
    assert ProgressStore(progress_path).get_student("83")["class_level"] == "6"


def test_backup_restores_all_students_after_corruption(store, progress_path):
    original = json.loads(progress_path.read_text())
    backup = store.backup("auto")
    progress_path.write_text('{"version": 1, "students": {"20', encoding="utf-8")
    with pytest.raises(StorageError):
        create_app(progress_path, backup_on_start=False)
    shutil.copy(backup, progress_path)
    assert ProgressStore(progress_path).load() == original


def test_request_manipulation_is_rejected(client):
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    client.get(f"/api/attempts/{aid}/question")
    post = lambda body: client.post(f"/api/attempts/{aid}/answer", json=body).status_code  # noqa: E731
    assert post({"question_number": 0, "answer": "1"}) == 422
    assert post({"question_number": 1, "answer": "9" * 201}) == 422
    assert post({"question_number": "1; drop", "answer": "1"}) == 422
    assert post({"answer": "1"}) == 422
    assert client.post("/api/students", content='{"student_id":"x"}',
                       headers={"Content-Type": "text/plain"}).status_code == 422
    # Extra fields cannot set progress.
    r = client.post("/api/students", json={"student_id": "new1", "stage_index": 59, "stage_progress": 100})
    assert r.json()["student"]["stage_number"] == 1 and r.json()["student"]["stage_progress"] == 0


def test_attempt_cannot_be_answered_after_completion(client, app):
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    for n in range(1, 13):
        client.get(f"/api/attempts/{aid}/question")
        client.post(f"/api/attempts/{aid}/answer", json={"question_number": n, "answer": correct_answer_for(app, aid)})
    for n in (1, 12, 13):
        assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": min(n, 12), "answer": "1"}).status_code == 409


# ============================ confirmed defects =============================

# --- C2 (fixed 2026-12-15): 1-digit carry stages are defined by the sum --------

def test_stage_3_offers_varied_questions():
    random.seed(0)
    pairs = {(q.a, q.b) for _ in range(5) for q in build_stage_questions(LEARNING_STAGES[2])}
    assert len(pairs) >= 6
    random.seed(0)
    assert len({(q.a, q.b) for q in build_stage_questions(LEARNING_STAGES[2])}) == 12


@pytest.mark.parametrize("index,low,high", [(2, 10, 13), (3, 14, 18)])
def test_one_digit_carry_stages_follow_the_approved_sum_rule(index, low, high):
    from dinsii.stages import make_operands
    stage = LEARNING_STAGES[index]
    feasible = {(a, b) for a in range(1, 10) for b in range(1, 10) if low <= a + b <= high}
    random.seed(index)
    seen = set()
    for _ in range(4000):
        a, b = make_operands(stage)
        assert 1 <= a <= 9 and 1 <= b <= 9 and low <= a + b <= high and count_carries(a, b) == 1
        seen.add((a, b))
    assert seen == feasible  # every allowed question is reachable


# Former H1 defect (fixed in phase 2): checked with the original loose rule
# (digit width + carry) over every stage; the strict stage_accepts rule is in
# tests/test_stage_alignment.py.
@pytest.mark.parametrize("fmt", ["Order by Size", "Match Pairs", "Compare", "Balance Scale"])
def test_every_displayed_sum_respects_the_stage_objective(fmt):
    def ok(stage, x, y):
        la, ha = digit_range(stage["digits_a"]); lb, hb = digit_range(stage["digits_b"])
        width = (la <= x <= ha and lb <= y <= hb) or (la <= y <= ha and lb <= x <= hb)
        carries = count_carries(x, y)
        return width and ((carries > 0) if stage["carry_required"] else carries == 0)

    random.seed(1)
    for stage in LEARNING_STAGES:
        for q in build_stage_questions(stage):
            if q.format_name != fmt:
                continue
            d = q.display
            shown = {
                "Order by Size": lambda: [tuple(map(int, s.split("+"))) for s in d["items"]],
                "Match Pairs": lambda: [tuple(map(int, s.split("+"))) for s in d["expressions"]],
                "Compare": lambda: [tuple(d["left"]), tuple(d["right"])],
                "Balance Scale": lambda: [(d["right_known"], q.a + q.b - d["right_known"])],
            }[fmt]()
            for x, y in shown:
                assert ok(stage, x, y), (stage["label"], fmt, x, y)


# C1 (fixed 2026-12-15): see tests/test_save_reliability.py for the full suite
def test_failed_final_save_is_never_reported_as_saved(progress_path):
    app = create_app(progress_path, backup_on_start=False)
    client = TestClient(app, raise_server_exceptions=False)
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    for n in range(1, 12):
        client.get(f"/api/attempts/{aid}/question")
        client.post(f"/api/attempts/{aid}/answer", json={"question_number": n, "answer": correct_answer_for(app, aid)})
    client.get(f"/api/attempts/{aid}/question")
    answer = correct_answer_for(app, aid)
    real = app.state.store._write
    app.state.store._write = lambda data: (_ for _ in ()).throw(PermissionError(13, "locked"))
    client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": answer})
    app.state.store._write = real
    on_disk = ProgressStore(progress_path).get_student("83")["stage_progress"]
    results = client.get(f"/api/attempts/{aid}/results")
    # Either the save is retried/persisted, or the API must admit it was not saved.
    assert on_disk == 75.0 or results.json().get("saved") is False or results.json().get("code") == "save_pending"
    assert "mastery_after" not in results.json() or results.json()["mastery_after"] is None or on_disk == 75.0


# H2 (fixed 2026-12-15): see also tests/test_storage_windows.py
def test_transient_read_lock_is_retried(progress_path, monkeypatch):
    calls = {"n": 0}
    real = Path.read_text

    def flaky(self, *a, **k):
        if self == progress_path and calls["n"] == 0:
            calls["n"] += 1
            raise PermissionError(13, "file is being replaced")
        return real(self, *a, **k)

    monkeypatch.setattr(Path, "read_text", flaky)
    assert ProgressStore(progress_path).get_student("83")["stage_progress"] == 25.0


@defect("No authentication: anyone can rename an existing student by POSTing their ID.")
def test_existing_profile_cannot_be_modified_without_authorisation(client, store):
    client.post("/api/students", json={"student_id": "7316", "student_name": "Hacked", "class_level": "X"})
    assert store.get_student("7316")["student_name"] == "Noor"


@defect("Student IDs are enumerable: unauthenticated GET returns 200 vs 404 with name/class/progress.")
def test_student_profiles_require_authorisation(client):
    assert client.get("/api/students/7316").status_code in (401, 403)


# Former H5 defect (fixed in phase 2): invalid profiles are now quarantined -
# the app starts, the bad profile answers 409 profile_invalid, and it is kept.
@pytest.mark.parametrize("profile", [{"stage_index": -1}, None, {"stage_progress": "abc"}])
def test_invalid_profile_values_are_rejected_or_quarantined(progress_path, profile):
    data = {"version": 1, "students": {"1": profile if profile is None else {"student_id": "1", **profile}}}
    progress_path.write_text(json.dumps(data), encoding="utf-8")
    app = create_app(progress_path, backup_on_start=False)
    r = TestClient(app, raise_server_exceptions=False).get("/api/students/1")
    assert r.status_code == 409 and r.json()["code"] == "profile_invalid"
    assert json.loads(progress_path.read_text(encoding="utf-8")) == data


# Former H3 defect (fixed in phase 2): attempts are journaled and resume after a restart.
def test_unfinished_attempt_survives_server_restart(progress_path):
    app = create_app(progress_path, backup_on_start=False)
    client = TestClient(app)
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    for n in range(1, 6):
        client.get(f"/api/attempts/{aid}/question")
        client.post(f"/api/attempts/{aid}/answer", json={"question_number": n, "answer": correct_answer_for(app, aid)})
    restarted = TestClient(create_app(progress_path, backup_on_start=False))
    resumed = restarted.post("/api/students/83/attempts").json()
    assert resumed["resumed"] and resumed["current_question"] == 6 and resumed["score_so_far"] == 5
