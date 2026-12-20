"""Closed response projections for API-01. Never inherit staff DTOs."""

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.schemas.errors import ErrorDetail


class LearnerErrorDetail(ErrorDetail):
    # The existing handler always emits this key, even when null.
    details: list[dict[str, Any]] | None


class LearnerError(BaseModel):
    error: LearnerErrorDetail


class _ReadModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ChapterRef(_ReadModel):
    id: UUID
    order_no: int


class LessonSummary(_ReadModel):
    id: UUID
    order_no: int
    title_en: str | None
    est_minutes: int


class ChapterLessons(_ReadModel):
    chapter: ChapterRef
    concepts: list[LessonSummary]


class LearnerVideo(_ReadModel):
    provider: Literal["youtube", "vimeo"]
    external_id: str
    duration_s: int | None


class LearnerPoint(_ReadModel):
    order_no: int
    text: str


class LearnerOption(_ReadModel):
    id: UUID
    order_no: int
    text: str


class LearnerQuestion(_ReadModel):
    id: UUID
    order_no: int
    prompt: str
    options: list[LearnerOption]


class LearnerLesson(LessonSummary):
    summary_en: str | None
    video: LearnerVideo | None
    key_points: list[LearnerPoint]
    questions: list[LearnerQuestion]
