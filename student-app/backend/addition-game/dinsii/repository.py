"""Storage backends behind one interface (Phase 3a).

The JSON progress file stays the DEFAULT and the source of truth. PostgreSQL
is selectable only explicitly (DINSII_STORAGE=postgres), and in Phase 3a only
for a database on this computer (tests, migration rehearsals).

Interface used by the engine, the API and the CLI:

* load()                        -> ProgressData: every student + validation reports
* get_student(sid)              -> profile | None; ProfileInvalidError if quarantined
* get_or_create_student(...)    -> (profile, is_new)
* student_transaction(sid)      -> context manager yielding ProgressData that
                                   contains at least `sid` (if it exists); changes
                                   to that student are saved atomically on exit,
                                   an exception aborts without writing.
* integrity_report()            -> {"quarantined": {...}, "warnings": {...}}
* backup(tag)                   -> safety copy (JSON) or None
* attempt_journal()             -> the attempt journal for this backend (audit H3)
* describe()                    -> text for logs/CLI (never contains a password)
"""

from __future__ import annotations

import contextlib
import os
from pathlib import Path
from typing import Any, ContextManager, Iterator, Protocol

from .journal import AttemptJournal, journal_path_for
from .storage import ProgressData, ProgressStore

STORAGE_ENV = "DINSII_STORAGE"
DATABASE_URL_ENV = "DINSII_DATABASE_URL"
BACKENDS = ("json", "postgres")


class Repository(Protocol):
    kind: str

    def describe(self) -> str: ...
    def load(self) -> ProgressData: ...
    def get_student(self, student_id: str) -> dict[str, Any] | None: ...
    def get_or_create_student(self, student_id: str, student_name: str = "",
                              class_level: str = "") -> tuple[dict[str, Any], bool]: ...
    def student_transaction(self, student_id: str) -> ContextManager[ProgressData]: ...
    def integrity_report(self) -> dict[str, Any]: ...
    def backup(self, tag: str = "auto") -> Any: ...
    def attempt_journal(self) -> Any: ...
    def close(self) -> None: ...


def _report_of(data: ProgressData) -> dict[str, Any]:
    return {
        "quarantined": data.quarantined,
        "warnings": {sid: list(r.warnings) for sid, r in data.reports.items() if r.warnings},
    }


class JsonRepository:
    """The existing JSON file store, unchanged. Every call goes through the
    same ProgressStore instance (`self.store`), so its behaviour - locking,
    retries, atomic fsync'd writes, validation, quarantine - is exactly the
    Phase 2 behaviour."""

    kind = "json"

    def __init__(self, store: ProgressStore) -> None:
        self.store = store

    @property
    def path(self) -> Path:
        return self.store.path

    @property
    def backup_dir(self) -> Path:
        return self.store.backup_dir

    def describe(self) -> str:
        return str(self.store.path.resolve())

    def load(self) -> ProgressData:
        return self.store.load()

    def get_student(self, student_id: str) -> dict[str, Any] | None:
        return self.store.get_student(student_id)

    def get_or_create_student(self, student_id: str, student_name: str = "",
                              class_level: str = "") -> tuple[dict[str, Any], bool]:
        return self.store.get_or_create_student(student_id, student_name, class_level)

    @contextlib.contextmanager
    def student_transaction(self, student_id: str) -> Iterator[ProgressData]:
        # `self.store.transaction` is looked up at call time on purpose: the
        # crash tests replace it on the store instance.
        with self.store.transaction() as data:
            yield data

    def integrity_report(self) -> dict[str, Any]:
        return _report_of(self.store.load())

    def backup(self, tag: str = "auto") -> Path | None:
        return self.store.backup(tag)

    def attempt_journal(self) -> AttemptJournal:
        return AttemptJournal(journal_path_for(self.store.path), self.store.backup_dir)

    def close(self) -> None:
        pass


def as_repository(obj: Any) -> Any:
    """Accept a ProgressStore (existing callers) or a repository."""
    if isinstance(obj, ProgressStore):
        return JsonRepository(obj)
    return obj


def selected_backend() -> str:
    backend = os.environ.get(STORAGE_ENV, "json").strip().lower() or "json"
    if backend not in BACKENDS:
        raise ValueError(f"{STORAGE_ENV} must be one of {', '.join(BACKENDS)}; found {backend!r}.")
    return backend


def open_repository(progress_path: Path | None = None, *, backend: str | None = None,
                    database_url: str | None = None) -> Any:
    """The configured backend. Default: the JSON progress file."""
    backend = backend or selected_backend()
    if backend == "json":
        return JsonRepository(ProgressStore(progress_path))
    url = database_url or os.environ.get(DATABASE_URL_ENV, "")
    if not url:
        raise ValueError(f"{STORAGE_ENV}=postgres needs {DATABASE_URL_ENV}.")
    from .pg.repository import PostgresRepository  # imported only when selected
    return PostgresRepository.connect(url)
