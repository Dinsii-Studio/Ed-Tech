"""Pydantic request/response models for the REST API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, field_validator

STUDENT_ID_PATTERN = r"^[A-Za-z0-9_-]{1,32}$"


class StudentCreate(BaseModel):
    student_id: str = Field(pattern=STUDENT_ID_PATTERN, description="Unique student ID")
    student_name: str = Field(default="", max_length=40)
    class_level: str = Field(default="", max_length=20)

    @field_validator("student_id", "student_name", "class_level", mode="before")
    @classmethod
    def strip(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class StageInfo(BaseModel):
    number: int
    pattern: str
    digits_a: int
    digits_b: int
    carry_required: bool
    tier: str
    label: str


class RecentAttempt(BaseModel):
    stage_number: int
    stage_label: str
    score: int
    total_questions: int
    accuracy_percent: float
    mastery_gained: float
    completed_at: str


class StudentOut(BaseModel):
    student_id: str
    student_name: str
    class_level: str
    stage_number: int  # 1-based; 61 means everything is completed
    current_stage: StageInfo | None
    stage_progress: float
    mastery_required: float
    attempts_in_stage: int
    total_attempts: int
    completed_stages: int
    total_stages: int
    all_completed: bool
    recent_attempts: list[RecentAttempt]


class StudentCreated(BaseModel):
    is_new: bool
    student: StudentOut


class JourneyStage(BaseModel):
    number: int
    label: str
    tier: str
    carry_required: bool
    status: str  # "completed" | "current" | "locked"


class JourneyWorld(BaseModel):
    pattern: str
    digits_a: int
    digits_b: int
    stages: list[JourneyStage]


class ProgressOut(BaseModel):
    student: StudentOut
    worlds: list[JourneyWorld]


class AttemptStarted(BaseModel):
    attempt_id: str
    resumed: bool
    stage: StageInfo
    total_questions: int
    current_question: int  # 1-based number of the next question
    score_so_far: int


class QuestionOut(BaseModel):
    attempt_id: str
    question_number: int
    total_questions: int
    format_name: str
    instruction: str
    display: dict[str, Any]
    stage: StageInfo


class AnswerIn(BaseModel):
    question_number: int = Field(ge=1, le=12)
    answer: str = Field(min_length=1, max_length=200)


class AnswerOut(BaseModel):
    question_number: int
    correct: bool
    message: str
    explanation: str
    score_so_far: int
    finished: bool
    next_question: int | None
    # None while playing; after the last answer: "saved", "pending_save"
    # (save failed, call /finalize) or "not_applied".
    save_status: str | None = None


class HintOut(BaseModel):
    hint: str


class ResultsOut(BaseModel):
    """Mastery/unlock fields are null unless the round was actually saved."""
    attempt_id: str
    saved: bool
    save_status: str
    note: str | None
    score: int
    total_questions: int
    accuracy_percent: float
    average_response_seconds: float
    mastery_before: float | None
    mastery_gained: float | None
    mastery_after: float | None
    mastery_remaining: float | None
    stage: StageInfo
    stage_completed: bool
    all_stages_completed: bool
    next_stage: StageInfo | None
    question_results: list[dict[str, Any]]
