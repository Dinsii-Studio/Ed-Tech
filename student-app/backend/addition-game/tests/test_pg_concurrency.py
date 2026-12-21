"""Phase 3a: concurrency on the PostgreSQL backend. Separate repositories
(each with its own connection pool) stand in for separate server processes.
Synthetic data only."""

from __future__ import annotations

import builtins
import copy
import threading

import pytest

# Student App integration: the terminal CLI (dinsii_addition_game_FIXED.py) is
# deliberately not copied. Its tests skip explicitly (see the skipped test_cli_* tests).
from dinsii.attempts import AttemptConflict, AttemptService
from dinsii.mastery import apply_attempt_result
from dinsii.pg.repository import PostgresRepository
from dinsii.storage import StorageError, StorageUnavailableError
from tests.pg_support import make_backend, pg_server  # noqa: F401  (fixtures)
from tests.test_repository_contract import SEED

THREADS = 12


@pytest.fixture
def pg(request, tmp_path):
    return make_backend("postgres", request, tmp_path, copy.deepcopy(SEED))


def run_together(fn, n=THREADS):
    """Start n threads at the same instant; collect results/exceptions."""
    barrier = threading.Barrier(n)
    out: list = [None] * n

    def worker(i):
        barrier.wait()
        try:
            out[i] = ("ok", fn(i))
        except BaseException as exc:  # noqa: BLE001
            out[i] = ("err", exc)
    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(120)
    return out


def history_ids(repo, sid):
    return [h.get("attempt_id") for h in repo.get_student(sid)["attempt_history"] if isinstance(h, dict)]


def finish_round_unsaved(repo, sid="A1"):
    """Answer all 12 correctly while saving fails: the round is pending_save
    in the (database) journal."""
    service = AttemptService(repo)
    real = repo.student_transaction
    repo.student_transaction = lambda s: (_ for _ in ()).throw(StorageUnavailableError("down"))
    try:
        attempt, _ = service.start(sid)
        while not attempt.finished:
            a, q = service.current_question(attempt.attempt_id)
            service.submit(attempt.attempt_id, a.current + 1, q.expected_input)
    finally:
        del repo.student_transaction
    assert attempt.save_status == "pending_save"
    return attempt.attempt_id


def test_parallel_recovery_of_a_pending_save_applies_it_once(pg):
    attempt_id = finish_round_unsaved(pg)
    repos = [PostgresRepository.connect(pg.url) for _ in range(THREADS)]
    try:
        results = run_together(lambda i: AttemptService(repos[i]).recover())
        assert all(kind == "ok" for kind, _ in results), results
    finally:
        for r in repos:
            r.close()
    assert history_ids(pg, "A1").count(attempt_id) == 1
    a1 = pg.get_student("A1")
    assert a1["stage_progress"] == 75.0 and a1["total_attempts"] == 6  # 25.0 + 50, once


def test_parallel_finalize_calls_apply_once(pg):
    attempt_id = finish_round_unsaved(pg)
    services = [AttemptService(PostgresRepository.connect(pg.url)) for _ in range(THREADS)]
    for s in services:  # load the journal without finalising (recover would save)
        for aid, record in s.journal.read_all().items():
            from dinsii.attempts import Attempt
            s._attempts[aid] = Attempt.from_record(record)
    try:
        results = run_together(lambda i: services[i].finalize(attempt_id).save_status)
    finally:
        for s in services:
            s.repo.close()
    assert [r for r in results] == [("ok", "saved")] * THREADS
    assert history_ids(pg, "A1").count(attempt_id) == 1
    assert pg.get_student("A1")["stage_progress"] == 75.0


def test_same_question_answered_concurrently_is_accepted_once(pg):
    service = AttemptService(pg)
    attempt, _ = service.start("B2")
    a, q = service.current_question(attempt.attempt_id)
    results = run_together(lambda i: service.submit(attempt.attempt_id, 1, q.expected_input))
    accepted = [r for r in results if r[0] == "ok"]
    refused = [r for r in results if r[0] == "err"]
    assert len(accepted) == 1 and all(isinstance(e, AttemptConflict) for _, e in refused)
    record = service.journal.read_all()[attempt.attempt_id]
    assert record["current"] == 1 and record["results"] == [True]


