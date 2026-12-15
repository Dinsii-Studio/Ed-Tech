"""CMS request and response schemas (hand-written; Manual §9.2: never ORM rows)."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

ContentStatus = Literal["draft", "in_review", "approved", "published", "archived"]
TransitionAction = Literal["submit", "approve", "reject", "publish", "archive", "restore"]


class PlacementResponse(BaseModel):
    """Where a concept appears: board, grade, subject and chapter position."""

    chapter_id: UUID
    chapter_order: int
    position: int
    chapter_status: str
    board: str
    grade: int
    subject_code: str
    subject_name: str


class CmsConceptResponse(BaseModel):
    """One concept in a CMS list. English title from migration 005 (null until written)."""

    id: UUID
    code: str
    title_en: str | None = None
    difficulty: int
    est_minutes: int
    status: ContentStatus
    organization_id: UUID | None = None
    updated_at: datetime
    placements: list[PlacementResponse]
    prerequisite_ids: list[UUID]


class VideoResponse(BaseModel):
    provider: Literal["youtube", "vimeo"]
    external_id: str
    duration_s: int | None = None


class KeyPointResponse(BaseModel):
    order_no: int
    text: str


class OptionResponse(BaseModel):
    """`is_correct` is the answer key: content staff only (never a learner endpoint)."""

    id: UUID
    order_no: int
    text: str
    is_correct: bool


class QuestionResponse(BaseModel):
    id: UUID
    order_no: int
    prompt: str
    explanation: str | None = None
    options: list[OptionResponse]


class CmsConceptDetailResponse(CmsConceptResponse):
    """One concept with its lesson content, for the CMS preview (task BE-03).

    Archived videos and questions are left out. `video` is null and the lists
    are empty when nothing has been written yet.
    """

    summary_en: str | None = None
    video: VideoResponse | None = None
    key_points: list[KeyPointResponse]
    questions: list[QuestionResponse]


class CmsConceptPageResponse(BaseModel):
    items: list[CmsConceptResponse]
    next_cursor: str | None = Field(
        default=None, description="Pass as `after` to fetch the next page; null on the last page."
    )


class StaffMemberResponse(BaseModel):
    """A profile with at least one staff role. Never includes email or mobile."""

    id: UUID
    full_name: str
    roles: list[str]
    created_at: datetime


class StaffListResponse(BaseModel):
    items: list[StaffMemberResponse]


class StudentSummaryResponse(BaseModel):
    """Minimal student fields for the super-admin list (no username, birth date or contacts)."""

    id: UUID
    display_name: str
    board: str | None = None
    grade: int | None = None
    status: Literal["pending_consent", "active", "suspended", "deleted"]
    created_at: datetime


class StudentPageResponse(BaseModel):
    items: list[StudentSummaryResponse]
    next_cursor: UUID | None = Field(
        default=None, description="Pass as `after` to fetch the next page; null on the last page."
    )


class TransitionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: TransitionAction
    note: str | None = Field(default=None, max_length=300)

    @model_validator(mode="after")
    def reject_needs_a_note(self) -> "TransitionRequest":
        if self.note is not None:
            self.note = self.note.strip() or None
        if self.action == "reject" and (self.note is None or len(self.note) < 5):
            raise ValueError("A reject note of at least 5 characters is required.")
        return self


class TransitionResponse(BaseModel):
    concept_id: UUID
    action: TransitionAction
    from_status: ContentStatus
    to_status: ContentStatus
    updated_at: datetime
