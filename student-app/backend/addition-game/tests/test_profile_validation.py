"""H5 regression tests: saved values are validated; an invalid profile is
quarantined (kept exactly as stored, not playable), other students keep
working, and whole-file problems stop startup without changing anything.
All tests run on temporary copies of the seed database."""

from __future__ import annotations

import json
import logging
import math

import pytest
from fastapi.testclient import TestClient

# Student App integration: the terminal CLI (dinsii_addition_game_FIXED.py) is
# deliberately not copied. Its tests skip explicitly (see the skipped test_cli_* tests).
from dinsii import check
from dinsii.api import create_app
from dinsii.storage import ProfileInvalidError, ProgressStore, StorageCorruptError, StorageIntegrityError
from dinsii.validation import validate_profile
from tests.conftest import correct_answer_for

GOOD = {
    "student_id": "7", "student_name": "Ada", "class_level": "3", "stage_index": 2,
    "stage_progress": 50.0, "attempts_in_stage": 1, "total_attempts": 9, "completed_stages": 2,
    "attempt_history": [], "created_at": "2026-12-01T10:00:00+00:00", "updated_at": "2026-12-01T10:00:00+00:00",
}


def with_profile(progress_path, student_id, profile, raw=None):
    """Add one profile to the seed database (raw JSON text if given)."""
    data = json.loads(progress_path.read_text(encoding="utf-8"))
    data["students"][student_id] = "__RAW__" if raw else profile
    text = json.dumps(data, indent=2)
    if raw:
        text = text.replace('"__RAW__"', raw)
    progress_path.write_text(text, encoding="utf-8")
    return progress_path.read_bytes()


def stored(progress_path, student_id):
    return json.loads(progress_path.read_text(encoding="utf-8"))["students"][student_id]


def play_round(app, client, student_id, answers=12):
    aid = client.post(f"/api/students/{student_id}/attempts").json()["attempt_id"]
    last = None
    for n in range(1, answers + 1):
        client.get(f"/api/attempts/{aid}/question")
        last = client.post(f"/api/attempts/{aid}/answer",
                           json={"question_number": n, "answer": correct_answer_for(app, aid)})
    return aid, last


# ------------------------------------------------------------- the rules

BLOCKING = [
    ("not an object: null", None),
    ("not an object: list", [1, 2]),
    ("not an object: text", "hello"),
    ("not an object: number", 5),
    ("stage_index -1", {"stage_index": -1}),
    ("stage_index 61", {"stage_index": 61}),
    ("stage_index text", {"stage_index": "3"}),
    ("stage_index bool", {"stage_index": True}),
    ("stage_index float", {"stage_index": 1.5}),
    ("stage_index null", {"stage_index": None}),
    ("progress negative", {"stage_progress": -0.1}),
    ("progress over 100", {"stage_progress": 100.5}),
    ("progress text", {"stage_progress": "abc"}),
    ("progress bool", {"stage_progress": False}),
    ("progress NaN", {"stage_progress": math.nan}),
    ("progress Infinity", {"stage_progress": math.inf}),
    ("progress null", {"stage_progress": None}),
    ("attempts_in_stage negative", {"attempts_in_stage": -1}),
    ("total_attempts bool", {"total_attempts": True}),
    ("total_attempts float", {"total_attempts": 2.0}),
    ("completed_stages text", {"completed_stages": "2"}),
    ("completed_stages over 60", {"completed_stages": 61, "stage_index": 60}),
    ("student_id mismatch", {"student_id": "8"}),
    ("student_id not text", {"student_id": 7}),
    ("student_name not text", {"student_name": ["Ada"]}),
    ("class_level not text", {"class_level": 3}),
    ("history not a list", {"attempt_history": {"a": 1}}),
    ("NaN inside history", {"attempt_history": [{"score": math.nan}]}),
]


@pytest.mark.parametrize("label,change", BLOCKING, ids=[b[0] for b in BLOCKING])
def test_blocking_problems_quarantine_the_profile(label, change):
    profile = change if not isinstance(change, dict) else {**GOOD, **change}
    report = validate_profile("7", profile)
    assert report.quarantined, label


