"""Student App integration: the single-process, same-origin launcher.

Replaces test_api.py::test_frontend_is_served (the game API no longer serves
the frontend; the launcher serves the Student App and mounts the game API).
Fictional students only; every test works on a temporary progress file.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import run_student_app as launcher
from tests.conftest import correct_answer_for

API = "/api/cognitive-games/addition"
GAME_PAGE = "/frontend/src/features/games/addition/index.html"


def game_id(account_id: str) -> str:
    """The adapter's mapping (studio-session.js), for fictional mock accounts."""
    return "m" + hashlib.sha256(f"dinsii-addition:mock-v1:{account_id}".encode()).hexdigest()[:31]


STUDENT_A = game_id("9000000001")
STUDENT_B = game_id("9000000002")


@pytest.fixture
def progress_file(tmp_path: Path) -> Path:
    return tmp_path / "data" / "addition_progress.json"


def make_client(progress_file: Path) -> tuple[TestClient, object]:
    app = launcher.create_launcher_app(progress_file, backup_on_start=False)
    return TestClient(app), app


def play_round(client: TestClient, game, sid: str, upto: int = 12, correct: bool = True) -> dict:
    started = client.post(f"{API}/students/{sid}/attempts").json()
    aid = started["attempt_id"]
    last = None
    for _ in range(upto):
        q = client.get(f"{API}/attempts/{aid}/question").json()
        answer = correct_answer_for(game, aid) if correct else "wrong"
        last = client.post(f"{API}/attempts/{aid}/answer",
                           json={"question_number": q["question_number"], "answer": answer}).json()
    return {"attempt_id": aid, "started": started, "last": last}


# --------------------------------------------------------------- serving

def test_frontend_and_game_are_served_on_one_origin(progress_file):
    client, _ = make_client(progress_file)
    root = client.get("/", follow_redirects=False)
    assert root.status_code in (302, 307) and root.headers["location"] == "/frontend/"
    shell = client.get("/frontend/")
    assert shell.status_code == 200 and '<div id="app"></div>' in shell.text
    page = client.get(GAME_PAGE)
    assert page.status_code == 200 and "Dinsii" in page.text and './js/app.js' in page.text
    for asset in ("js/app.js", "js/studio-session.js", "js/api.js", "css/game.css"):
        r = client.get(f"/frontend/src/features/games/addition/{asset}")
        assert r.status_code == 200, asset
    js = client.get("/frontend/src/features/games/addition/js/app.js")
    assert js.headers["content-type"].startswith("text/javascript")  # ES modules need a JS MIME type
    assert client.get("/frontend/src/features/games/addition-page.js").status_code == 200


def test_game_api_answers_only_under_its_prefix(progress_file):
    client, _ = make_client(progress_file)
    health = client.get(f"{API}/health")
    assert health.status_code == 200 and health.json()["stages"] == 60 and health.json()["formats"] == 12
    assert client.get(f"{API}/stages").status_code == 200
    assert client.get("/api/health").status_code == 404  # no un-prefixed game API
    assert client.get("/static/js/app.js").status_code == 404  # the game API serves no frontend
    assert client.get("/docs").status_code == 404


def test_only_the_student_app_folders_it_uses_are_served(progress_file):
    client, _ = make_client(progress_file)
    # The Student App imports these shared modules from outside frontend/.
    for path in ("/supabase/functions/_shared/learning-content-data.js", "/supabase/functions/_shared/errors.js"):
        r = client.get(path)
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/javascript"), path
    # Never the game's backend, its data folder, or anything else in student-app/.
    progress_file.parent.mkdir(parents=True, exist_ok=True)
    for path in ("/backend/addition-game/run_student_app.py",
                 "/backend/addition-game/data/addition_progress.json",
                 "/frontend/../backend/addition-game/run_student_app.py",
                 "/frontend/%2e%2e/backend/addition-game/run_student_app.py",
                 "/supabase/functions/_shared/../../config.toml",
                 "/supabase/functions/_shared/%2e%2e/%2e%2e/config.toml",
                 "/supabase/config.toml", "/package.json", "/README.md"):
        assert client.get(path).status_code == 404, path


def test_game_validation_is_unchanged_behind_the_prefix(progress_file):
    client, _ = make_client(progress_file)
    r = client.post(f"{API}/students", json={"student_id": "9000000001-raw-mobile-too-long-xx",
                                             "student_name": "X", "class_level": "1"})
    assert r.status_code == 422  # 33 characters: refused by the unchanged rule
    assert client.get(f"{API}/students/{STUDENT_A}").status_code == 404


