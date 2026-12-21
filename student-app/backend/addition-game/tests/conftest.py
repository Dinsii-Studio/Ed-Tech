"""Shared fixtures. Tests NEVER touch the real progress file: they work on
a temporary copy of the regression seed (tests/fixtures/regression_seed.json).
The seed is generated, fictional data: invented IDs (7316, 83), names, classes,
attempt histories and timestamps, produced with the engine's own mastery rules.
It is not derived from any real student. Tests never read real progress files."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dinsii.api import create_app
from dinsii.storage import ProgressStore

ROOT = Path(__file__).resolve().parent.parent
SEED = ROOT / "tests" / "fixtures" / "regression_seed.json"


@pytest.fixture
def progress_path(tmp_path: Path) -> Path:
    target = tmp_path / "dinsii_student_progress.json"
    shutil.copy(SEED, target)
    return target


@pytest.fixture
def store(progress_path: Path) -> ProgressStore:
    return ProgressStore(progress_path, backup_dir=progress_path.parent / "backups")


@pytest.fixture
def app(progress_path: Path):
    return create_app(progress_path, backup_on_start=False)


@pytest.fixture
def client(app) -> TestClient:
    return TestClient(app)


def correct_answer_for(app, attempt_id: str) -> str:
    """Peek at the server-side engine (tests only) to answer correctly."""
    attempt = app.state.attempts.get(attempt_id)
    return attempt.questions[attempt.current].expected_input
