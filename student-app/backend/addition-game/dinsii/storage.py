"""Student-progress persistence (JSON file, schema version 1 — unchanged).

Improvements over the original load/save pair:

* A corrupt or unreadable file is NEVER silently replaced by an empty
  database (the original did this, which would erase every student on the
  next save). A `StorageError` is raised instead.
* Every change happens inside `transaction()`: a process lock plus an OS file
  lock, re-read from disk, mutate, atomic write. The CLI and the web server
  can therefore run at the same time without overwriting each other.
* `backup()` writes a timestamped copy into backups/.
* Temporary file contention (Windows sharing violations from another Dinsii
  process, OneDrive or antivirus) is retried and reported as
  `StorageUnavailableError` - it is NEVER reported as corruption. Only content
  that is invalid on two consecutive reads is `StorageCorruptError` (audit H2).
* Saved values are validated on every read (audit H5, see validation.py).
  Whole-file problems (duplicate IDs, a newer schema version) raise
  `StorageIntegrityError` and stop the app. An invalid profile is
  QUARANTINED: kept byte-for-byte as stored (never normalised, corrected or
  deleted), refused by `get_student`/`get_or_create_student` with
  `ProfileInvalidError`, while every other student keeps working.
"""

from __future__ import annotations

import contextlib
import json
import os
import shutil
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Iterator

from . import config
from .mastery import utc_now
from .validation import (
    DatabaseIntegrityError, ProfileReport, check_database, parse_database, validate_profile,
)

SCHEMA_VERSION = 1

# Defaults applied to profiles written by older versions (same as original).
PROFILE_DEFAULTS: dict[str, Any] = {
    "stage_index": 0,
    "stage_progress": 0.0,
    "attempts_in_stage": 0,
    "total_attempts": 0,
    "completed_stages": 0,
}


class StorageError(RuntimeError):
    """Base class: the progress file cannot be used right now."""


class StorageCorruptError(StorageError):
    """Confirmed: the file content is invalid (checked twice). Needs a human."""


class StorageUnavailableError(StorageError):
    """Temporary: the file is in use or a write failed. Nothing on disk was
    changed by the failed operation; retrying later is safe."""


class StorageIntegrityError(StorageCorruptError):
    """The file parses but must not be used as a whole (duplicate student IDs,
    unsupported newer schema version). Nothing is changed; needs a human."""


class ProfileInvalidError(Exception):
    """One student's saved profile is invalid and is quarantined. It is kept
    exactly as stored and cannot be played, changed or re-registered."""

    def __init__(self, student_id: str, errors: list[str]):
        self.student_id = student_id
        self.errors = list(errors)
        super().__init__(f"Profile {student_id!r} is quarantined: " + "; ".join(self.errors))


