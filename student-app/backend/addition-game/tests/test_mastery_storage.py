"""Mastery maths, stage unlocking, persistence and existing-data safety."""

from __future__ import annotations

import json

import pytest

from dinsii.mastery import apply_attempt_result, mastery_gain
from dinsii.storage import ProgressStore, StorageError

TIMES = [5.0] * 12


def test_existing_profiles_load_intact(store):
    noor = store.get_student("7316")
    assert noor["student_name"] == "Noor" and noor["class_level"] == "2"
    assert noor["stage_index"] == 3 and noor["stage_progress"] == 0.0
    kiran = store.get_student("83")
    assert kiran["stage_progress"] == 25.0
    assert kiran["attempt_history"][0]["score"] == 3


def test_new_student_registration_and_no_duplicates(store):
    profile, is_new = store.get_or_create_student("777", "Ana", "3")
    assert is_new and profile["stage_index"] == 0
    again, is_new2 = store.get_or_create_student("777", "", "")
    assert not is_new2 and again["student_name"] == "Ana"
    assert list(store.load()["students"]).count("777") == 1


def test_returning_student_keeps_progress(store):
    profile, is_new = store.get_or_create_student("83", "", "")
    assert not is_new and profile["stage_progress"] == 25.0 and profile["total_attempts"] == 2


def test_mastery_example_9_of_12_is_37_5():
    assert mastery_gain(9) == 37.5
    profile = _fresh()
    out = apply_attempt_result(profile, 0, 9, TIMES)
    assert out.mastery_gained == 37.5 and out.mastery_after == 37.5
    assert not out.stage_completed and profile["stage_index"] == 0


def test_two_perfect_attempts_unlock_next_stage():
    profile = _fresh()
    first = apply_attempt_result(profile, 0, 12, TIMES)
    assert not first.stage_completed and profile["stage_progress"] == 50
    second = apply_attempt_result(profile, 0, 12, TIMES)
    assert second.stage_completed and second.next_stage_number == 2
    assert profile["stage_index"] == 1 and profile["stage_progress"] == 0.0
    assert profile["completed_stages"] == 1 and profile["attempts_in_stage"] == 0
    assert profile["total_attempts"] == 2 and len(profile["attempt_history"]) == 2


def test_proportional_mastery_and_cap():
    profile = _fresh()
    for score in (9, 9, 9):  # 37.5 * 3 = 112.5 -> capped at 100
        out = apply_attempt_result(profile, profile["stage_index"], score, TIMES)
    assert out.stage_completed and out.mastery_after == 100


def test_float_sums_reach_exactly_100():
    profile = _fresh()
    apply_attempt_result(profile, 0, 11, TIMES)
    apply_attempt_result(profile, 0, 1, TIMES)  # 45.833.. + 4.166.. = 50
    apply_attempt_result(profile, 0, 7, TIMES)
    out = apply_attempt_result(profile, 0, 5, TIMES)  # 29.166.. + 20.833.. = 50
    assert out.stage_completed


def test_history_entry_keeps_original_schema():
    profile = _fresh()
    apply_attempt_result(profile, 0, 9, TIMES)
    assert set(profile["attempt_history"][0]) == {
        "stage_number", "stage_label", "attempt_number", "score", "total_questions",
        "accuracy_percent", "mastery_before", "mastery_gained", "mastery_after",
        "average_response_seconds", "completed_at"}


def test_stage_mismatch_is_rejected():
    with pytest.raises(ValueError):
        apply_attempt_result(_fresh(), 3, 12, TIMES)


def test_progress_persists_across_store_instances(store, progress_path):
    with store.transaction() as data:
        apply_attempt_result(data["students"]["7316"], 3, 12, TIMES)
    reloaded = ProgressStore(progress_path).get_student("7316")
    assert reloaded["stage_progress"] == 50 and reloaded["total_attempts"] == 8
    assert ProgressStore(progress_path).get_student("83")["stage_progress"] == 25.0


def test_corrupt_file_is_never_overwritten(progress_path):
    progress_path.write_text("{ not json", encoding="utf-8")
    store = ProgressStore(progress_path)
    with pytest.raises(StorageError):
        store.get_or_create_student("1", "x", "1")
    assert progress_path.read_text(encoding="utf-8") == "{ not json"


def test_old_profiles_missing_keys_are_migrated(progress_path):
    progress_path.write_text(json.dumps({"version": 1, "students": {
        "9": {"student_id": "9", "student_name": "Old"}}}), encoding="utf-8")
    profile = ProgressStore(progress_path).get_student("9")
    assert profile["stage_index"] == 0 and profile["attempt_history"] == []


def test_backup_creates_copy(store):
    path = store.backup("test")
    assert path.exists() and json.loads(path.read_text())["students"]["7316"]


def _fresh():
    return {"student_id": "x", "student_name": "x", "class_level": "1", "stage_index": 0,
            "stage_progress": 0.0, "attempts_in_stage": 0, "total_attempts": 0,
            "completed_stages": 0, "attempt_history": []}
