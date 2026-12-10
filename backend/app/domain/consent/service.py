"""Consent documents (read side only).

Implemented: GET current published documents (Manual §12.1
GET /consent-documents/current; Blueprint §13.2).

BLOCKED (docs/db/INITIAL_AUDIT.md S4): POST /students/{id}/consents. The
sources do not say which document kinds are "required" for activation
(Blueprint §13.1, Manual Day 8). The approved verification methods come from
config key consent.approved_methods (Manual Day 4), which cannot be seeded by
a migration (S5). Both are product and counsel decisions, not engineering ones.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import text

from app.db.session import Database
from app.domain.errors import ProfileRequiredError

# "Current" = the highest published version per (kind, language) whose
# effective_from has passed. RLS also restricts dinsii_api to published rows.
CURRENT_DOCUMENTS_SQL = text(
    """
    SELECT DISTINCT ON (kind, language)
           id, kind, version, language, body_ref, effective_from
    FROM consent_documents
    WHERE status = 'published'
      AND effective_from <= now()
      AND (CAST(:language AS text) IS NULL OR language = CAST(:language AS text))
    ORDER BY kind, language, version DESC
    """
)


@dataclass(frozen=True)
class ConsentDocumentSummary:
    id: UUID
    kind: str
    version: int
    language: str
    body_ref: str
    effective_from: datetime


class ConsentService:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def current_documents(
        self, user_id: UUID, language: str | None = None
    ) -> tuple[ConsentDocumentSummary, ...]:
        async with self._database.request(user_id) as ctx:
            if not ctx.profile_exists:
                raise ProfileRequiredError("Complete sign-up (POST /me/bootstrap) first.")
            rows = (
                await ctx.session.execute(CURRENT_DOCUMENTS_SQL, {"language": language})
            ).mappings()
            return tuple(ConsentDocumentSummary(**row) for row in rows)
