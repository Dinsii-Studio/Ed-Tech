"""Models for migrations 004_curriculum and 005_lesson_content. Mirror only; see app/db/base.py."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import Boolean, ForeignKey, Integer, SmallInteger, Text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_column, updated_at_column, uuid_pk


class _ContentManaged:
    status: Mapped[str] = mapped_column(Text, nullable=False)
    created_by: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True))
    updated_by: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class Subject(_ContentManaged, Base):
    __tablename__ = "subjects"

    id: Mapped[UUID] = uuid_pk()
    code: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    name_en: Mapped[str] = mapped_column(Text, nullable=False)
    icon: Mapped[str | None] = mapped_column(Text)


class Chapter(_ContentManaged, Base):
    __tablename__ = "chapters"

    id: Mapped[UUID] = uuid_pk()
    organization_id: Mapped[UUID | None] = mapped_column(ForeignKey("organizations.id"))
    board_id: Mapped[UUID] = mapped_column(ForeignKey("boards.id"), nullable=False)
    grade_id: Mapped[UUID] = mapped_column(ForeignKey("grades.id"), nullable=False)
    subject_id: Mapped[UUID] = mapped_column(ForeignKey("subjects.id"), nullable=False)
    order_no: Mapped[int] = mapped_column(Integer, nullable=False)
    title_en: Mapped[str | None] = mapped_column(Text)


class Concept(_ContentManaged, Base):
    __tablename__ = "concepts"

    id: Mapped[UUID] = uuid_pk()
    organization_id: Mapped[UUID | None] = mapped_column(ForeignKey("organizations.id"))
    code: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    difficulty: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    est_minutes: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    current_revision_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True))
    title_en: Mapped[str | None] = mapped_column(Text)
    summary_en: Mapped[str | None] = mapped_column(Text)


class ChapterConcept(Base):
    __tablename__ = "chapter_concepts"

    chapter_id: Mapped[UUID] = mapped_column(
        ForeignKey("chapters.id", ondelete="CASCADE"), primary_key=True
    )
    concept_id: Mapped[UUID] = mapped_column(ForeignKey("concepts.id"), primary_key=True)
    order_no: Mapped[int] = mapped_column(Integer, nullable=False)


class ConceptPrerequisite(_ContentManaged, Base):
    __tablename__ = "concept_prerequisites"

    id: Mapped[UUID] = uuid_pk()
    concept_id: Mapped[UUID] = mapped_column(ForeignKey("concepts.id"), nullable=False)
    requires_concept_id: Mapped[UUID] = mapped_column(ForeignKey("concepts.id"), nullable=False)


class ConceptVideo(_ContentManaged, Base):
    __tablename__ = "concept_videos"

    id: Mapped[UUID] = uuid_pk()
    concept_id: Mapped[UUID] = mapped_column(ForeignKey("concepts.id"), nullable=False, unique=True)
    provider: Mapped[str] = mapped_column(Text, nullable=False)
    external_id: Mapped[str] = mapped_column(Text, nullable=False)
    duration_s: Mapped[int | None] = mapped_column(Integer)


class ConceptKeyPoint(Base):
    __tablename__ = "concept_key_points"

    id: Mapped[UUID] = uuid_pk()
    concept_id: Mapped[UUID] = mapped_column(ForeignKey("concepts.id"), nullable=False)
    order_no: Mapped[int] = mapped_column(Integer, nullable=False)
    text_en: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class Question(_ContentManaged, Base):
    __tablename__ = "questions"

    id: Mapped[UUID] = uuid_pk()
    concept_id: Mapped[UUID] = mapped_column(ForeignKey("concepts.id"), nullable=False)
    order_no: Mapped[int] = mapped_column(Integer, nullable=False)
    prompt_en: Mapped[str] = mapped_column(Text, nullable=False)
    explanation_en: Mapped[str | None] = mapped_column(Text)


class QuestionOption(Base):
    """is_correct is not readable by dinsii_api (migration 005, column grants)."""

    __tablename__ = "question_options"

    id: Mapped[UUID] = uuid_pk()
    question_id: Mapped[UUID] = mapped_column(ForeignKey("questions.id"), nullable=False)
    order_no: Mapped[int] = mapped_column(Integer, nullable=False)
    text_en: Mapped[str] = mapped_column(Text, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()
