"""Attempt journal (audit H3): rounds in progress survive a server restart.

File: `<progress stem>.attempts.json` beside the progress file, e.g.
`dinsii_student_progress.attempts.json`. It holds only rounds that are in
play, waiting to be saved, or recently finished; permanent learning history
stays in the progress file and never expires.

    {"version": 1, "attempts": {"<attempt_id>": {record}, ...}}

Writes are read-modify-write under a cross-process lock (its own `.lock`
side-car), durable (fsync) and atomic (temp file + os.replace), with the same
retry behaviour as the progress file. Records that fail validation, or a
journal that cannot be parsed at all, are copied into
`backups/attempts-quarantine-*.json` and logged - never silently dropped.
A journal written by a newer Dinsii stops startup, so it is never overwritten.

The journal contains each round's questions, including their answers. Like
the progress file, it is server-side data and is never sent to the browser.
"""

from __future__ import annotations

import contextlib
import json
import logging
import math
import threading
import time
from dataclasses import fields
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable, Iterator

from . import config
from .mastery import AttemptOutcome
from .questions import FORMATS, Question
from .stages import TOTAL_STAGES
from .storage import (
    StorageIntegrityError, StorageUnavailableError, _os_file_lock, atomic_write_text,
)
from .validation import parse_database

log = logging.getLogger("dinsii.journal")

JOURNAL_VERSION = 1
STATUSES = {"playing", "pending_save", "saved", "not_applied"}
_QUESTION_FIELDS = {f.name for f in fields(Question)}
_OUTCOME_FIELDS = {f.name for f in fields(AttemptOutcome)}


def journal_path_for(progress_path: Path) -> Path:
    return progress_path.with_name(progress_path.stem + ".attempts.json")


def _finite_number(value: Any) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def validate_record(attempt_id: str, record: Any) -> list[str]:
    """Problems that make a journal record unusable (empty list = valid)."""
    if not isinstance(record, dict):
        return ["record is not an object"]
    errors: list[str] = []
    if record.get("attempt_id") != attempt_id:
        errors.append("attempt_id does not match its key")
    if not isinstance(record.get("student_id"), str) or not record["student_id"]:
        errors.append("student_id missing")
    stage = record.get("stage_index")
    if type(stage) is not int or not 0 <= stage < TOTAL_STAGES:
        errors.append("stage_index invalid")
    questions = record.get("questions")
    if not isinstance(questions, list) or len(questions) != config.SESSION_SIZE:
        errors.append(f"questions must be a list of {config.SESSION_SIZE}")
        questions = []
    for q in questions:
        if not isinstance(q, dict) or set(q) != _QUESTION_FIELDS or q.get("format_name") not in FORMATS \
                or not isinstance(q.get("expected_input"), str) or not isinstance(q.get("display"), dict):
            errors.append("a question is malformed")
            break
    current = record.get("current")
    if type(current) is not int or not 0 <= current <= config.SESSION_SIZE:
        errors.append("current invalid")
        current = None
    results = record.get("results")
    times = record.get("response_times")
    if not isinstance(results, list) or any(type(r) is not bool for r in results):
        errors.append("results invalid")
    elif current is not None and len(results) != current:
        errors.append("results do not match current")
    if not isinstance(times, list) or any(not _finite_number(t) or t < 0 for t in times):
        errors.append("response_times invalid")
    elif current is not None and len(times) != current:
        errors.append("response_times do not match current")
    status = record.get("save_status")
    if status not in STATUSES:
        errors.append("save_status invalid")
    elif current is not None:
        finished = current == config.SESSION_SIZE
        if status == "playing" and finished:
            errors.append("finished round marked playing")
        if status in ("pending_save", "saved") and not finished:
            errors.append("unfinished round marked for saving")
    outcome = record.get("outcome")
    if outcome is not None and (not isinstance(outcome, dict) or set(outcome) != _OUTCOME_FIELDS):
        errors.append("outcome malformed")
    if status == "saved" and outcome is None and record.get("outcome_note") != "already-saved":
        errors.append("saved round has no outcome")
    if record.get("outcome_note") is not None and not isinstance(record["outcome_note"], str):
        errors.append("outcome_note invalid")
    for name in ("created_at", "updated_at"):
        if not _finite_number(record.get(name)):
            errors.append(f"{name} invalid")
    return errors


