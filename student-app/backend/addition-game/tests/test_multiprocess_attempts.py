"""Regression tests for the known multi-process limit (Phase 3a verification).

Two real OS processes (tests/mp_worker.py) share one storage backend, as two
uvicorn workers would. Attempt state (`current`, results, the per-attempt
lock, the "one unfinished round per student" check) lives in each process's
memory, and the journal write is a blind upsert, so the processes do not see
each other's progress.

These are STRICT xfails: they fail today (reproducing the defect) and will
report XPASS - failing the suite - once the fix lands, so the marker must
then be removed. The fix is NOT implemented (awaiting approval).
Run on both backends: the limit is not specific to PostgreSQL.
Synthetic data only.
"""

from __future__ import annotations

import copy
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from tests.pg_support import make_backend, pg_server  # noqa: F401  (fixtures)
from tests.test_repository_contract import SEED

ROOT = Path(__file__).resolve().parent.parent
REASON = ("Known Phase 3a limit: attempt state is per process and the journal write is an unconditional "
          "upsert, so a second server process accepts what the first already accepted. Fix awaits approval.")


class Worker:
    def __init__(self, env: dict[str, str]) -> None:
        self.proc = subprocess.Popen([sys.executable, "-m", "tests.mp_worker"], cwd=ROOT, env=env,
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def __call__(self, **cmd):
        self.proc.stdin.write(json.dumps(cmd) + "\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        assert line, "worker exited unexpectedly"
        return json.loads(line)

    def close(self) -> None:
        try:
            self(op="quit")
        finally:
            self.proc.wait(30)


@pytest.fixture(params=["json", "postgres"])
def worker_env(request, tmp_path):
    repo = make_backend(request.param, request, tmp_path, copy.deepcopy(SEED))
    env = {k: v for k, v in os.environ.items() if not k.startswith("DINSII_")}
    if request.param == "json":
        env |= {"DINSII_STORAGE": "json", "DINSII_PROGRESS_FILE": str(repo.path)}
    else:
        env |= {"DINSII_STORAGE": "postgres", "DINSII_DATABASE_URL": repo.url}
    return env


@pytest.fixture
def two_workers(worker_env):
    a, b = Worker(worker_env), Worker(worker_env)
    yield a, b
    a.close()
    b.close()


@pytest.mark.xfail(strict=True, reason=REASON)
def test_second_process_refuses_an_answer_the_first_already_accepted(two_workers):
    a, b = two_workers
    started = a(op="start", student="B2")
    aid = started["attempt_id"]
    assert a(op="serve", attempt_id=aid)["question_number"] == 1
    # Process B comes up (or restarts) and loads the shared journal.
    assert b(op="recover")["ok"]
    assert b(op="serve", attempt_id=aid)["question_number"] == 1

    first = a(op="answer", attempt_id=aid, question_number=1)
    assert first["ok"] and first["current"] == 1
    second = b(op="answer", attempt_id=aid, question_number=1)
    # Required behaviour: question 1 is already answered -> AttemptConflict.
    # Today process B accepts it a second time (second == {"ok": True, ...}).
    assert second == {"ok": False, "error": "AttemptConflict", "detail": second.get("detail")}


@pytest.mark.xfail(strict=True, reason=REASON)
def test_second_process_resumes_instead_of_opening_a_second_round(two_workers):
    a, b = two_workers
    assert b(op="recover")["ok"]           # B is already running ...
    first = a(op="start", student="B2")    # ... when A opens a round for the student
    assert first["ok"] and not first["resumed"]
    second = b(op="start", student="B2")
    # Required behaviour: one unfinished round per student, so B resumes A's
    # round. Today B opens a second round with different questions (re-roll).
    assert second["ok"] and second["resumed"] and second["attempt_id"] == first["attempt_id"]
