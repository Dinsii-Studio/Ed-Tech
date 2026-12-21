"""Profile <-> database rows, losslessly (Phase 3a, condition 2).

Rules:

* Every attempt-history entry is stored as its JSON text (`raw_json`, a TEXT
  column - not PostgreSQL json/jsonb, which would reorder or normalise
  keys). Structurally invalid entries are kept exactly like valid ones.
  Typed columns beside it are informational copies, filled only for valid
  entries; the raw text is the record.
* A quarantined profile is stored whole as JSON text (it may be null, a
  list, contain NaN, ...), never interpreted.
* A valid profile's known fields go to typed columns when they have their
  usual type and can be stored as PostgreSQL text (no NUL character, no lone
  surrogate). Anything else - unknown keys, a non-text timestamp, such text -
  goes to `extra` (JSON text). `key_order` records the key order, and
  `stage_progress_is_int` whether 50 was stored as 50 or 50.0, so the profile
  comes back key-for-key, type-for-type, bit-for-bit.

JSON text is written with Python's json module (ASCII-escaped, NaN allowed),
so it is always storable and json.loads returns an equal value.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from typing import Any

from ..validation import valid_history_entry

INT64_MIN, INT64_MAX = -(2 ** 63), 2 ** 63 - 1
TEXT_COLUMNS = ("student_name", "class_level", "created_at", "updated_at")
NUMBER_COLUMNS = ("stage_index", "stage_progress", "attempts_in_stage", "total_attempts", "completed_stages")


class CodecError(ValueError):
    """The value cannot be represented in the database; nothing is stored."""


def dump_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=True, allow_nan=True)


def load_json(text: str) -> Any:
    return json.loads(text)


def text_storable(value: Any) -> bool:
    """A Python str that PostgreSQL text (UTF-8) can hold unchanged."""
    return isinstance(value, str) and "\x00" not in value and not any(
        0xD800 <= ord(ch) <= 0xDFFF for ch in value)


def _int64(value: Any) -> bool:
    return type(value) is int and INT64_MIN <= value <= INT64_MAX


@dataclass
class HistoryRow:
    raw_json: str
    valid: bool
    attempt_id: str | None = None
    stage_number: int | None = None
    score: int | None = None
    total_questions: int | None = None
    accuracy_percent: float | None = None
    mastery_gained: float | None = None
    completed_at: str | None = None


@dataclass
class ActiveRows:
    student_name: str | None
    class_level: str | None
    created_at: str | None
    updated_at: str | None
    key_order: str
    extra: str
    stage_index: int
    stage_progress: float
    stage_progress_is_int: bool
    attempts_in_stage: int
    total_attempts: int
    completed_stages: int
    history: list[HistoryRow] = field(default_factory=list)

    def child_columns(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in ("student_name", "class_level", "created_at", "updated_at",
                                              "key_order", "extra")}

    def progress_columns(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in ("stage_index", "stage_progress", "stage_progress_is_int",
                                              "attempts_in_stage", "total_attempts", "completed_stages")}


def history_attempt_id(entry: Any) -> str | None:
    """The attempt_id the duplicate guard looks for (mastery.find_applied_entry)."""
    if isinstance(entry, dict) and isinstance(entry.get("attempt_id"), str):
        return entry["attempt_id"]
    return None


def encode_history_entry(entry: Any) -> HistoryRow:
    row = HistoryRow(raw_json=dump_json(entry), valid=valid_history_entry(entry))
    attempt_id = history_attempt_id(entry)
    if attempt_id is not None and not text_storable(attempt_id):
        raise CodecError("an attempt_id contains characters the database cannot store")
    row.attempt_id = attempt_id
    if row.valid:
        for name in ("stage_number", "score", "total_questions"):
            if _int64(entry[name]):
                setattr(row, name, entry[name])
        for name in ("accuracy_percent", "mastery_gained"):
            value = entry[name]
            if math.isfinite(value) and (type(value) is float or _int64(value)):
                setattr(row, name, float(value))
        if text_storable(entry["completed_at"]):
            row.completed_at = entry["completed_at"]
    return row


def encode_active(student_id: str, profile: dict[str, Any]) -> ActiveRows:
    """A valid, normalised profile (validation.validate_profile has no errors)."""
    if not text_storable(student_id):
        raise CodecError(f"student ID {student_id!r} contains characters the database cannot store")
    if profile.get("student_id") != student_id:
        raise CodecError("student_id does not match its key")
    progress = profile["stage_progress"]
    if type(progress) not in (int, float) or not math.isfinite(progress) or float(progress) != progress:
        raise CodecError("stage_progress cannot be stored exactly")
    for name in ("stage_index", "attempts_in_stage", "total_attempts", "completed_stages"):
        if not _int64(profile[name]):
            raise CodecError(f"{name} {profile[name]!r} is too large for the database")
    history = profile["attempt_history"]
    if not isinstance(history, list):
        raise CodecError("attempt_history is not a list")

    columns: dict[str, Any] = {name: None for name in TEXT_COLUMNS}
    extra: dict[str, Any] = {}
    for key, value in profile.items():
        if key in ("student_id", "attempt_history") or key in NUMBER_COLUMNS:
            continue
        if key in TEXT_COLUMNS and text_storable(value):
            columns[key] = value
        else:
            extra[key] = value
    return ActiveRows(
        **columns,
        key_order=dump_json(list(profile.keys())),
        extra=dump_json(extra),
        stage_index=profile["stage_index"],
        stage_progress=float(progress),
        stage_progress_is_int=type(progress) is int,
        attempts_in_stage=profile["attempts_in_stage"],
        total_attempts=profile["total_attempts"],
        completed_stages=profile["completed_stages"],
        history=[encode_history_entry(h) for h in history],
    )


def decode_active(student_id: str, row: dict[str, Any], history_raw: list[str]) -> dict[str, Any]:
    """Rebuild the profile exactly as it was encoded."""
    values: dict[str, Any] = {"student_id": student_id}
    for name in TEXT_COLUMNS:
        if row[name] is not None:
            values[name] = row[name]
    progress = row["stage_progress"]
    values["stage_progress"] = int(progress) if row["stage_progress_is_int"] else float(progress)
    for name in ("stage_index", "attempts_in_stage", "total_attempts", "completed_stages"):
        values[name] = int(row[name])
    values["attempt_history"] = [load_json(raw) for raw in history_raw]
    extra = load_json(row["extra"])
    overlap = set(extra) & set(values)
    if overlap:
        raise CodecError(f"stored profile {student_id!r} has fields in two places: {sorted(overlap)}")
    values.update(extra)
    order = load_json(row["key_order"])
    if sorted(order) != sorted(values):
        raise CodecError(f"stored profile {student_id!r} does not match its key list")
    return {key: values[key] for key in order}
