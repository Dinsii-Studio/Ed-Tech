"""Phase 3a: the repository contract, run against BOTH backends.

Every test here runs twice: on the JSON file (the default backend) and on
PostgreSQL. Synthetic data only.
"""

from __future__ import annotations

import copy

import pytest

from dinsii.mastery import apply_attempt_result, find_applied_entry
from dinsii.storage import ProfileInvalidError, StorageIntegrityError
from tests.pg_support import make_backend, pg_server  # noqa: F401  (fixtures)

SEED = {
    "version": 1,
    "students": {
        # Generated, fictional values: stage 3 (2 stages done), 2 rounds in this stage
        # (0/12, then 6/12); only the latest entry is kept, plus a malformed one.
        "A1": {"student_id": "A1", "student_name": "Asha", "class_level": "3", "stage_index": 2,
               "stage_progress": 25.0, "attempts_in_stage": 2, "total_attempts": 5, "completed_stages": 2,
               "attempt_history": [{"stage_number": 3, "stage_label": "1-1 | With Carry | Simple",
                                    "attempt_number": 2, "score": 6, "total_questions": 12,
                                    "accuracy_percent": 50.0, "mastery_before": 0.0, "mastery_gained": 25.0,
                                    "mastery_after": 25.0, "average_response_seconds": 8.42,
                                    "completed_at": "2026-05-07T15:40:00+00:00", "attempt_id": "seed-1"},
                                   "a malformed entry that must survive"],
               "created_at": "2026-04-28T09:30:00+00:00", "updated_at": "2026-05-07T15:40:00+00:00",
               "notes": {"kept": True}},
        "B2": {"student_id": "B2", "student_name": "Ravi", "class_level": "4", "stage_index": 5,
               "stage_progress": 0.30000000000000004, "attempts_in_stage": 0, "total_attempts": 12,
               "completed_stages": 4, "attempt_history": []},   # warning: completed != stage
        "Q": {"student_id": "Q", "stage_index": -1},             # quarantined
    },
}


@pytest.fixture(params=["json", "postgres"])
def repo(request, tmp_path):
    return make_backend(request.param, request, tmp_path, copy.deepcopy(SEED))


def test_get_student(repo):
    a1 = repo.get_student("A1")
    assert a1["student_name"] == "Asha" and a1["stage_progress"] == 25.0
    assert a1["attempt_history"][1] == "a malformed entry that must survive"
    assert a1["notes"] == {"kept": True}
    assert list(a1) == list(SEED["students"]["A1"])
    assert repo.get_student("nobody") is None
    with pytest.raises(ProfileInvalidError):
        repo.get_student("Q")


def test_load_order_reports_and_integrity(repo):
    data = repo.load()
    assert list(data["students"]) == ["A1", "B2", "Q"]
    assert data["students"]["Q"] == {"student_id": "Q", "stage_index": -1}  # verbatim
    assert list(data.quarantined) == ["Q"]
    report = repo.integrity_report()
    assert list(report["quarantined"]) == ["Q"]
    assert list(report["warnings"]) == ["A1", "B2"]  # A1: malformed history entry


def test_get_or_create_new_and_existing(repo):
    profile, is_new = repo.get_or_create_student("N-1", "Meera", "2")
    assert is_new and profile["stage_index"] == 0 and profile["stage_progress"] == 0.0
    again, is_new = repo.get_or_create_student("N-1", "", "")
    assert not is_new and again["student_name"] == "Meera"
    a1, is_new = repo.get_or_create_student("A1", "Asha K", "")
    assert not is_new and a1["student_name"] == "Asha K" and a1["class_level"] == "3"
    stored = repo.get_student("A1")
    assert stored["stage_progress"] == 25.0 and len(stored["attempt_history"]) == 2
    assert list(repo.load()["students"]) == ["A1", "B2", "Q", "N-1"]


def test_unicode_ids_and_names(repo):
    profile, is_new = repo.get_or_create_student("मीरा-7", "செல்வி 🦊", "३")
    assert is_new
    assert repo.get_student("मीरा-7")["student_name"] == "செல்வி 🦊"


def test_quarantined_profile_cannot_be_registered_or_changed(repo):
    with pytest.raises(ProfileInvalidError):
        repo.get_or_create_student("Q", "New name", "1")
    with pytest.raises(ProfileInvalidError):
        with repo.student_transaction("Q") as data:
            data.require_valid("Q")
    assert repo.load()["students"]["Q"] == {"student_id": "Q", "stage_index": -1}


