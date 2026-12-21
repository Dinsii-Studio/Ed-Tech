"""End-to-end API tests: registration, login, full attempts, security."""

from __future__ import annotations

import json

import pytest

from dinsii.questions import FORMATS
from dinsii.storage import ProgressStore
from tests.conftest import correct_answer_for

SECRET_KEYS = {"answer", "expected_input", "explanation", "a_hidden", "correct_answer"}


def play(client, app, student_id, correct_count=12):
    start = client.post(f"/api/students/{student_id}/attempts").json()
    aid = start["attempt_id"]
    seen = []
    for n in range(1, 13):
        q = client.get(f"/api/attempts/{aid}/question").json()
        assert q["question_number"] == n
        seen.append(q["format_name"])
        answer = correct_answer_for(app, aid) if n <= correct_count else "wrong"
        r = client.post(f"/api/attempts/{aid}/answer", json={"question_number": n, "answer": answer})
        assert r.status_code == 200, r.text
        assert r.json()["correct"] is (n <= correct_count)
    return aid, seen


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok", "stages": 60, "formats": 12,
                                                 "quarantined_profiles": 0, "pending_saves": 0}


def test_stages_endpoint_lists_60(client):
    assert len(client.get("/api/stages").json()) == 60


def test_existing_student_login(client):
    r = client.get("/api/students/83").json()
    assert r["student_name"] == "Kiran" and r["stage_progress"] == 25.0 and r["stage_number"] == 1
    r = client.post("/api/students", json={"student_id": "7316"}).json()
    assert r["is_new"] is False and r["student"]["student_name"] == "Noor"


def test_new_student_registration_and_no_duplicate(client, progress_path):
    r = client.post("/api/students", json={"student_id": "S-1", "student_name": "Mia", "class_level": "2"})
    assert r.json()["is_new"] is True
    r = client.post("/api/students", json={"student_id": "S-1", "student_name": "", "class_level": ""})
    assert r.json()["is_new"] is False and r.json()["student"]["student_name"] == "Mia"
    data = json.loads(progress_path.read_text())
    assert list(data["students"]).count("S-1") == 1 and {"7316", "83"} <= set(data["students"])


def test_invalid_and_unknown_students(client):
    assert client.post("/api/students", json={"student_id": "bad id!"}).status_code == 422
    assert client.get("/api/students/nobody").status_code == 404
    assert client.post("/api/students/nobody/attempts").status_code == 404


def test_progress_journey(client):
    worlds = client.get("/api/students/83/progress").json()["worlds"]
    assert len(worlds) == 15 and sum(len(w["stages"]) for w in worlds) == 60
    statuses = [s["status"] for w in worlds for s in w["stages"]]
    assert statuses[0] == "current" and statuses.count("locked") == 59


def test_full_attempt_all_formats_and_persistence(client, app, progress_path):
    aid, seen = play(client, app, "83", correct_count=12)
    assert sorted(seen) == sorted(FORMATS)
    res = client.get(f"/api/attempts/{aid}/results").json()
    assert res["saved"] and res["score"] == 12 and res["mastery_gained"] == 50
    assert res["mastery_before"] == 25.0 and res["mastery_after"] == 75.0
    assert res["stage_completed"] is False and res["next_stage"] is None
    # persisted to disk, visible from a brand-new store
    kiran = ProgressStore(progress_path).get_student("83")
    assert kiran["stage_progress"] == 75.0 and kiran["total_attempts"] == 3


def test_partial_score_and_unlock(client, app, progress_path):
    aid, _ = play(client, app, "7316", correct_count=9)
    res = client.get(f"/api/attempts/{aid}/results").json()
    assert res["score"] == 9 and res["accuracy_percent"] == 75 and res["mastery_gained"] == 37.5
    assert not res["stage_completed"]
    play(client, app, "7316", 12)
    aid, _ = play(client, app, "7316", 12)
    res = client.get(f"/api/attempts/{aid}/results").json()
    assert res["stage_completed"] and res["next_stage"]["number"] == 5
    student = client.get("/api/students/7316").json()
    assert student["stage_number"] == 5 and student["completed_stages"] == 4 and student["stage_progress"] == 0


