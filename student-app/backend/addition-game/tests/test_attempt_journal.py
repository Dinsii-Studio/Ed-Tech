"""H3 regression tests: rounds survive restarts and crashes, and mastery is
applied exactly once whatever step of finalisation a crash interrupts.
All tests use temporary copies of the seed database (fictional student 83: stage 1,
25.0% mastery, 2 attempts)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Student App integration: the terminal CLI (dinsii_addition_game_FIXED.py) is
# deliberately not copied. Its tests skip explicitly (see the skipped test_cli_* tests).
from dinsii import config
from dinsii.api import create_app
from dinsii.attempts import NOT_APPLIED, PENDING_SAVE, PLAYING, SAVED
from dinsii.journal import AttemptJournal, journal_path_for
from dinsii.storage import ProgressStore, StorageIntegrityError, StorageUnavailableError
from dinsii.validation import valid_history_entry

ROOT = Path(__file__).resolve().parent.parent
ORIGINAL_HISTORY_KEYS = {"stage_number", "stage_label", "attempt_number", "score", "total_questions",
                         "accuracy_percent", "mastery_before", "mastery_gained", "mastery_after",
                         "average_response_seconds", "completed_at"}


class Crash(BaseException):
    """Simulated process death: nothing after it runs, no handler catches it."""


def new_app(path):
    return create_app(path, backup_on_start=False)


def play(service, student_id="83", upto=12):
    """Answer correctly until `upto` questions are answered; returns the attempt."""
    attempt, _ = service.start(student_id)
    while attempt.current < upto:
        a, q = service.current_question(attempt.attempt_id)
        service.submit(attempt.attempt_id, a.current + 1, q.expected_input)
    return attempt


def profile(path, sid="83"):
    return json.loads(path.read_text(encoding="utf-8"))["students"][sid]


def journal(path):
    jp = journal_path_for(path)
    return json.loads(jp.read_text(encoding="utf-8"))["attempts"] if jp.exists() else {}


def assert_applied_once(path, attempt_id, progress=75.0, total=3):
    p = profile(path)
    hits = [h for h in p["attempt_history"] if isinstance(h, dict) and h.get("attempt_id") == attempt_id]
    assert len(hits) == 1, f"applied {len(hits)} times"
    assert p["total_attempts"] == total and p["stage_progress"] == progress


# --------------------------------------------------------------- restart

def test_restart_mid_round_resumes_same_questions_and_saves_once(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=5)
    q6_before = app.state.attempts.current_question(attempt.attempt_id)[1].public_dict()

    app2 = new_app(progress_path)  # server restarted
    client = TestClient(app2)
    r = client.post("/api/students/83/attempts").json()
    assert r["resumed"] and r["attempt_id"] == attempt.attempt_id
    assert r["current_question"] == 6 and r["score_so_far"] == 5
    shown = client.get(f"/api/attempts/{attempt.attempt_id}/question").json()
    assert shown["display"] == json.loads(json.dumps(q6_before["display"])) and shown["question_number"] == 6

    play(app2.state.attempts, upto=12)
    assert app2.state.attempts.get(attempt.attempt_id).save_status == SAVED
    assert_applied_once(progress_path, attempt.attempt_id)
    assert journal(progress_path)[attempt.attempt_id]["save_status"] == SAVED


def test_answer_right_after_restart_is_accepted_and_timer_restarts(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=3)
    app.state.attempts.current_question(attempt.attempt_id)  # Q4 on screen when the server stops
    app2 = new_app(progress_path)
    service = app2.state.attempts
    q4 = service.get(attempt.attempt_id).questions[3]
    service.submit(attempt.attempt_id, 4, q4.expected_input)  # no re-fetch needed
    again = service.get(attempt.attempt_id)
    assert again.current == 4 and 0.0 <= again.response_times[-1] < 5


def test_negative_clock_jump_is_clamped(progress_path, monkeypatch):
    app = new_app(progress_path)
    service = app.state.attempts
    attempt, _ = service.start("83")
    a, q = service.current_question(attempt.attempt_id)
    a.served_at[0] = time.time() + 3600  # wall clock went backwards since the question was shown
    service.submit(attempt.attempt_id, 1, q.expected_input)
    assert service.get(attempt.attempt_id).response_times == [0.0]


def test_journal_is_durable_after_every_answer(progress_path):
    app = new_app(progress_path)
    service = app.state.attempts
    attempt, _ = service.start("83")
    for n in range(1, 6):
        a, q = service.current_question(attempt.attempt_id)
        service.submit(attempt.attempt_id, n, q.expected_input)
        rec = journal(progress_path)[attempt.attempt_id]
        assert rec["current"] == n and rec["results"] == [True] * n and rec["save_status"] == PLAYING


# ------------------------------------------- journal write fails -> 503

def test_answer_is_rolled_back_when_journal_cannot_be_written(progress_path):
    app = new_app(progress_path)
    client = TestClient(app, raise_server_exceptions=False)
    service = app.state.attempts
    attempt = play(service, upto=2)
    q3 = client.get(f"/api/attempts/{attempt.attempt_id}/question").json()
    real = service.journal.update
    service.journal.update = lambda **kw: (_ for _ in ()).throw(StorageUnavailableError("simulated lock"))
    answer = service.get(attempt.attempt_id).questions[2].expected_input
    r = client.post(f"/api/attempts/{attempt.attempt_id}/answer", json={"question_number": 3, "answer": answer})
    assert r.status_code == 503 and r.json()["code"] == "storage_busy"
    a = service.get(attempt.attempt_id)
    assert a.current == 2 and len(a.results) == 2 and len(a.response_times) == 2  # not acknowledged
    service.journal.update = real
    r = client.post(f"/api/attempts/{attempt.attempt_id}/answer", json={"question_number": 3, "answer": answer})
    assert r.status_code == 200 and r.json()["correct"] and r.json()["next_question"] == 4
    assert q3["question_number"] == 3


def test_last_answer_rolled_back_when_journal_fails_nothing_saved(progress_path):
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    before = progress_path.read_bytes()
    real = service.journal.update
    service.journal.update = lambda **kw: (_ for _ in ()).throw(StorageUnavailableError("simulated"))
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(StorageUnavailableError):
        service.submit(attempt.attempt_id, 12, q.expected_input)
    assert a.current == 11 and a.save_status == PLAYING and progress_path.read_bytes() == before
    service.journal.update = real
    service.submit(attempt.attempt_id, 12, q.expected_input)
    assert_applied_once(progress_path, attempt.attempt_id)


def test_new_round_not_handed_out_if_journal_cannot_record_it(progress_path):
    app = new_app(progress_path)
    client = TestClient(app, raise_server_exceptions=False)
    service = app.state.attempts
    real = service.journal.update
    service.journal.update = lambda **kw: (_ for _ in ()).throw(StorageUnavailableError("simulated"))
    assert client.post("/api/students/83/attempts").status_code == 503
    assert service.snapshot() == {}
    service.journal.update = real
    assert client.post("/api/students/83/attempts").status_code == 200


# --------------------------------------- crash at every finalisation step

def test_crash_while_recording_last_answer(progress_path):
    """Before step 1: the 12th answer was never acknowledged."""
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    real = service.journal.update

    def die(put=(), remove=()):
        if any(r["current"] == 12 for r in put):
            raise Crash
        return real(put=put, remove=remove)
    service.journal.update = die
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)

    app2 = new_app(progress_path)
    r = TestClient(app2).post("/api/students/83/attempts").json()
    assert r["resumed"] and r["current_question"] == 12 and r["score_so_far"] == 11
    assert profile(progress_path)["total_attempts"] == 2
    play(app2.state.attempts, upto=12)
    assert_applied_once(progress_path, attempt.attempt_id)


def test_crash_after_pending_recorded_before_progress_write(progress_path):
    """Between steps 1 and 2: recovery performs the save."""
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    service.store.transaction = lambda: (_ for _ in ()).throw(Crash())
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)
    assert journal(progress_path)[attempt.attempt_id]["save_status"] == PENDING_SAVE
    assert profile(progress_path)["total_attempts"] == 2

    app2 = new_app(progress_path)
    assert_applied_once(progress_path, attempt.attempt_id)
    res = TestClient(app2).get(f"/api/attempts/{attempt.attempt_id}/results").json()
    assert res["saved"] and res["mastery_after"] == 75.0 and res["score"] == 12


def test_crash_during_progress_write_before_replace(progress_path, monkeypatch):
    """Inside step 2: the atomic replace never happened, the original is intact."""
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    before = progress_path.read_bytes()
    real_replace = os.replace

    def die(src, dst):
        if Path(dst) == progress_path:
            raise Crash
        return real_replace(src, dst)
    monkeypatch.setattr(os, "replace", die)
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)
    monkeypatch.undo()
    assert progress_path.read_bytes() == before

    new_app(progress_path)
    assert_applied_once(progress_path, attempt.attempt_id)


def test_crash_after_progress_commit_before_journal_marked_saved(progress_path):
    """Between steps 2 and 3: the duplicate guard prevents a second application."""
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    real = service.journal.update

    def die(put=(), remove=()):
        if any(r["save_status"] == SAVED for r in put):
            raise Crash
        return real(put=put, remove=remove)
    service.journal.update = die
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)
    assert journal(progress_path)[attempt.attempt_id]["save_status"] == PENDING_SAVE
    assert_applied_once(progress_path, attempt.attempt_id)

    app2 = new_app(progress_path)
    assert_applied_once(progress_path, attempt.attempt_id)  # NOT applied again
    assert journal(progress_path)[attempt.attempt_id]["save_status"] == SAVED
    res = TestClient(app2).get(f"/api/attempts/{attempt.attempt_id}/results").json()
    assert res["saved"] and res["mastery_before"] == 25.0 and res["mastery_after"] == 75.0
    assert res["mastery_remaining"] == 25.0 and not res["stage_completed"]
    new_app(progress_path)  # and again: still once
    assert_applied_once(progress_path, attempt.attempt_id)


def test_crash_after_commit_on_a_round_that_unlocked_the_next_stage(progress_path):
    """The guard runs before the stage check: an unlock is not mistaken for
    'stage changed elsewhere', and the outcome is rebuilt correctly."""
    with ProgressStore(progress_path).transaction() as data:
        data["students"]["83"]["stage_progress"] = 75.0
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    real = service.journal.update
    service.journal.update = lambda put=(), remove=(): (_ for _ in ()).throw(Crash()) \
        if any(r["save_status"] == SAVED for r in put) else real(put=put, remove=remove)
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)

    app2 = new_app(progress_path)
    p = profile(progress_path)
    assert p["stage_index"] == 1 and p["completed_stages"] == 1 and p["total_attempts"] == 3
    res = TestClient(app2).get(f"/api/attempts/{attempt.attempt_id}/results").json()
    assert res["saved"] and res["stage_completed"] and res["mastery_after"] == 100
    assert res["next_stage"]["number"] == 2


def test_crash_after_everything_was_recorded(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=12)
    app2 = new_app(progress_path)  # restart after step 3
    assert_applied_once(progress_path, attempt.attempt_id)
    assert TestClient(app2).get(f"/api/attempts/{attempt.attempt_id}/results").json()["saved"]


CHILD = r"""
import os, sys
sys.path.insert(0, sys.argv[3])
from pathlib import Path
from dinsii.api import create_app
path, stage = Path(sys.argv[1]), sys.argv[2]
svc = create_app(path, backup_on_start=False).state.attempts
if stage == "before_progress_write":
    svc.store.transaction = lambda: os._exit(9)
