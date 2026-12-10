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
    """Titles are not available until concept_translations exists (INITIAL_AUDIT S3)."""

    id: UUID
    code: str
    difficulty: int
    est_minutes: int
    status: ContentStatus
    organization_id: UUID | None = None
    updated_at: datetime
    placements: list[PlacementResponse]
    prerequisite_ids: list[UUID]


class CmsConceptPageResponse(BaseModel):
    items: list[CmsConceptResponse]
    next_cursor: str | None = Field(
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