class AttemptJournal:
    def __init__(self, path: Path, backup_dir: Path | None = None) -> None:
        self.path = Path(path)
        self.backup_dir = Path(backup_dir) if backup_dir else self.path.parent / "backups"
        self._lock = threading.RLock()

    # -- low level ----------------------------------------------------------
    @contextlib.contextmanager
    def _locked(self) -> Iterator[None]:
        with self._lock, _os_file_lock(self.path.with_name(self.path.name + ".lock")):
            yield

    def _read_bytes(self) -> bytes | None:
        deadline = time.monotonic() + config.READ_RETRY_SECONDS
        while True:
            try:
                return self.path.read_bytes()
            except FileNotFoundError:
                return None
            except OSError as exc:  # e.g. Windows sharing violation
                if time.monotonic() > deadline:
                    raise StorageUnavailableError(f"Attempt journal {self.path} is in use: {exc}") from exc
                time.sleep(0.05)

    def quarantine(self, payload: Any, reason: str) -> Path:
        """Keep unusable journal content for a human; never just drop it."""
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        target = self.backup_dir / f"attempts-quarantine-{stamp}.json"
        if isinstance(payload, bytes):
            target.write_bytes(payload)
        else:
            target.write_text(json.dumps({"reason": reason, "records": payload}, indent=2), encoding="utf-8")
        log.error("Attempt journal: %s. Kept in %s for inspection.", reason, target)
        return target

    def _read(self) -> dict[str, Any]:
        """All records on disk (unvalidated). Caller holds the lock."""
        raw = self._read_bytes()
        if raw is None:
            return {}
        data = None
        for attempt in range(2):  # re-read once before deciding it is unusable
            try:
                parsed, duplicates = parse_database(raw)
                if isinstance(parsed, dict) and isinstance(parsed.get("attempts"), dict) and not duplicates:
                    data = parsed
                    break
            except (UnicodeDecodeError, ValueError, RecursionError):
                pass
            if attempt == 0:
                time.sleep(0.2)
                raw = self._read_bytes() or b""
        if data is None:
            # The whole file is unusable: keep a copy; it is replaced on the next write.
            self.quarantine(raw, "the journal file could not be read")
            return {}
        version = data.get("version")
        if type(version) is not int or version > JOURNAL_VERSION or version < 1:
            raise StorageIntegrityError(
                f"The attempt journal {self.path} has version {version!r}; this Dinsii supports "
                f"version {JOURNAL_VERSION}. Nothing has been changed. Use the matching Dinsii "
                "version, or move the journal file aside (unfinished rounds in it are then not resumed).")
        return data["attempts"]

    def _write(self, records: dict[str, Any]) -> None:
        payload = json.dumps({"version": JOURNAL_VERSION, "attempts": records}, indent=2)
        atomic_write_text(self.path, payload)

    # -- public API ---------------------------------------------------------
    def load(self) -> dict[str, dict[str, Any]]:
        """Valid records. Invalid ones are moved to a quarantine file (and
        removed from the journal) so they are kept but never used."""
        with self._locked():
            records = self._read()
            invalid = {aid: rec for aid, rec in records.items() if validate_record(aid, rec)}
            if invalid:
                for aid, rec in invalid.items():
                    log.error("Attempt journal record %r is invalid: %s", aid, "; ".join(validate_record(aid, rec)))
                self.quarantine(invalid, f"{len(invalid)} invalid record(s)")
                for aid in invalid:
                    del records[aid]
                self._write(records)
            return records

    def update(self, put: Iterable[dict[str, Any]] = (), remove: Iterable[str] = ()) -> None:
        """Durably write/replace and delete records in one atomic step.
        Raises StorageUnavailableError if it could not be written."""
        put, remove = list(put), list(remove)
        if not put and not remove:
            return
        with self._locked():
            records = self._read()
            for record in put:
                records[record["attempt_id"]] = record
            for attempt_id in remove:
                records.pop(attempt_id, None)
            self._write(records)

    def read_all(self) -> dict[str, Any]:
        """Raw records on disk (diagnostics and tests)."""
        with self._locked():
            return self._read()
