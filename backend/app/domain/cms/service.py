"""CMS content reads and the review workflow for concepts.

Contract: docs/planning/backend-execution/03-api-contract-and-integration-plan.md
(`POST /cms/content/{type}/{id}/transitions`: author != approver; publisher
role to publish; 422 with failed checks).

Rules
-----
* Readers: content staff only (content_editor, content_publisher,
  super_admin). Staff see every status; RLS (migration 004) lets them.
* Workflow (content_status in migration 004)::

      draft --submit--> in_review --approve--> approved --publish--> published
        ^                  |  reject              | reject             |
        +------------------+----------------------+       archive      v
        +-------------------------- restore <------------------- archived

  ``submit`` is open to any content staff; every other action needs a
  publisher (content_publisher or super_admin). RLS independently refuses a
  non-publisher writing ``status = 'published'``.
* Four-eyes: ``submit`` records the submitter in ``concepts.updated_by``;
  ``approve`` is refused when the approver is that submitter. Rows created by
  an import script with ``updated_by`` NULL have no recorded submitter.
* Completeness (checked on ``submit`` and ``publish``): the concept is linked
  to at least one chapter. Titles and key points live in tables the Database
  Execution Plan defers (docs/db/INITIAL_AUDIT.md S3), so they are not checked.
* Every transition writes one ``audit_log`` row (as dinsii_system, the only
  role with INSERT there) in the same transaction as the status change.
* The concept row is locked (``FOR UPDATE``) so two reviewers cannot both
  move it from the same state.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import text

from app.db.roles import system_role
from app.db.session import Database, RequestContext
from app.domain.errors import (
    ApproverIsAuthorError,
    CompletenessError,
    ForbiddenError,
    InvalidTransitionError,
    NotFoundError,
    ProfileRequiredError,
)
from app.domain.policies import can_manage_content, can_publish_content

ContentStatus = Literal["draft", "in_review", "approved", "published", "archived"]
TransitionAction = Literal["submit", "approve", "reject", "publish", "archive", "restore"]


@dataclass(frozen=True)
class _Rule:
    sources: frozenset[str]
    target: ContentStatus
    publisher_only: bool
    check_completeness: bool = False


TRANSITIONS: dict[str, _Rule] = {
    "submit": _Rule(frozenset({"draft"}), "in_review", False, check_completeness=True),
    "approve": _Rule(frozenset({"in_review"}), "approved", True),
    "reject": _Rule(frozenset({"in_review", "approved"}), "draft", True),
    "publish": _Rule(frozenset({"approved"}), "published", True, check_completeness=True),
    "archive": _Rule(frozenset({"published"}), "archived", True),
    "restore": _Rule(frozenset({"archived"}), "draft", True),
}

MAX_PAGE_SIZE = 100

LIST_CONCEPTS_SQL = text(
    """
    SELECT k.id, k.code, k.difficulty, k.est_minutes, k.status, k.organization_id,
           k.updated_at
    FROM concepts k
    WHERE (CAST(:status AS text) IS NULL OR k.status = CAST(:status AS text))
      AND (CAST(:after AS text) IS NULL OR k.code > CAST(:after AS text))
      AND (CAST(:concept_id AS uuid) IS NULL OR k.id = CAST(:concept_id AS uuid))
    ORDER BY k.code
    LIMIT :limit
    """
)

PLACEMENTS_SQL = text(
    """
    SELECT cc.concept_id, c.id AS chapter_id, c.order_no AS chapter_order,
           cc.order_no AS position, c.status AS chapter_status,
           b.code AS board, g.number AS grade, s.code AS subject_code,
           s.name_en AS subject_name
    FROM chapter_concepts cc
    JOIN chapters c ON c.id = cc.chapter_id
    JOIN boards b ON b.id = c.board_id
    JOIN grades g ON g.id = c.grade_id
    JOIN subjects s ON s.id = c.subject_id
    WHERE cc.concept_id = ANY (:concept_ids)
    ORDER BY cc.concept_id, b.code, g.number, s.code, c.order_no
    """
)

PREREQUISITES_SQL = text(
    """
    SELECT concept_id, requires_concept_id
    FROM concept_prerequisites
    WHERE concept_id = ANY (:concept_ids) AND status <> 'archived'
    ORDER BY concept_id, requires_concept_id
    """
)

LOCK_CONCEPT_SQL = text(
    "SELECT id, status, updated_by, organization_id FROM concepts WHERE id = :id FOR UPDATE"
)

COUNT_PLACEMENTS_SQL = text("SELECT count(*) FROM chapter_concepts WHERE concept_id = :id")

UPDATE_STATUS_SQL = text(
    """
    UPDATE concepts SET status = :status, updated_by = :actor
    WHERE id = :id
    RETURNING updated_at
    """
)

INSERT_AUDIT_SQL = text(
    """
    INSERT INTO audit_log (actor_id, actor_role, organization_id, action, entity_type,
                           entity_id, old_values, new_values, reason, request_id)
    VALUES (:actor_id, :actor_role, :organization_id, :action, 'concept', :entity_id,
            CAST(:old_values AS jsonb), CAST(:new_values AS jsonb), :reason, :request_id)
    """
)


@dataclass(frozen=True)
class Placement:
    chapter_id: UUID
    chapter_order: int
    position: int
    chapter_status: str
    board: str
    grade: int
    subject_code: str
    subject_name: str


@dataclass(frozen=True)
class CmsConcept:
    id: UUID
    code: str
    difficulty: int
    est_minutes: int
    status: str
    organization_id: UUID | None
    updated_at: datetime
    placements: tuple[Placement, ...]
    prerequisite_ids: tuple[UUID, ...]


@dataclass(frozen=True)
class ConceptPage:
    items: tuple[CmsConcept, ...]
    next_cursor: str | None


@dataclass(frozen=True)
class TransitionResult:
    concept_id: UUID
    action: str
    from_status: str
    to_status: str
    updated_at: datetime


def _authorize(ctx: RequestContext) -> None:
    if not ctx.profile_exists:
        raise ProfileRequiredError("Complete sign-up first.")
    if not can_manage_content(ctx.role_names):
        raise ForbiddenError("This account cannot use the CMS.")


def _actor_role(roles: frozenset[str]) -> str:
    for role in ("super_admin", "content_publisher", "content_editor"):
        if role in roles:
            return role
    return "unknown"


async def _load_concepts(
    ctx: RequestContext,
    *,
    status: str | None,
    after: str | None,
    concept_id: UUID | None,
    limit: int,
) -> list[CmsConcept]:
    rows = (
        (
            await ctx.session.execute(
                LIST_CONCEPTS_SQL,
                {"status": status, "after": after, "concept_id": concept_id, "limit": limit},
            )
        )
        .mappings()
        .all()
    )
    if not rows:
        return []
    ids = [row["id"] for row in rows]
    placements: dict[UUID, list[Placement]] = {}
    for row in (await ctx.session.execute(PLACEMENTS_SQL, {"concept_ids": ids})).mappings():
        placements.setdefault(row["concept_id"], []).append(
            Placement(
                chapter_id=row["chapter_id"],
                chapter_order=row["chapter_order"],
                position=row["position"],
                chapter_status=row["chapter_status"],
                board=row["board"],
                grade=row["grade"],
                subject_code=row["subject_code"],
                subject_name=row["subject_name"],
            )
        )
    prerequisites: dict[UUID, list[UUID]] = {}
    for row in (await ctx.session.execute(PREREQUISITES_SQL, {"concept_ids": ids})).mappings():
        prerequisites.setdefault(row["concept_id"], []).append(row["requires_concept_id"])
    return [
        CmsConcept(
            id=row["id"],
            code=row["code"],
            difficulty=row["difficulty"],
            est_minutes=row["est_minutes"],
            status=row["status"],
            organization_id=row["organization_id"],
            updated_at=row["updated_at"],
            placements=tuple(placements.get(row["id"], ())),
            prerequisite_ids=tuple(prerequisites.get(row["id"], ())),
        )
        for row in rows
    ]


class CmsService:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def list_concepts(
        self,
        user_id: UUID,
        *,
        status: str | None = None,
        after: str | None = None,
        limit: int = 50,
    ) -> ConceptPage:
        """Keyset page ordered by concept code (unique). ``after`` is the last code seen."""
        limit = max(1, min(limit, MAX_PAGE_SIZE))
        async with self._database.request(user_id) as ctx:
            _authorize(ctx)
            items = await _load_concepts(
                ctx, status=status, after=after, concept_id=None, limit=limit + 1
            )
            has_more = len(items) > limit
            items = items[:limit]
            return ConceptPage(
                items=tuple(items),
                next_cursor=items[-1].code if has_more and items else None,
            )

    async def get_concept(self, user_id: UUID, concept_id: UUID) -> CmsConcept:
        async with self._database.request(user_id) as ctx:
            _authorize(ctx)
            items = await _load_concepts(
                ctx, status=None, after=None, concept_id=concept_id, limit=1
            )
            if not items:
                raise NotFoundError("Concept not found.")
            return items[0]

    async def transition_concept(
        self,
        user_id: UUID,
        concept_id: UUID,
        action: TransitionAction,
        *,
        note: str | None = None,
        request_id: str | None = None,
    ) -> TransitionResult:
        rule = TRANSITIONS[action]
        async with self._database.request(user_id) as ctx:
            _authorize(ctx)
            if rule.publisher_only and not can_publish_content(ctx.role_names):
                raise ForbiddenError(f"Only a content publisher can {action} content.")

            row = (
                (await ctx.session.execute(LOCK_CONCEPT_SQL, {"id": concept_id})).mappings().first()
            )
            if row is None:
                raise NotFoundError("Concept not found.")
            current = row["status"]
            if current not in rule.sources:
                raise InvalidTransitionError(
                    f"Cannot {action} a concept that is {current.replace('_', ' ')}."
                )
            if action == "approve" and row["updated_by"] == ctx.user_id:
                raise ApproverIsAuthorError(
                    "A concept must be approved by someone other than its submitter."
                )
            if rule.check_completeness:
                linked = (
                    await ctx.session.execute(COUNT_PLACEMENTS_SQL, {"id": concept_id})
                ).scalar_one()
                if linked == 0:
                    raise CompletenessError(
                        "The concept is not ready.",
                        details=[
                            {
                                "check": "linked_to_chapter",
                                "message": "Link the concept to at least one chapter.",
                            }
                        ],
                    )

            updated_at = (
                await ctx.session.execute(
                    UPDATE_STATUS_SQL,
                    {"status": rule.target, "actor": ctx.user_id, "id": concept_id},
                )
            ).scalar_one()

            async with system_role(ctx.session):
                await ctx.session.execute(
                    INSERT_AUDIT_SQL,
                    {
                        "actor_id": ctx.user_id,
                        "actor_role": _actor_role(ctx.role_names),
                        "organization_id": row["organization_id"],
                        "action": f"concept.{action}",
                        "entity_id": str(concept_id),
                        "old_values": json.dumps({"status": current}),
                        "new_values": json.dumps({"status": rule.target}),
                        "reason": note,
                        "request_id": request_id,
                    },
                )

            return TransitionResult(
                concept_id=concept_id,
                action=action,
                from_status=current,
                to_status=rule.target,
                updated_at=updated_at,
            )