@pytest.mark.parametrize("change", [
    {}, {"stage_index": 0, "completed_stages": 0}, {"stage_index": 60, "completed_stages": 60, "stage_progress": 0.0},
    {"stage_progress": 0}, {"stage_progress": 99.999999}, {"stage_progress": 100.0, "stage_index": 60, "completed_stages": 60},
])
def test_boundary_values_are_valid(change):
    report = validate_profile("7", {**GOOD, **change})
    assert not report.quarantined and not report.warnings, report


def test_legacy_profile_with_missing_keys_is_valid():
    assert not validate_profile("7", {"student_name": "Old"}).quarantined


@pytest.mark.parametrize("change,needle", [
    ({"completed_stages": 1}, "completed_stages"),
    ({"attempts_in_stage": 10, "total_attempts": 3}, "attempts_in_stage"),
    ({"stage_progress": 100.0}, "already 100"),
    ({"attempt_history": [{"stage_number": 1}, "junk", None]}, "3 attempt_history entries"),
])
def test_warnings_do_not_quarantine(change, needle):
    report = validate_profile("7", {**GOOD, **change})
    assert not report.quarantined
    assert any(needle in w for w in report.warnings), report.warnings


def test_real_seed_profiles_are_valid(store):
    data = store.load()
    assert set(data["students"]) == {"7316", "83"}
    assert data.quarantined == {}
    assert all(not r.warnings for r in data.reports.values())


# ---------------------------------------------- whole-file checks (startup)

def test_duplicate_student_ids_stop_startup_and_change_nothing(progress_path):
    text = progress_path.read_text(encoding="utf-8")
    dup = text.replace('"students": {', '"students": {\n    "83": {"student_id": "83", "stage_index": 5},', 1)
    progress_path.write_text(dup, encoding="utf-8")
    before = progress_path.read_bytes()
    with pytest.raises(StorageIntegrityError) as info:
        create_app(progress_path, backup_on_start=True)
    message = str(info.value)
    assert "'83'" in message and "python -m dinsii.check" in message and "Nothing has been changed" in message
    assert progress_path.read_bytes() == before
    assert not (progress_path.parent / "backups").exists() or not any((progress_path.parent / "backups").iterdir())


@pytest.mark.parametrize("version", [2, 99, "1", 0, None])
def test_unsupported_schema_version_stops_startup(progress_path, version):
    data = json.loads(progress_path.read_text(encoding="utf-8"))
    data["version"] = version
    progress_path.write_text(json.dumps(data), encoding="utf-8")
    before = progress_path.read_bytes()
    with pytest.raises(StorageIntegrityError, match="schema version"):
        create_app(progress_path, backup_on_start=False)
    assert progress_path.read_bytes() == before


def test_integrity_error_is_reported_as_storage_corrupt_by_the_api(progress_path):
    app = create_app(progress_path, backup_on_start=False)
    data = json.loads(progress_path.read_text(encoding="utf-8"))
    data["version"] = 2
    progress_path.write_text(json.dumps(data), encoding="utf-8")
    r = TestClient(app, raise_server_exceptions=False).get("/api/students/83")
    assert r.status_code == 503 and r.json()["code"] == "storage_corrupt"


def test_integrity_error_is_a_storage_corrupt_error():
    assert issubclass(StorageIntegrityError, StorageCorruptError)


# -------------------------------------------------- quarantine via the API

@pytest.fixture
def mixed(progress_path):
    """Seed students plus one quarantined (NaN, written as raw JSON) profile."""
    raw = '{"student_id": "bad", "student_name": "Bo", "stage_index": 3, "stage_progress": NaN}'
    with_profile(progress_path, "bad", None, raw=raw)
    app = create_app(progress_path, backup_on_start=False)
    return app, TestClient(app, raise_server_exceptions=False), progress_path


