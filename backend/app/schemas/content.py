"""Consent document and curriculum response schemas (hand-written)."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class ConsentDocumentResponse(BaseModel):
    id: UUID
    kind: str
    version: int
    language: str
    body_ref: str
    effective_from: datetime


class ConsentDocumentsResponse(BaseModel):
    documents: list[ConsentDocumentResponse]


class SubjectResponse(BaseModel):
    id: UUID
    code: str
    name_en: str
    icon: str | None = None


class SubjectsResponse(BaseModel):
    subjects: list[SubjectResponse]


class BoardResponse(BaseModel):
    id: UUID
    code: str
    name_en: str


class GradeResponse(BaseModel):
    id: UUID
    number: int
    label: str


class CurriculumReferenceResponse(BaseModel):
    boards: list[BoardResponse]
    grades: list[GradeResponse]


class ConceptSummaryResponse(BaseModel):
    id: UUID
    code: str
    difficulty: int
    est_minutes: int
    order_no: int


class ChapterResponse(BaseModel):
    """Titles are not available until chapter_translations exists (see API docs)."""

    id: UUID
    order_no: int
    board: str
    grade: int
    concepts: list[ConceptSummaryResponse]


class ChaptersResponse(BaseModel):
    subject_id: UUID
    chapters: list[ChapterResponse]


class ReadinessResponse(BaseModel):
    """No hosts, users, versions or error details, ever."""

    status: str
    # Whether this API-to-database connection uses TLS (and, when TLS is
    # required, a verified certificate). Omitted when the database did not answer.
    tls: bool | None = None