def test_question_payload_never_contains_answers(client, app):
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    for n in range(1, 13):
        q = client.get(f"/api/attempts/{aid}/question").json()
        assert not SECRET_KEYS & set(q) and not SECRET_KEYS & set(q["display"])
        if q["format_name"] == "Missing Operand":
            assert None in (q["display"]["left"], q["display"]["right"])
        hint = client.get(f"/api/attempts/{aid}/hint").json()["hint"]
        attempt = app.state.attempts.get(aid)
        qq = attempt.questions[attempt.current]
        if qq.format_name in ("Number Pad", "Multiple Choice", "Visual Blocks"):
            assert str(qq.answer) not in hint
        client.post(f"/api/attempts/{aid}/answer", json={"question_number": n, "answer": "0"})


def test_duplicate_and_out_of_order_answers_rejected(client, app):
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    # answering before fetching
    assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": 1, "answer": "1"}).status_code == 409
    client.get(f"/api/attempts/{aid}/question")
    assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": 2, "answer": "1"}).status_code == 409
    assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": 1, "answer": "1"}).status_code == 200
    dup = client.post(f"/api/attempts/{aid}/answer", json={"question_number": 1, "answer": "1"})
    assert dup.status_code == 409
    assert len(app.state.attempts.get(aid).results) == 1


def test_results_unavailable_until_finished_and_saved_once(client, app, progress_path):
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    assert client.get(f"/api/attempts/{aid}/results").status_code == 409
    aid, _ = play(client, app, "83", 12)
    assert client.get(f"/api/attempts/{aid}/question").status_code == 409
    assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": "1"}).status_code == 409
    client.get(f"/api/attempts/{aid}/results")
    assert ProgressStore(progress_path).get_student("83")["total_attempts"] == 3


def test_restart_resumes_unfinished_attempt(client):
    first = client.post("/api/students/83/attempts").json()
    client.get(f"/api/attempts/{first['attempt_id']}/question")
    client.post(f"/api/attempts/{first['attempt_id']}/answer", json={"question_number": 1, "answer": "x"})
    again = client.post("/api/students/83/attempts").json()
    assert again["attempt_id"] == first["attempt_id"] and again["resumed"] and again["current_question"] == 2


def test_unknown_attempt_and_bad_payload(client):
    assert client.get("/api/attempts/nope/question").status_code == 404
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": 1, "answer": ""}).status_code == 422
    assert client.post(f"/api/attempts/{aid}/answer", json={"question_number": 99, "answer": "1"}).status_code == 422


def test_stage_changed_elsewhere_is_not_double_applied(client, app, progress_path):
    aid = client.post("/api/students/83/attempts").json()["attempt_id"]
    store = ProgressStore(progress_path)
    with store.transaction() as data:  # simulate the CLI completing the stage meanwhile
        data["students"]["83"]["stage_index"] = 1
        data["students"]["83"]["stage_progress"] = 0.0
    for n in range(1, 13):
        client.get(f"/api/attempts/{aid}/question")
        client.post(f"/api/attempts/{aid}/answer", json={"question_number": n, "answer": correct_answer_for(app, aid)})
    res = client.get(f"/api/attempts/{aid}/results").json()
    assert res["saved"] is False and res["note"] == "stage-changed"
    assert store.get_student("83")["stage_progress"] == 0.0


def test_corrupt_progress_file_refuses_to_start(progress_path):
    import pytest
    from dinsii.api import create_app
    from dinsii.storage import StorageError
    progress_path.write_text("garbage", encoding="utf-8")
    with pytest.raises(StorageError):
        create_app(progress_path, backup_on_start=False)
    assert progress_path.read_text() == "garbage"


@pytest.mark.skip(reason="Student App integration: the game API no longer serves the frontend; the Student App launcher does (see tests/test_student_app_launcher.py).")
def test_frontend_is_served(client):
    r = client.get("/")
    assert r.status_code == 200 and "Dinsii" in r.text
