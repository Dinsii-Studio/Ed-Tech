"""Identity models through 008_consent_revocation. Mirror only; see app/db/base.py."""

from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import BigInteger, Boolean, Date, DateTime, ForeignKey, Integer, Text
from sqlalchemy.dialects.postgresql import BYTEA, INET, JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, created_at_column, updated_at_column, uuid_pk


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[UUID] = uuid_pk()
    name: Mapped[str] = mapped_column(Text, nullable=False)
    slug: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    type: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class Profile(Base):
    __tablename__ = "profiles"

    # Equals the Supabase Auth user id. FK to identity_anchor.auth_users, which
    # references auth.users (administrator-owned; not modelled here).
    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    mobile: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    whatsapp_opt_in: Mapped[bool] = mapped_column(Boolean, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class UserRole(Base):
    __tablename__ = "user_roles"

    id: Mapped[UUID] = uuid_pk()
    user_id: Mapped[UUID] = mapped_column(ForeignKey("profiles.id"), nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id"), nullable=False)
    created_at: Mapped[datetime] = created_at_column()


class _ContentManagedLookup:
    """Columns the Blueprint §10.5 legend adds to CMS-managed tables."""

    status: Mapped[str] = mapped_column(Text, nullable=False)
    created_by: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True))
    updated_by: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class Board(_ContentManagedLookup, Base):
    __tablename__ = "boards"

    id: Mapped[UUID] = uuid_pk()
    code: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    name_en: Mapped[str] = mapped_column(Text, nullable=False)


class Grade(_ContentManagedLookup, Base):
    __tablename__ = "grades"

    id: Mapped[UUID] = uuid_pk()
    number: Mapped[int] = mapped_column(Integer, nullable=False, unique=True)
    label: Mapped[str] = mapped_column(Text, nullable=False)


class Language(_ContentManagedLookup, Base):
    __tablename__ = "languages"

    id: Mapped[UUID] = uuid_pk()
    code: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    script: Mapped[str | None] = mapped_column(Text)
    available: Mapped[bool] = mapped_column(Boolean, nullable=False)


class Student(Base):
    __tablename__ = "students"

    id: Mapped[UUID] = uuid_pk()
    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id"), nullable=False)
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("profiles.id"), unique=True)
    username: Mapped[str] = mapped_column(Text, nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    grade_id: Mapped[UUID] = mapped_column(ForeignKey("grades.id"), nullable=False)
    board_id: Mapped[UUID] = mapped_column(ForeignKey("boards.id"), nullable=False)
    language_id: Mapped[UUID] = mapped_column(ForeignKey("languages.id"), nullable=False)
    avatar_config: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    date_of_birth: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    xp_total: Mapped[int] = mapped_column(BigInteger, nullable=False)
    diamonds: Mapped[int] = mapped_column(BigInteger, nullable=False)
    level: Mapped[int] = mapped_column(Integer, nullable=False)
    streak_days: Mapped[int] = mapped_column(Integer, nullable=False)
    last_active_date: Mapped[date | None] = mapped_column(Date)
    referral_source: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class ParentStudentLink(Base):
    __tablename__ = "parent_student_links"

    id: Mapped[UUID] = uuid_pk()
    parent_user_id: Mapped[UUID] = mapped_column(ForeignKey("profiles.id"), nullable=False)
    student_id: Mapped[UUID] = mapped_column(ForeignKey("students.id"), nullable=False)
    relation: Mapped[str] = mapped_column(Text, nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_at_column()
    updated_at: Mapped[datetime] = updated_at_column()


class Invitation(Base):
    __tablename__ = "invitations"

    id: Mapped[UUID] = uuid_pk()
    type: Mapped[str] = mapped_column(Text, nullable=False)
    student_id: Mapped[UUID | None] = mapped_column(ForeignKey("students.id"))
    inviter_id: Mapped[UUID] = mapped_column(ForeignKey("profiles.id"), nullable=False)
    target_hash: Mapped[bytes | None] = mapped_column(BYTEA)
    code_hash: Mapped[bytes] = mapped_column(BYTEA, nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = created_at_column()


class ConsentDocument(_ContentManagedLookup, Base):
    __tablename__ = "consent_documents"

    id: Mapped[UUID] = uuid_pk()
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    language: Mapped[str] = mapped_column(Text, nullable=False)
    body_ref: Mapped[str] = mapped_column(Text, nullable=False)
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Consent(Base):
    __tablename__ = "consents"

    id: Mapped[UUID] = uuid_pk()
    student_id: Mapped[UUID] = mapped_column(ForeignKey("students.id"), nullable=False)
    consent_document_id: Mapped[UUID] = mapped_column(
        ForeignKey("consent_documents.id"), nullable=False
    )
    given_by: Mapped[UUID] = mapped_column(ForeignKey("profiles.id"), nullable=False)
    verification_method: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_ref: Mapped[str | None] = mapped_column(Text)
    given_at: Mapped[datetime] = created_at_column()
    ip: Mapped[str | None] = mapped_column(INET)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    event_no: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    grant_event_no: Mapped[int | None] = mapped_column(BigInteger)