# ----------------------------------------------------- progress file safety

def test_launcher_creates_a_new_empty_progress_file(progress_file):
    assert not progress_file.exists()
    make_client(progress_file)
    data = json.loads(progress_file.read_text(encoding="utf-8"))
    assert data["students"] == {}


def test_default_progress_file_is_the_gitignored_data_folder():
    assert launcher.resolve_progress_file({}) == launcher.DATA_DIR / "addition_progress.json"
    assert launcher.DATA_DIR == Path(launcher.__file__).resolve().parent / "data"


def test_progress_file_outside_data_or_temp_is_refused(tmp_path):
    assert launcher.resolve_progress_file({"DINSII_PROGRESS_FILE": str(tmp_path / "p.json")}) == tmp_path / "p.json"
    outside = Path(launcher.__file__).resolve().parent / "dinsii_student_progress.json"
    with pytest.raises(launcher.UnsafeProgressFile):
        launcher.resolve_progress_file({"DINSII_PROGRESS_FILE": str(outside)})
    with pytest.raises(launcher.UnsafeProgressFile):
        launcher.resolve_progress_file({"DINSII_PROGRESS_FILE": str(launcher.ROOT.parent / "backups" / "x.json")})


# ------------------------------------------------------------- gameplay

def test_first_visit_creates_the_profile_once_then_reuses_it(progress_file):
    client, _ = make_client(progress_file)
    body = {"student_id": STUDENT_A, "student_name": "Mira", "class_level": "4"}
    first = client.post(f"{API}/students", json=body).json()
    again = client.post(f"{API}/students", json=body).json()
    assert first["is_new"] is True and again["is_new"] is False
    assert again["student"]["student_id"] == STUDENT_A and again["student"]["stage_number"] == 1


def test_full_twelve_question_round_is_saved(progress_file):
    client, app = make_client(progress_file)
    client.post(f"{API}/students", json={"student_id": STUDENT_A, "student_name": "Mira", "class_level": "4"})
    played = play_round(client, app.state.game, STUDENT_A)
    assert played["last"]["finished"] is True and played["last"]["save_status"] == "saved"
    results = client.get(f"{API}/attempts/{played['attempt_id']}/results").json()
    assert results["saved"] and results["score"] == 12 and results["mastery_gained"] == 50
    saved = json.loads(progress_file.read_text(encoding="utf-8"))["students"][STUDENT_A]
    assert saved["total_attempts"] == 1 and saved["stage_progress"] == 50.0
    assert saved["attempt_history"][-1]["attempt_id"] == played["attempt_id"]


def test_round_resumes_after_reload_and_server_restart(progress_file):
    client, app = make_client(progress_file)
    client.post(f"{API}/students", json={"student_id": STUDENT_A, "student_name": "Mira", "class_level": "4"})
    played = play_round(client, app.state.game, STUDENT_A, upto=5)
    # Restart: a new launcher process on the same files (the attempt journal).
    client2, app2 = make_client(progress_file)
    resumed = client2.post(f"{API}/students/{STUDENT_A}/attempts").json()
    assert resumed["resumed"] is True and resumed["attempt_id"] == played["attempt_id"]
    assert resumed["current_question"] == 6 and resumed["score_so_far"] == 5
    q = client2.get(f"{API}/attempts/{resumed['attempt_id']}/question").json()
    assert q["question_number"] == 6


def test_two_students_have_separate_progress(progress_file):
    client, app = make_client(progress_file)
    for sid, name in ((STUDENT_A, "Mira"), (STUDENT_B, "Kabir")):
        client.post(f"{API}/students", json={"student_id": sid, "student_name": name, "class_level": "3"})
    play_round(client, app.state.game, STUDENT_A)
    a = client.get(f"{API}/students/{STUDENT_A}/progress").json()["student"]
    b = client.get(f"{API}/students/{STUDENT_B}/progress").json()["student"]
    assert (a["student_name"], a["total_attempts"], a["stage_progress"]) == ("Mira", 1, 50.0)
    assert (b["student_name"], b["total_attempts"], b["stage_progress"]) == ("Kabir", 0, 0.0)
    # B starting a round never resumes A's round.
    b_round = client.post(f"{API}/students/{STUDENT_B}/attempts").json()
    assert b_round["resumed"] is False and b_round["score_so_far"] == 0