elif stage == "during_progress_replace":
    real_replace = os.replace
    os.replace = lambda s, d: os._exit(9) if Path(d) == path else real_replace(s, d)
elif stage == "after_progress_commit":
    real = svc.journal.update
    def update(put=(), remove=()):
        put = list(put)
        if any(r["save_status"] == "saved" for r in put):
            os._exit(9)
        return real(put=put, remove=remove)
    svc.journal.update = update
a, _ = svc.start("83")
while True:
    att, q = svc.current_question(a.attempt_id)
    svc.submit(a.attempt_id, att.current + 1, q.expected_input)
"""


@pytest.mark.parametrize("stage", ["before_progress_write", "during_progress_replace", "after_progress_commit"])
def test_killed_process_at_each_step_applies_mastery_exactly_once(progress_path, stage):
    """A real process is killed (os._exit) mid-finalisation; a new server recovers."""
    proc = subprocess.run([sys.executable, "-c", CHILD, str(progress_path), stage, str(ROOT)],
                          capture_output=True, text=True, timeout=60)
    assert proc.returncode == 9, proc.stderr
    (attempt_id, record), = journal(progress_path).items()
    assert record["save_status"] == PENDING_SAVE and record["current"] == 12

    app = new_app(progress_path)
    assert_applied_once(progress_path, attempt_id)
    assert journal(progress_path)[attempt_id]["save_status"] == SAVED
    res = TestClient(app).get(f"/api/attempts/{attempt_id}/results").json()
    assert res["saved"] and res["mastery_after"] == 75.0
    new_app(progress_path)
    assert_applied_once(progress_path, attempt_id)


# ---------------------------------- inconsistent progress / journal states

def _journal_with(progress_path, mutate):
    """Play a round to completion in one app, then edit its journal record."""
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=12)
    jp = journal_path_for(progress_path)
    data = json.loads(jp.read_text(encoding="utf-8"))
    mutate(data["attempts"][attempt.attempt_id])
    jp.write_text(json.dumps(data), encoding="utf-8")
    return attempt.attempt_id


def test_journal_says_saved_but_progress_file_does_not_have_it(progress_path, seed_bytes):
    aid = _journal_with(progress_path, lambda r: None)
    progress_path.write_bytes(seed_bytes)  # e.g. a grown-up restored the backup
    app = new_app(progress_path)
    res = TestClient(app).get(f"/api/attempts/{aid}/results").json()
    assert not res["saved"] and res["save_status"] == NOT_APPLIED and res["note"] == "not-in-progress-file"
    assert res["mastery_after"] is None
    assert progress_path.read_bytes() == seed_bytes  # not silently re-applied


def test_pending_journal_but_progress_already_applied(progress_path):
    aid = _journal_with(progress_path, lambda r: r.update(save_status=PENDING_SAVE, outcome=None))
    new_app(progress_path)
    assert_applied_once(progress_path, aid)


def test_pending_journal_for_a_student_that_no_longer_exists(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=11)
    jp = journal_path_for(progress_path)
    data = json.loads(jp.read_text(encoding="utf-8"))
    rec = data["attempts"][attempt.attempt_id]
    rec.update(student_id="ghost", current=12, save_status=PENDING_SAVE,
               results=rec["results"] + [True], response_times=rec["response_times"] + [1.0])
    jp.write_text(json.dumps(data), encoding="utf-8")
    before = progress_path.read_bytes()
    app2 = new_app(progress_path)
    a = app2.state.attempts.get(attempt.attempt_id)
    assert a.save_status == NOT_APPLIED and a.outcome_note == "student-missing"
    assert progress_path.read_bytes() == before


def test_pending_save_for_quarantined_profile_stays_pending(progress_path):
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    service.store.transaction = lambda: (_ for _ in ()).throw(Crash())
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)
    data = json.loads(progress_path.read_text(encoding="utf-8"))
    data["students"]["83"]["stage_progress"] = "broken"
    progress_path.write_text(json.dumps(data), encoding="utf-8")
    before = progress_path.read_bytes()

    app2 = new_app(progress_path)  # starts; the round stays pending, nothing written
    client = TestClient(app2, raise_server_exceptions=False)
    assert client.get("/api/health").json()["pending_saves"] == 1
    assert app2.state.attempts.get(attempt.attempt_id).save_status == PENDING_SAVE
    assert progress_path.read_bytes() == before


def test_pending_save_survives_startup_while_file_is_busy(progress_path, monkeypatch):
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    service.store.transaction = lambda: (_ for _ in ()).throw(Crash())
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)

    monkeypatch.setattr(ProgressStore, "_write",
                        lambda self, data: (_ for _ in ()).throw(StorageUnavailableError("busy")))
    app2 = new_app(progress_path)
    assert app2.state.attempts.get(attempt.attempt_id).save_status == PENDING_SAVE
    monkeypatch.undo()
    res = TestClient(app2).post(f"/api/attempts/{attempt.attempt_id}/finalize").json()
    assert res["saved"]
    assert_applied_once(progress_path, attempt.attempt_id)


def test_two_unfinished_rounds_for_one_student_keep_the_newest(progress_path):
    app = new_app(progress_path)
    first = play(app.state.attempts, upto=2)
    jp = journal_path_for(progress_path)
    data = json.loads(jp.read_text(encoding="utf-8"))
    older = dict(data["attempts"][first.attempt_id], attempt_id="older", updated_at=time.time() - 60)
    data["attempts"]["older"] = older
    jp.write_text(json.dumps(data), encoding="utf-8")
    app2 = new_app(progress_path)
    r = TestClient(app2).post("/api/students/83/attempts").json()
    assert r["resumed"] and r["attempt_id"] == first.attempt_id
    old = app2.state.attempts.get("older")
    assert old.save_status == NOT_APPLIED and old.outcome_note == "abandoned"


def test_unfinished_round_from_an_old_stage_is_closed_not_resumed(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=4)
    with ProgressStore(progress_path).transaction() as data:  # stage changed via the CLI
        data["students"]["83"]["stage_index"] = 1
    app2 = new_app(progress_path)
    r = TestClient(app2).post("/api/students/83/attempts").json()
    assert not r["resumed"] and r["stage"]["number"] == 2
    assert journal(progress_path)[attempt.attempt_id]["outcome_note"] == "abandoned"


# ----------------------------------------------------- malformed journal

def test_unreadable_journal_is_kept_in_quarantine_and_app_starts(progress_path):
    jp = journal_path_for(progress_path)
    jp.write_bytes(b'{"version": 1, "attempts": {"x": ')
    app = new_app(progress_path)
    kept = list((progress_path.parent / "backups").glob("attempts-quarantine-*.json"))
    assert len(kept) == 1 and kept[0].read_bytes() == b'{"version": 1, "attempts": {"x": '
    assert TestClient(app).post("/api/students/83/attempts").status_code == 200


def test_one_invalid_record_is_quarantined_others_resume(progress_path):
    app = new_app(progress_path)
    good = play(app.state.attempts, upto=3)
    jp = journal_path_for(progress_path)
    data = json.loads(jp.read_text(encoding="utf-8"))
    data["attempts"]["bad"] = {"attempt_id": "bad", "student_id": "7316", "current": 99}
    jp.write_text(json.dumps(data), encoding="utf-8")
    app2 = new_app(progress_path)
    assert TestClient(app2).post("/api/students/83/attempts").json()["attempt_id"] == good.attempt_id
    assert "bad" not in journal(progress_path)
    kept = list((progress_path.parent / "backups").glob("attempts-quarantine-*.json"))
    assert len(kept) == 1 and json.loads(kept[0].read_text())["records"]["bad"]["current"] == 99


@pytest.mark.parametrize("change", [
    {"current": 5}, {"results": [True, "yes"]}, {"save_status": "done"}, {"stage_index": 60},
    {"questions": []}, {"response_times": [float("inf")]}, {"student_id": ""},
])
def test_record_validation_rejects(progress_path, change):
    from dinsii.journal import validate_record
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=2)
    rec = json.loads(json.dumps(attempt.to_record()))
    assert validate_record(attempt.attempt_id, rec) == []
    rec.update(change)
    assert validate_record(attempt.attempt_id, rec)


def test_newer_journal_version_stops_startup_and_is_not_overwritten(progress_path):
    jp = journal_path_for(progress_path)
    jp.write_text('{"version": 2, "attempts": {}}', encoding="utf-8")
    with pytest.raises(StorageIntegrityError, match="version"):
        new_app(progress_path)
    assert jp.read_text(encoding="utf-8") == '{"version": 2, "attempts": {}}'


# ------------------------------------------------------------- expiry

def _age(progress_path, attempt_id, **fields):
    jp = journal_path_for(progress_path)
    data = json.loads(jp.read_text(encoding="utf-8"))
    data["attempts"][attempt_id].update(fields)
    jp.write_text(json.dumps(data), encoding="utf-8")


def test_unfinished_round_expires_after_4h_of_inactivity(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=3)
    _age(progress_path, attempt.attempt_id, updated_at=time.time() - config.ATTEMPT_TTL_SECONDS - 5)
    app2 = new_app(progress_path)
    assert attempt.attempt_id not in journal(progress_path)
    assert not TestClient(app2).post("/api/students/83/attempts").json()["resumed"]


def test_old_but_recently_active_round_does_not_expire(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=3)
    _age(progress_path, attempt.attempt_id, created_at=time.time() - 10 * 3600, updated_at=time.time() - 3 * 3600)
    app2 = new_app(progress_path)
    assert TestClient(app2).post("/api/students/83/attempts").json()["resumed"]


def test_answering_resets_the_inactivity_clock(progress_path):
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=1)
    attempt.updated_at = time.time() - config.ATTEMPT_TTL_SECONDS + 30  # nearly expired
    a, q = service.current_question(attempt.attempt_id)
    service.submit(attempt.attempt_id, 2, q.expected_input)
    assert time.time() - service.get(attempt.attempt_id).updated_at < 5
    assert journal(progress_path)[attempt.attempt_id]["updated_at"] > time.time() - 5


def test_finished_results_kept_24h_then_expire(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=12)
    _age(progress_path, attempt.attempt_id, updated_at=time.time() - 23 * 3600)
    assert TestClient(new_app(progress_path)).get(f"/api/attempts/{attempt.attempt_id}/results").status_code == 200
    _age(progress_path, attempt.attempt_id, updated_at=time.time() - 25 * 3600)
    client = TestClient(new_app(progress_path), raise_server_exceptions=False)
    assert client.get(f"/api/attempts/{attempt.attempt_id}/results").status_code == 404
    assert_applied_once(progress_path, attempt.attempt_id)  # permanent history never expires


def test_pending_save_never_expires(progress_path):
    app = new_app(progress_path)
    service = app.state.attempts
    attempt = play(service, upto=11)
    service.store.transaction = lambda: (_ for _ in ()).throw(Crash())
    a, q = service.current_question(attempt.attempt_id)
    with pytest.raises(Crash):
        service.submit(attempt.attempt_id, 12, q.expected_input)
    _age(progress_path, attempt.attempt_id, updated_at=time.time() - 30 * 24 * 3600)
    new_app(progress_path)
    assert_applied_once(progress_path, attempt.attempt_id)


# ----------------------------------------------------------- history shape

def test_history_entry_is_original_shape_plus_attempt_id(progress_path):
    app = new_app(progress_path)
    attempt = play(app.state.attempts, upto=12)
    *olds, new = profile(progress_path)["attempt_history"]
    assert len(olds) == 2  # the fictional seed's two earlier rounds
    assert all(set(old) == ORIGINAL_HISTORY_KEYS for old in olds)  # existing entries untouched
    assert set(new) == ORIGINAL_HISTORY_KEYS | {"attempt_id"} and new["attempt_id"] == attempt.attempt_id
    assert all(valid_history_entry(old) for old in olds) and valid_history_entry(new)


def test_cli_round_records_an_attempt_id(progress_path, monkeypatch, capsys):
    cli = pytest.importorskip("dinsii_addition_game_FIXED", reason=(
        "Terminal CLI is not part of the Student App integration (file not copied). "
        "Engine behaviour stays covered by test_history_entry_is_original_shape_plus_attempt_id."))
    store = ProgressStore(progress_path)
    captured: list = []
    real_build = cli.build_stage_questions
    monkeypatch.setattr(cli, "build_stage_questions", lambda st: captured.extend(real_build(st)) or captured)
    answers = iter([""] + [None] * 12)
    count = {"n": 0}

    def fake_input(prompt=""):
        value = next(answers)
        if value is None:
            value = captured[count["n"]].expected_input
            count["n"] += 1
        return value
    monkeypatch.setattr("builtins.input", fake_input)
    cli.play_attempt(store, "83")
    entry = profile(progress_path)["attempt_history"][-1]
    assert entry["attempt_id"].startswith("cli-") and profile(progress_path)["total_attempts"] == 3
    assert "Mastery gained" in capsys.readouterr().out


def test_journal_lives_beside_progress_file(progress_path):
    assert journal_path_for(progress_path).name == "dinsii_student_progress.attempts.json"
    assert AttemptJournal(journal_path_for(progress_path)).read_all() == {}


@pytest.fixture
def seed_bytes(progress_path):
    return progress_path.read_bytes()