def test_transaction_commits_and_aborts(repo):
    with repo.student_transaction("B2") as data:
        data["students"]["B2"]["class_level"] = "5"
    assert repo.get_student("B2")["class_level"] == "5"

    class Boom(Exception):
        pass
    with pytest.raises(Boom):
        with repo.student_transaction("B2") as data:
            data["students"]["B2"]["class_level"] = "9"
            apply_attempt_result(data["students"]["B2"], 5, 12, [1.0] * 12, attempt_id="never")
            raise Boom
    b2 = repo.get_student("B2")
    assert b2["class_level"] == "5" and b2["attempt_history"] == []


def test_apply_attempt_through_transaction(repo):
    with repo.student_transaction("A1") as data:
        data.require_valid("A1")
        outcome = apply_attempt_result(data["students"]["A1"], 2, 12, [2.0] * 12, attempt_id="att-xyz")
    assert outcome.mastery_after == 75.0 and not outcome.stage_completed
    a1 = repo.get_student("A1")
    assert a1["stage_progress"] == 75.0 and a1["attempts_in_stage"] == 3 and a1["total_attempts"] == 6
    assert find_applied_entry(a1, "att-xyz")["score"] == 12
    assert a1["attempt_history"][1] == "a malformed entry that must survive"  # earlier entries untouched


def test_missing_student_transaction_writes_nothing(repo):
    with repo.student_transaction("ghost") as data:
        assert "ghost" not in data["students"]
    assert repo.get_student("ghost") is None


def test_journal_contract(repo):
    journal = repo.attempt_journal()
    assert journal.load() == {}
    good = {"attempt_id": "j1", "student_id": "A1", "stage_index": 0, "questions": [], "current": 0,
            "results": [], "response_times": [], "save_status": "playing", "created_at": 1.0, "updated_at": 1.0}
    journal.update(put=[good])
    assert journal.read_all() == {"j1": good}
    journal.update(remove=["j1"])
    assert journal.read_all() == {}
    journal.update(put=[good, dict(good, attempt_id="j2")])
    journal.update(put=[dict(good, attempt_id="j1", current=0, updated_at=2.0)])
    assert list(journal.read_all()) == ["j1", "j2"]  # replacing keeps first-written order
    # invalid records (questions must be 12) are moved aside, not used and not lost
    assert journal.load() == {}
    assert journal.read_all() == {}


# ------------------------------------------------ PostgreSQL is stricter
@pytest.fixture
def pg_repo_seeded(request, tmp_path):
    return make_backend("postgres", request, tmp_path, copy.deepcopy(SEED))


def test_pg_history_is_append_only(pg_repo_seeded):
    repo = pg_repo_seeded
    with pytest.raises(StorageIntegrityError, match="append-only"):
        with repo.student_transaction("A1") as data:
            data["students"]["A1"]["attempt_history"][1] = "rewritten"
    with pytest.raises(StorageIntegrityError, match="append-only"):
        with repo.student_transaction("A1") as data:
            data["students"]["A1"]["attempt_history"].pop(0)
    assert repo.get_student("A1")["attempt_history"][1] == "a malformed entry that must survive"


def test_pg_transaction_is_scoped_to_one_student(pg_repo_seeded):
    repo = pg_repo_seeded
    with pytest.raises(StorageIntegrityError, match="only its own"):
        with repo.student_transaction("A1") as data:
            data["students"]["B2"] = {}
    with pytest.raises(StorageIntegrityError, match="Deleting"):
        with repo.student_transaction("A1") as data:
            del data["students"]["A1"]
    with pytest.raises(StorageIntegrityError, match="invalid profile"):
        with repo.student_transaction("A1") as data:
            data["students"]["A1"]["stage_progress"] = float("nan")
    assert repo.get_student("A1")["stage_progress"] == 25.0


def test_pg_newer_journal_version_stops(pg_repo_seeded):
    repo = pg_repo_seeded
    with repo.db.transaction() as conn:
        conn.run("UPDATE storage_meta SET value = '2' WHERE key = 'journal_version'")
    with pytest.raises(StorageIntegrityError, match="version 2"):
        repo.attempt_journal().load()


def test_pg_unavailable_database_is_storage_busy(pg_repo_seeded):
    from dinsii.pg.repository import PostgresRepository
    from dinsii.storage import StorageUnavailableError
    url = pg_repo_seeded.url.rsplit("@", 1)[0] + "@127.0.0.1:1/none"
    with pytest.raises(StorageUnavailableError):
        PostgresRepository.connect(url)