class ProgressData(dict):
    """The parsed file (a plain dict when serialised) plus what validation
    found on this read. The attributes are never written to disk."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.reports: dict[str, ProfileReport] = {}

    @property
    def quarantined(self) -> dict[str, list[str]]:
        return {sid: r.errors for sid, r in self.reports.items() if r.quarantined}

    def require_valid(self, student_id: str) -> None:
        report = self.reports.get(student_id)
        if report is not None and report.quarantined:
            raise ProfileInvalidError(student_id, report.errors)


def normalise_profile(student_id: str, profile: dict[str, Any]) -> dict[str, Any]:
    """Fill in missing keys without touching existing values."""
    for key, value in PROFILE_DEFAULTS.items():
        profile.setdefault(key, value)
    profile.setdefault("attempt_history", [])
    profile.setdefault("student_id", student_id)
    profile.setdefault("student_name", student_id)
    profile.setdefault("class_level", "Not specified")
    return profile


def build_progress_data(raw_data: dict[str, Any], duplicates: list[str], label: str) -> ProgressData:
    """Validate a parsed progress file and normalise its valid profiles,
    exactly as the JSON backend does on every read. Shared with the
    PostgreSQL importer (Phase 3a) so both see identical data.
    Raises StorageIntegrityError for whole-file problems."""
    try:
        check_database(raw_data, duplicates)
    except DatabaseIntegrityError as exc:
        raise StorageIntegrityError(f"{label}: {exc}") from exc
    data = ProgressData(raw_data)
    data.setdefault("version", SCHEMA_VERSION)
    for student_id, profile in data["students"].items():
        report = validate_profile(student_id, profile)
        data.reports[student_id] = report
        if not report.quarantined:  # quarantined profiles stay verbatim
            normalise_profile(student_id, profile)
    return data


def register_student(data: ProgressData, student_id: str, student_name: str = "",
                     class_level: str = "") -> tuple[dict[str, Any], bool]:
    """get_or_create semantics on loaded data, inside the caller's
    transaction (shared by the JSON and PostgreSQL backends): the ID is the
    unique key; a returning student keeps all progress and may update
    name/class. A quarantined profile is never overwritten or re-registered;
    raising aborts the transaction, so nothing is written."""
    data.require_valid(student_id)
    students = data["students"]
    if student_id in students:
        profile = students[student_id]
        if student_name:
            profile["student_name"] = student_name
        if class_level:
            profile["class_level"] = class_level
        profile["updated_at"] = utc_now()
        return dict(profile), False

    now = utc_now()
    profile = {
        "student_id": student_id,
        "student_name": student_name or student_id,
        "class_level": class_level or "Not specified",
        "stage_index": 0,
        "stage_progress": 0.0,
        "attempts_in_stage": 0,
        "total_attempts": 0,
        "completed_stages": 0,
        "attempt_history": [],
        "created_at": now,
        "updated_at": now,
    }
    students[student_id] = profile
    return dict(profile), True


@contextlib.contextmanager
def _os_file_lock(lock_path: Path, timeout: float = config.LOCK_TIMEOUT_SECONDS) -> Iterator[None]:
    """Exclusive cross-process lock on a side-car .lock file."""
    deadline = time.monotonic() + timeout
    while True:  # the lock file itself can be briefly held by sync/AV tools
        try:
            lock_path.parent.mkdir(parents=True, exist_ok=True)
            handle = open(lock_path, "a+b")
            break
        except OSError as exc:
            if time.monotonic() > deadline:
                raise StorageUnavailableError(f"Cannot open lock file {lock_path}: {exc}") from exc
            time.sleep(0.05)
    try:
        while True:
            try:
                if os.name == "nt":
                    import msvcrt
                    handle.seek(0)
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() > deadline:
                    raise StorageUnavailableError("Progress file is busy; try again.")
                time.sleep(0.05)
        try:
            yield
        finally:
            if os.name == "nt":
                import msvcrt
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    finally:
        handle.close()


def atomic_write_text(path: Path, payload: str, retry_seconds: float | None = None) -> None:
    """Durable atomic replace: write a temp file, flush and fsync it, then
    os.replace it over `path`. Retried while another program holds the file.
    On failure `path` is untouched, the temp file is removed and
    StorageUnavailableError is raised. fsync makes the new content survive a
    power cut once this returns (needed for exactly-once saves, audit H3)."""
    if retry_seconds is None:  # read at call time, so config changes apply
        retry_seconds = config.WRITE_RETRY_SECONDS
    temp_path = path.with_suffix(".tmp")  # e.g. x.json -> x.tmp, x.attempts.json -> x.attempts.tmp
    deadline = time.monotonic() + retry_seconds
    delay = 0.05
    while True:
        try:
            with open(temp_path, "w", encoding="utf-8") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp_path, path)
            return
        except OSError as exc:
            if time.monotonic() > deadline:
                with contextlib.suppress(OSError):
                    temp_path.unlink()
                raise StorageUnavailableError(f"Could not save {path}: {exc}") from exc
            time.sleep(delay)
            delay = min(delay * 2, 0.5)


class ProgressStore:
    def __init__(self, path: Path | None = None, backup_dir: Path | None = None) -> None:
        self.path = Path(path) if path else config.progress_file()
        # Backups live beside the progress file they protect.
        self.backup_dir = Path(backup_dir) if backup_dir else self.path.parent / "backups"
        self._lock = threading.RLock()

    # -- low level ------------------------------------------------------------
    def _read_bytes(self) -> bytes | None:
        """Raw file bytes, retrying transient OS errors. None = file absent."""
        deadline = time.monotonic() + config.READ_RETRY_SECONDS
        delay = 0.02
        missing_once = False
        while True:
            try:
                return self.path.read_bytes()
            except FileNotFoundError:
                # Treat as "no database yet" only if it is still absent a moment
                # later, so a transient glitch can never look like an empty DB.
                if missing_once:
                    return None
                missing_once = True
                time.sleep(0.2)
            except OSError as exc:  # PermissionError = Windows sharing violation
                if time.monotonic() > deadline:
                    raise StorageUnavailableError(
                        f"Progress file {self.path} is in use by another program: {exc}") from exc
                time.sleep(delay)
                delay = min(delay * 2, 0.25)

    @staticmethod
    def _parse(raw: bytes) -> tuple[dict[str, Any], list[str]] | None:
        try:
            data, duplicates = parse_database(raw)
        except (UnicodeDecodeError, ValueError, RecursionError):
            return None
        if not isinstance(data, dict) or not isinstance(data.get("students"), dict):
            return None
        return data, duplicates

    def _read(self) -> ProgressData:
        raw = self._read_bytes()
        if raw is None:
            return ProgressData(version=SCHEMA_VERSION, students={})
        parsed = self._parse(raw)
        if parsed is None:
            # Re-read before declaring corruption: an external tool may have
            # been mid-way through rewriting the file.
            time.sleep(0.2)
            second = self._read_bytes()
            parsed = None if second is None else self._parse(second)
            if parsed is None:
                raise StorageCorruptError(
                    f"Progress file {self.path} is not valid Dinsii data (checked twice). "
                    "Restore it from the backups folder.")
        raw_data, duplicates = parsed
        return build_progress_data(raw_data, duplicates, str(self.path))

    def _write(self, data: dict[str, Any]) -> None:
        """Durable atomic write (see atomic_write_text). On failure the
        original file is left untouched and StorageUnavailableError is raised."""
        atomic_write_text(self.path, json.dumps(data, indent=2))

    # -- public API -----------------------------------------------------------
    def _os_lock(self):
        return _os_file_lock(self.path.with_name(self.path.name + ".lock"))

    def load(self) -> ProgressData:
        """Read-only snapshot. Taken under the cross-process lock so it never
        races another Dinsii process's os.replace (Windows sharing violation)."""
        with self._lock, self._os_lock():
            return self._read()

    @contextlib.contextmanager
    def transaction(self) -> Iterator[ProgressData]:
        """Lock, load fresh from disk, let the caller mutate, then save."""
        with self._lock, self._os_lock():
            data = self._read()
            yield data
            self._write(data)

    def get_student(self, student_id: str) -> dict[str, Any] | None:
        """The profile, None if absent. Raises ProfileInvalidError if quarantined."""
        data = self.load()
        data.require_valid(student_id)
        return data["students"].get(student_id)

    def get_or_create_student(
        self, student_id: str, student_name: str = "", class_level: str = ""
    ) -> tuple[dict[str, Any], bool]:
        """Same semantics as the original engine: the ID is the unique key;
        a returning student keeps all progress and may update name/class."""
        with self.transaction() as data:
            return register_student(data, student_id, student_name, class_level)

    def backup(self, tag: str = "auto") -> Path | None:
        """Copy the progress file into backups/, keeping the newest N auto copies."""
        with self._lock:
            if not self.path.exists():
                return None
            self.backup_dir.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
            target = self.backup_dir / f"{self.path.stem}.{tag}-{stamp}.json"
            shutil.copy2(self.path, target)
            autos = sorted(self.backup_dir.glob(f"{self.path.stem}.{tag}-*.json"))
            for old in autos[:-config.MAX_AUTO_BACKUPS]:
                old.unlink(missing_ok=True)
            return target