def test_quarantined_profile_is_refused_everywhere(mixed):
    app, client, path = mixed
    before = path.read_bytes()
    for r in (client.get("/api/students/bad"), client.get("/api/students/bad/progress"),
              client.post("/api/students/bad/attempts"),
              client.post("/api/students", json={"student_id": "bad", "student_name": "New", "class_level": "1"})):
        assert r.status_code == 409 and r.json()["code"] == "profile_invalid"
        assert "grown-up" in r.json()["detail"]
        assert "NaN" not in r.text and "stage_progress" not in r.text  # no internals leaked
    assert path.read_bytes() == before  # nothing written, nothing re-registered


def test_valid_profiles_stay_usable_and_quarantined_one_is_kept_verbatim(mixed):
    app, client, path = mixed
    original = stored(path, "bad")
    assert client.get("/api/students/7316").status_code == 200
    aid, last = play_round(app, client, "83")
    assert last.json()["save_status"] == "saved"
    after = json.loads(path.read_text(encoding="utf-8"))["students"]
    assert after["83"]["stage_progress"] == 75.0 and after["83"]["total_attempts"] == 3
    assert after["7316"]["stage_index"] == 3
    # Same keys, same values (NaN compared by text), no defaults added.
    assert json.dumps(after["bad"]) == json.dumps(original)
    assert set(after["bad"]) == {"student_id", "student_name", "stage_index", "stage_progress"}
    assert "NaN" in path.read_text(encoding="utf-8")


def test_health_reports_quarantine_count(mixed):
    _, client, _ = mixed
    assert client.get("/api/health").json()["quarantined_profiles"] == 1


def test_quarantine_is_logged_at_startup(progress_path, caplog):
    with_profile(progress_path, "neg", {"student_id": "neg", "stage_index": -1})
    with caplog.at_level(logging.WARNING, logger="dinsii.api"):
        create_app(progress_path, backup_on_start=False)
    assert any("'neg'" in r.message and "quarantined" in r.message for r in caplog.records)


def test_warning_profile_is_playable_and_bad_history_is_only_hidden(progress_path):
    profile = {**GOOD, "completed_stages": 0, "attempt_history": [
        "junk", {"stage_number": 1},
        {"stage_number": 3, "stage_label": "x", "score": 9, "total_questions": 12,
         "accuracy_percent": 75.0, "mastery_gained": 37.5, "completed_at": "2026-12-01T10:00:00+00:00"},
    ]}
    with_profile(progress_path, "7", profile)
    app = create_app(progress_path, backup_on_start=False)
    client = TestClient(app)
    r = client.get("/api/students/7")
    assert r.status_code == 200 and [h["score"] for h in r.json()["recent_attempts"]] == [9]
    _, last = play_round(app, client, "7")
    assert last.json()["save_status"] == "saved"
    history = stored(progress_path, "7")["attempt_history"]
    assert history[:2] == ["junk", {"stage_number": 1}] and len(history) == 4  # stored history untouched


def test_round_stays_pending_if_profile_becomes_invalid_before_saving(progress_path):
    app = create_app(progress_path, backup_on_start=False)
    client = TestClient(app, raise_server_exceptions=False)
    aid, _ = play_round(app, client, "83", answers=11)

    good = json.loads(progress_path.read_text(encoding="utf-8"))
    broken = json.loads(json.dumps(good))
    broken["students"]["83"]["stage_progress"] = "abc"
    progress_path.write_text(json.dumps(broken, indent=2), encoding="utf-8")
    before = progress_path.read_bytes()

    client.get(f"/api/attempts/{aid}/question")
    r = client.post(f"/api/attempts/{aid}/answer", json={"question_number": 12, "answer": correct_answer_for(app, aid)})
    assert r.status_code == 200 and r.json()["save_status"] == "pending_save"
    assert client.post(f"/api/attempts/{aid}/finalize").json()["code"] == "profile_invalid"
    assert client.get(f"/api/attempts/{aid}/results").json()["code"] == "save_pending"
    assert progress_path.read_bytes() == before  # not applied, not discarded

    progress_path.write_text(json.dumps(good, indent=2), encoding="utf-8")  # a grown-up repairs it
    saved = client.post(f"/api/attempts/{aid}/finalize").json()
    assert saved["saved"] and saved["mastery_after"] == 75.0
    client.post(f"/api/attempts/{aid}/finalize")
    assert stored(progress_path, "83")["total_attempts"] == 3  # applied exactly once


