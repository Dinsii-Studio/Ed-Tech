"""Declarative base for the SQLAlchemy models.

The models mirror the schema that Alembic creates (migrations/versions). They
are never used to create tables: ``Base.metadata.create_all()`` is not called
anywhere, and tests/integration/test_model_drift.py fails if a model and the
migrated schema disagree.
"""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


def uuid_pk() -> Mapped[UUID]:
    return mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )


def created_at_column() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))


def updated_at_column() -> Mapped[datetime]:
    """Maintained by the app.set_updated_at() trigger, not by Python."""
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
