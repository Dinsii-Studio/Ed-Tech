"""Mastery calculation — extracted from the original `play_attempt`.

Rules (unchanged):
* mastery gained = accuracy x 50
* stage progress is capped at 100
* at 100 the stage is completed, the next stage unlocks and progress resets.

The attempt-history entry keeps the original JSON shape. Since phase 2 (audit
H3) it may carry one extra, optional key, `attempt_id`: written in the same
transaction as the mastery, it lets a retried save recognise that the round
was already applied (exactly-once). Entries without it remain valid.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from .config import MASTERY_EPSILON, MASTERY_REQUIRED, PASS_POINTS_PER_PERFECT_ATTEMPT, SESSION_SIZE
from .stages import LEARNING_STAGES, TOTAL_STAGES


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class AttemptOutcome:
    stage_number: int
    stage_label: str
    score: int
    total_questions: int
    accuracy_percent: float
    mastery_before: float
    mastery_gained: float
    mastery_after: float
    average_response_seconds: float
    stage_completed: bool
    all_stages_completed: bool
    next_stage_number: int | None
    next_stage_label: str | None
    mastery_remaining: float


def mastery_gain(score: int, total: int = SESSION_SIZE) -> float:
    return (score / total) * PASS_POINTS_PER_PERFECT_ATTEMPT


def apply_attempt_result(
    profile: dict[str, Any], stage_index: int, score: int, response_times: list[float],
    attempt_id: str | None = None,
) -> AttemptOutcome:
    """Apply a finished attempt to `profile` in place and return the outcome.

    `stage_index` is the stage the attempt was played at. The caller must
    make sure it still equals `profile["stage_index"]`.
    """
    if not 0 <= score <= SESSION_SIZE:
        raise ValueError(f"score must be between 0 and {SESSION_SIZE}")
    if profile["stage_index"] != stage_index:
        raise ValueError("attempt stage does not match the student's current stage")
    if stage_index >= TOTAL_STAGES:
        raise ValueError("all stages are already completed")

    stage = LEARNING_STAGES[stage_index]
    accuracy = score / SESSION_SIZE
    gained = mastery_gain(score)
    previous_progress = float(profile["stage_progress"])
    new_progress = min(MASTERY_REQUIRED, previous_progress + gained)
    if new_progress >= MASTERY_REQUIRED - MASTERY_EPSILON:
        new_progress = MASTERY_REQUIRED
    average = round(sum(response_times) / SESSION_SIZE, 2)

    profile["attempts_in_stage"] += 1
    profile["total_attempts"] += 1
    profile["stage_progress"] = new_progress
    profile["updated_at"] = utc_now()

    entry = {
        "stage_number": stage_index + 1,
        "stage_label": stage["label"],
        "attempt_number": profile["attempts_in_stage"],
        "score": score,
        "total_questions": SESSION_SIZE,
        "accuracy_percent": round(accuracy * 100, 2),
        "mastery_before": round(previous_progress, 2),
        "mastery_gained": round(gained, 2),
        "mastery_after": round(new_progress, 2),
        "average_response_seconds": average,
        "completed_at": utc_now(),
    }
    if attempt_id is not None:
        entry["attempt_id"] = attempt_id
    profile["attempt_history"].append(entry)

    completed = new_progress >= MASTERY_REQUIRED
    next_number = next_label = None
    if completed:
        profile["completed_stages"] += 1
        profile["stage_index"] += 1
        profile["stage_progress"] = 0.0
        profile["attempts_in_stage"] = 0
        if profile["stage_index"] < TOTAL_STAGES:
            next_number = profile["stage_index"] + 1
            next_label = LEARNING_STAGES[profile["stage_index"]]["label"]

    return AttemptOutcome(
        stage_number=stage_index + 1,
        stage_label=stage["label"],
        score=score,
        total_questions=SESSION_SIZE,
        accuracy_percent=round(accuracy * 100, 2),
        mastery_before=round(previous_progress, 2),
        mastery_gained=round(gained, 2),
        mastery_after=round(new_progress, 2),
        average_response_seconds=average,
        stage_completed=completed,
        all_stages_completed=profile["stage_index"] >= TOTAL_STAGES,
        next_stage_number=next_number,
        next_stage_label=next_label,
        mastery_remaining=round(max(0.0, MASTERY_REQUIRED - new_progress), 2),
    )


def find_applied_entry(profile: dict[str, Any], attempt_id: str) -> dict[str, Any] | None:
    """The history entry written for `attempt_id`, if that round was applied.
    Tolerates malformed entries (they are skipped, never changed)."""
    history = profile.get("attempt_history")
    if not isinstance(history, list):
        return None
    for entry in reversed(history):
        if isinstance(entry, dict) and entry.get("attempt_id") == attempt_id:
            return entry
    return None


def outcome_from_entry(entry: dict[str, Any]) -> AttemptOutcome:
    """Rebuild the outcome of an already-applied round from its history entry
    (used when a save is retried after it had in fact committed)."""
    stage_index = entry["stage_number"] - 1
    after = float(entry["mastery_after"])
    completed = after >= MASTERY_REQUIRED - MASTERY_EPSILON
    has_next = completed and stage_index + 1 < TOTAL_STAGES
    return AttemptOutcome(
        stage_number=entry["stage_number"],
        stage_label=entry["stage_label"],
        score=entry["score"],
        total_questions=entry["total_questions"],
        accuracy_percent=entry["accuracy_percent"],
        mastery_before=entry["mastery_before"],
        mastery_gained=entry["mastery_gained"],
        mastery_after=entry["mastery_after"],
        average_response_seconds=entry["average_response_seconds"],
        stage_completed=completed,
        all_stages_completed=completed and stage_index + 1 >= TOTAL_STAGES,
        next_stage_number=stage_index + 2 if has_next else None,
        next_stage_label=LEARNING_STAGES[stage_index + 1]["label"] if has_next else None,
        mastery_remaining=round(max(0.0, MASTERY_REQUIRED - after), 2),
    )
