"""Validation of persisted student data (audit H5, approved 2026-12-15).

Nothing in this module changes data. It only classifies it:

* Whole-file problems (duplicate keys, unsupported schema version) stop the
  application: continuing would silently discard a duplicate record or
  overwrite a database written by a newer Dinsii.
* Blocking profile problems QUARANTINE that one profile: it is kept exactly
  as stored, it cannot be played, overwritten or re-registered, and every
  other student keeps working.
* Warnings are reported but the student can keep playing.

`python -m dinsii.check` prints a read-only report using these rules.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from typing import Any

from .stages import TOTAL_STAGES

SUPPORTED_SCHEMA_VERSION = 1

COUNTER_FIELDS = ("attempts_in_stage", "total_attempts", "completed_stages")
TEXT_FIELDS = ("student_id", "student_name", "class_level")
# History keys the app reads (dashboard "recent rounds").
HISTORY_DISPLAY_KEYS = {
    "stage_number": int, "stage_label": str, "score": int, "total_questions": int,
    "accuracy_percent": (int, float), "mastery_gained": (int, float), "completed_at": str,
}

RECOVERY_HELP = (
    "Nothing has been changed. To recover: stop Dinsii, run "
    "'python -m dinsii.check' to see the problem, then fix the file by hand or "
    "restore a copy from the 'backups' folder next to it. Start Dinsii again afterwards."
)


class DatabaseIntegrityError(Exception):
    """The file is readable JSON but cannot be used safely as a whole."""


class ProfileQuarantined(Exception):
    """A single profile is invalid and must not be used or modified."""

    def __init__(self, student_id: str, errors: list[str]):
        self.student_id = student_id
        self.errors = errors
        super().__init__(f"Profile {student_id!r} is quarantined: " + "; ".join(errors))


@dataclass
class ProfileReport:
    student_id: str
    errors: list[str] = field(default_factory=list)    # blocking -> quarantine
    warnings: list[str] = field(default_factory=list)  # reported only

    @property
    def quarantined(self) -> bool:
        return bool(self.errors)


# ---------------------------------------------------------------- parsing

def parse_database(raw: bytes) -> tuple[Any, list[str]]:
    """Parse JSON and report every duplicated object key (the standard parser
    silently keeps only the last one). Raises ValueError for invalid JSON."""
    duplicates: list[str] = []

    def pairs_hook(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        seen: dict[str, Any] = {}
        for key, value in pairs:
            if key in seen:
                duplicates.append(key)
            seen[key] = value
        return seen

    data = json.loads(raw.decode("utf-8"), object_pairs_hook=pairs_hook)
    return data, duplicates


def check_database(data: dict[str, Any], duplicates: list[str]) -> None:
    """Whole-file rules. Raises DatabaseIntegrityError with recovery help."""
    if duplicates:
        shown = ", ".join(repr(k) for k in sorted(set(duplicates)))
        raise DatabaseIntegrityError(
            f"The progress file contains duplicated entries ({shown}). Dinsii will not start, "
            f"because continuing would silently drop one of the copies. {RECOVERY_HELP}")
    version = data.get("version", SUPPORTED_SCHEMA_VERSION)
    if type(version) is not int or version > SUPPORTED_SCHEMA_VERSION or version < 1:
        raise DatabaseIntegrityError(
            f"The progress file has schema version {version!r}, but this Dinsii supports "
            f"version {SUPPORTED_SCHEMA_VERSION}. Dinsii will not start, so a newer database is "
            f"never overwritten. Use the matching Dinsii version, or restore a backup. {RECOVERY_HELP}")


# --------------------------------------------------------------- profiles

def _is_int(value: Any) -> bool:
    return type(value) is int  # rejects bool, which Python treats as an int


def _is_number(value: Any) -> bool:
    return type(value) in (int, float)


def _contains_non_finite(value: Any) -> bool:
    if type(value) is float:
        return not math.isfinite(value)
    if isinstance(value, dict):
        return any(_contains_non_finite(v) for v in value.values())
    if isinstance(value, list):
        return any(_contains_non_finite(v) for v in value)
    return False


def valid_history_entry(entry: Any) -> bool:
    """Entries the dashboard can display. `attempt_id` is optional."""
    if not isinstance(entry, dict):
        return False
    for key, kind in HISTORY_DISPLAY_KEYS.items():
        value = entry.get(key)
        if isinstance(value, bool) or not isinstance(value, kind):
            return False
    attempt_id = entry.get("attempt_id")
    return attempt_id is None or isinstance(attempt_id, str)


def validate_profile(student_id: str, profile: Any) -> ProfileReport:
    """Classify one stored profile. Missing keys are allowed (older files);
    they get defaults when the profile is loaded, as before."""
    report = ProfileReport(student_id)
    err, warn = report.errors.append, report.warnings.append

    if not isinstance(profile, dict):
        err(f"the profile is {type(profile).__name__}, not an object")
        return report
    if _contains_non_finite(profile):
        err("contains NaN or Infinity, which is not a valid number")

    for name in TEXT_FIELDS:
        if name in profile and not isinstance(profile[name], str):
            err(f"{name} must be text, found {profile[name]!r}")
    if isinstance(profile.get("student_id"), str) and profile["student_id"] != student_id:
        err(f"student_id {profile['student_id']!r} does not match its key {student_id!r}")

    stage_index = profile.get("stage_index", 0)
    if not _is_int(stage_index):
        err(f"stage_index must be a whole number, found {stage_index!r}")
    elif not 0 <= stage_index <= TOTAL_STAGES:
        err(f"stage_index {stage_index} is outside 0-{TOTAL_STAGES}")

    progress = profile.get("stage_progress", 0.0)
    if not _is_number(progress):
        err(f"stage_progress must be a number, found {progress!r}")
    elif math.isfinite(progress) and not 0 <= progress <= 100:
        err(f"stage_progress {progress} is outside 0-100")

    counters_ok = True
    for name in COUNTER_FIELDS:
        value = profile.get(name, 0)
        if not _is_int(value):
            err(f"{name} must be a whole number, found {value!r}")
            counters_ok = False
        elif value < 0:
            err(f"{name} is negative ({value})")
            counters_ok = False
    if counters_ok and profile.get("completed_stages", 0) > TOTAL_STAGES:
        err(f"completed_stages {profile['completed_stages']} is more than {TOTAL_STAGES}")

    history = profile.get("attempt_history", [])
    if not isinstance(history, list):
        err(f"attempt_history must be a list, found {type(history).__name__}")
        history = []

    for name in ("created_at", "updated_at"):
        if name in profile and not isinstance(profile[name], str):
            warn(f"{name} is not text ({profile[name]!r})")

    if report.errors:
        return report

    # ---- warnings: inconsistent but playable ----
    if profile.get("completed_stages", 0) != stage_index:
        warn(f"completed_stages ({profile.get('completed_stages', 0)}) differs from stage_index ({stage_index})")
    if profile.get("attempts_in_stage", 0) > profile.get("total_attempts", 0):
        warn("attempts_in_stage is larger than total_attempts")
    if stage_index < TOTAL_STAGES and progress >= 100:
        warn("stage_progress is already 100; the next round will complete the stage")
    bad = sum(not valid_history_entry(h) for h in history)
    if bad:
        warn(f"{bad} attempt_history entr{'y is' if bad == 1 else 'ies are'} malformed and will not be shown")
    return report
