"""SQLAlchemy models mirroring the Alembic-migrated schema (never create_all)."""

from app.db.orm.curriculum import Chapter, ChapterConcept, Concept, ConceptPrerequisite, Subject
from app.db.orm.identity import (
    Board,
    Consent,
    ConsentDocument,
    Grade,
    Invitation,
    Language,
    Organization,
    ParentStudentLink,
    Profile,
    Student,
    UserRole,
)
from app.db.orm.platform import (
    ActivityLog,
    AuditLog,
    ConfigEpoch,
    ConfigItem,
    ConfigVersion,
    IdempotencyKey,
    LoginAttempt,
)

__all__ = [
    "ActivityLog",
    "AuditLog",
    "Board",
    "Chapter",
    "ChapterConcept",
    "Concept",
    "ConceptPrerequisite",
    "ConfigEpoch",
    "ConfigItem",
    "ConfigVersion",
    "Consent",
    "ConsentDocument",
    "Grade",
    "IdempotencyKey",
    "Invitation",
    "Language",
    "LoginAttempt",
    "Organization",
    "ParentStudentLink",
    "Profile",
    "Student",
    "Subject",
    "UserRole",
]
