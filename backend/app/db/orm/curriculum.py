"""Models for migration 004_curriculum. Mirror only; see app/db/base.py."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import ForeignKey, Integer, SmallInteger, Text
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


class Concept(_ContentManaged, Base):
    __tablename__ = "concepts"

    id: Mapped[UUID] = uuid_pk()
    organization_id: Mapped[UUID | None] = mapped_column(ForeignKey("organizations.id"))
    code: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    difficulty: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    est_minutes: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    current_revision_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True))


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