def test_concurrent_writers_never_lose_updates(pg, monkeypatch):
    """Many web-style saves plus a real CLI round on one student at once."""
    cli = pytest.importorskip("dinsii_addition_game_FIXED", reason=(
        "Terminal CLI is not part of the Student App integration (file not copied). "
        "Engine behaviour stays covered by test_concurrent_writers_with_a_full_web_round_never_lose_updates."))
    sid = "B2"  # stage 6, 0.3 progress: score-0 rounds never change the stage
    captured = []
    real_build = cli.build_stage_questions
    monkeypatch.setattr(cli, "build_stage_questions", lambda st: captured.extend(real_build(st)) or captured)
    answers = iter([""] + ["wrong"] * 12)
    monkeypatch.setattr(builtins, "input", lambda prompt="": next(answers))

    def web_save(i):
        with _Repo(pg.url) as repo:
            with repo.student_transaction(sid) as data:
                data.require_valid(sid)
                apply_attempt_result(data["students"][sid], 5, 0, [1.0] * 12, attempt_id=f"web-{i}")

    def worker(i):
        if i == 0:
            return cli.play_attempt(PostgresRepository.connect(pg.url), sid)
        return web_save(i)

    results = run_together(worker)
    assert all(kind == "ok" for kind, _ in results), results
    b2 = pg.get_student(sid)
    ids = history_ids(pg, sid)
    assert len(ids) == THREADS and len(set(ids)) == THREADS
    assert sum(1 for x in ids if x.startswith("cli-")) == 1
    assert b2["total_attempts"] == 12 + THREADS and b2["attempts_in_stage"] == THREADS
    assert b2["stage_progress"] == 0.30000000000000004  # +0.0 each time, exactly


def test_concurrent_writers_with_a_full_web_round_never_lose_updates(pg):
    """Student App integration: the equivalent of the CLI test above, through
    the approved engine instead of the terminal CLI. Many direct saves plus
    one real 12-question round (AttemptService, as the game API plays it),
    all on one student at once."""
    sid = "B2"  # stage 6, 0.3 progress: score-0 rounds never change the stage

    def web_save(i):
        with _Repo(pg.url) as repo:
            with repo.student_transaction(sid) as data:
                data.require_valid(sid)
                apply_attempt_result(data["students"][sid], 5, 0, [1.0] * 12, attempt_id=f"web-{i}")

    def web_round():
        service = AttemptService(PostgresRepository.connect(pg.url))
        attempt, _ = service.start(sid)
        while not attempt.finished:
            current, _question = service.current_question(attempt.attempt_id)
            service.submit(attempt.attempt_id, current.current + 1, "wrong")
        assert attempt.save_status == "saved"
        return attempt.attempt_id

    def worker(i):
        if i == 0:
            return web_round()
        return web_save(i)

    results = run_together(worker)
    assert all(kind == "ok" for kind, _ in results), results
    round_id = results[0][1]
    b2 = pg.get_student(sid)
    ids = history_ids(pg, sid)
    assert len(ids) == THREADS and len(set(ids)) == THREADS
    assert ids.count(round_id) == 1 and sum(1 for x in ids if not x.startswith("web-")) == 1
    assert b2["total_attempts"] == 12 + THREADS and b2["attempts_in_stage"] == THREADS
    assert b2["stage_progress"] == 0.30000000000000004  # +0.0 each time, exactly


class _Repo:
    def __init__(self, url):
        self.repo = PostgresRepository.connect(url)

    def __enter__(self):
        return self.repo

    def __exit__(self, *exc):
        self.repo.close()


def test_get_or_create_race_creates_one_student(pg):
    repos = [PostgresRepository.connect(pg.url) for _ in range(THREADS)]
    try:
        results = run_together(lambda i: repos[i].get_or_create_student("RACE-1", f"Name{i}", "2"))
    finally:
        for r in repos:
            r.close()
    assert all(kind == "ok" for kind, _ in results), results
    assert sum(1 for _, (profile, is_new) in results if is_new) == 1
    assert list(pg.load()["students"]).count("RACE-1") == 1


def test_database_refuses_a_second_entry_for_one_attempt(pg):
    """Backstop below the duplicate guard: even code that skipped the guard
    cannot apply a round twice."""
    def apply(i):
        with _Repo(pg.url) as repo, repo.student_transaction("B2") as data:
            apply_attempt_result(data["students"]["B2"], 5, 12, [1.0] * 12, attempt_id="same-round")
    results = run_together(apply, n=4)
    assert sum(kind == "ok" for kind, _ in results) == 1
    errors = [e for kind, e in results if kind == "err"]
    assert all(isinstance(e, StorageError) for e in errors)
    assert history_ids(pg, "B2").count("same-round") == 1


@pytest.mark.xfail(strict=True, reason="Known Phase 3a limit (documented): answer-once is guaranteed within one "
                                       "server process; two processes resuming the same round can each accept "
                                       "an answer to the same question. Run one worker until Phase 3b.")
def test_cross_process_answer_once(pg):
    first = AttemptService(pg)
    attempt, _ = first.start("B2")
    first.current_question(attempt.attempt_id)
    second = AttemptService(PostgresRepository.connect(pg.url))
    second.recover()
    q = attempt.questions[0]
    first.submit(attempt.attempt_id, 1, q.expected_input)
    with pytest.raises(AttemptConflict):
        second.submit(attempt.attempt_id, 1, q.expected_input)
