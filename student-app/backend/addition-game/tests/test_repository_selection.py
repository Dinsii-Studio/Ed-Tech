"""Phase 3a: backend selection. JSON stays the default everywhere; PostgreSQL
only when asked for explicitly, and only on this computer."""

from __future__ import annotations

import pytest

from dinsii.api import create_app
from dinsii.attempts import AttemptService
from dinsii.journal import AttemptJournal
from dinsii.repository import JsonRepository, open_repository
from dinsii.storage import ProgressStore


def test_default_backend_is_json(progress_path, monkeypatch):
    monkeypatch.delenv("DINSII_STORAGE", raising=False)
    repo = open_repository(progress_path)
    assert isinstance(repo, JsonRepository) and repo.path == progress_path
    app = create_app(progress_path, backup_on_start=False)
    assert app.state.repo.kind == "json"
    assert isinstance(app.state.store, ProgressStore) and app.state.store.path == progress_path
    assert isinstance(app.state.attempts.journal, AttemptJournal)
    assert app.state.attempts.store is app.state.store  # the Phase 2 test seam


def test_attempt_service_still_accepts_a_progress_store(store):
    service = AttemptService(store)
    assert service.store is store and service.repo.store is store


def test_unknown_backend_is_refused(progress_path, monkeypatch):
    monkeypatch.setenv("DINSII_STORAGE", "mongodb")
    with pytest.raises(ValueError, match="DINSII_STORAGE"):
        open_repository(progress_path)


def test_postgres_needs_an_explicit_url(progress_path, monkeypatch):
    monkeypatch.setenv("DINSII_STORAGE", "postgres")
    monkeypatch.delenv("DINSII_DATABASE_URL", raising=False)
    with pytest.raises(ValueError, match="DINSII_DATABASE_URL"):
        open_repository(progress_path)


@pytest.mark.parametrize("host", ["10.0.0.7", "db.internal", "0.0.0.0"])
def test_postgres_mode_refuses_network_databases(progress_path, monkeypatch, host):
    monkeypatch.setenv("DINSII_STORAGE", "postgres")
    monkeypatch.setenv("DINSII_DATABASE_URL", f"postgresql://u:p@{host}:5432/dinsii")
    with pytest.raises(ValueError, match="this computer"):
        open_repository(progress_path)


def test_describe_never_shows_the_password():
    from dinsii.pg.db import parse_url
    assert "s3cret" not in parse_url("postgresql://u:s3cret@127.0.0.1:5/d").redacted()