def test_store_api_raises_profile_invalid(progress_path):
    with_profile(progress_path, "neg", {"student_id": "neg", "stage_index": -1})
    store = ProgressStore(progress_path)
    with pytest.raises(ProfileInvalidError) as info:
        store.get_student("neg")
    assert "stage_index -1" in str(info.value)
    with pytest.raises(ProfileInvalidError):
        store.get_or_create_student("neg", "X", "1")
    assert stored(progress_path, "neg") == {"student_id": "neg", "stage_index": -1}
    assert store.get_student("83")["stage_progress"] == 25.0


# ------------------------------------------------------------------- CLI

def test_cli_explains_quarantine_and_changes_nothing(progress_path, monkeypatch, capsys):
    cli = pytest.importorskip("dinsii_addition_game_FIXED", reason=(
        "Terminal CLI is not part of the Student App integration (file not copied). "
        "Engine behaviour stays covered by test_quarantined_profile_is_refused_everywhere and test_quarantine_is_logged_at_startup."))
    before = with_profile(progress_path, "neg", {"student_id": "neg", "stage_index": -1})
    monkeypatch.setattr(cli, "PROGRESS_FILE", progress_path)
    monkeypatch.setattr("builtins.input", lambda prompt="": "neg")
    with pytest.raises(SystemExit) as info:
        cli.main()
    out = capsys.readouterr().out
    assert info.value.code == 3
    assert "keeping it safe" in out and "stage_index -1" in out and "python -m dinsii.check" in out
    assert progress_path.read_bytes() == before


def test_cli_does_not_save_onto_a_profile_that_became_invalid(progress_path, monkeypatch, capsys):
    cli = pytest.importorskip("dinsii_addition_game_FIXED", reason=(
        "Terminal CLI is not part of the Student App integration (file not copied). "
        "Engine behaviour stays covered by test_round_stays_pending_if_profile_becomes_invalid_before_saving."))
    store = ProgressStore(progress_path)
    captured: list = []
    real_build = cli.build_stage_questions
    monkeypatch.setattr(cli, "build_stage_questions", lambda st: captured.extend(real_build(st)) or captured)
    count = {"n": 0}

    def fake_input(prompt=""):
        if "ready" in prompt:
            return ""
        value = captured[count["n"]].expected_input
        count["n"] += 1
        if count["n"] == 12:  # the file is damaged while the child answers Q12
            data = json.loads(progress_path.read_text(encoding="utf-8"))
            data["students"]["83"]["attempts_in_stage"] = -4
            progress_path.write_text(json.dumps(data), encoding="utf-8")
        return value

    monkeypatch.setattr("builtins.input", fake_input)
    cli.play_attempt(store, "83")
    out = capsys.readouterr().out
    assert "This round was NOT saved." in out and "Mastery gained" not in out
    assert stored(progress_path, "83")["attempts_in_stage"] == -4
    assert stored(progress_path, "83")["total_attempts"] == 2


# ------------------------------------------------------------ check tool

def test_check_tool_reports_and_is_read_only(progress_path, capsys):
    assert check.main([str(progress_path)]) == 0
    before = with_profile(progress_path, "neg", {"student_id": "neg", "stage_index": -1})
    assert check.main([str(progress_path)]) == 1
    out = capsys.readouterr().out
    assert "QUARANTINED 'neg'" in out and "ok          '83'" in out
    assert progress_path.read_bytes() == before
    assert not progress_path.with_name(progress_path.name + ".lock").exists()


def test_check_tool_blocks_duplicates_and_bad_json(progress_path, capsys):
    progress_path.write_text('{"version": 1, "students": {"a": {}, "a": {}}}', encoding="utf-8")
    assert check.main([str(progress_path)]) == 2
    progress_path.write_text('{"version": 1, "students": ', encoding="utf-8")
    assert check.main([str(progress_path)]) == 2
    assert "BLOCKED" in capsys.readouterr().out
