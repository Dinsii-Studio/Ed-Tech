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
* Completeness. ``submit``: requires a chapter and valid media. Approval rechecks media.
  ``publish``: that, plus the lesson content of migration 005: a title, one
  video, 3 to 8 key points, at least 5 questions, each with exactly one correct
  option. Every failed check is one ``details`` entry of the 422
  ``completeness_failed`` error (``completeness_failures``).
* Publishing a concept also publishes its non-archived video and questions in
  the same transaction; learners see them only once both are published (RLS).
* The answer key (``question_options.is_correct``) is not readable by
  dinsii_api (column grants, migration 005). After the staff check, it is read
  as dinsii_system, whose policy also requires a content-staff caller.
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
from app.domain.cms.people import StaffMember, StudentPage, list_staff, list_students
from app.domain.curriculum.media import media_error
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

# Publish rules for lesson content (FOUNDER_PLATFORM_EXECUTION_PLAN §9; the CMS
# preview shows the same checklist).
MIN_KEY_POINTS = 3
MAX_KEY_POINTS = 8
MIN_QUESTIONS = 5


LIST_CONCEPTS_SQL = text(
    """
    SELECT k.id, k.code, k.title_en, k.summary_en, k.difficulty, k.est_minutes, k.status,
           k.organization_id, k.updated_at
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

# A publisher can update a video without updating its parent. Lock in parent/child
# order before reading readiness and hold both rows through the audit write.
LOCK_VIDEO_SQL = text("SELECT id FROM concept_videos WHERE concept_id = :id FOR UPDATE")

VIDEO_SQL = text(
    """
    SELECT provider, external_id, duration_s
    FROM concept_videos
    WHERE concept_id = :id AND status <> 'archived'
    """
)

KEY_POINTS_SQL = text(
    "SELECT order_no, text_en FROM concept_key_points WHERE concept_id = :id ORDER BY order_no"
)

QUESTIONS_SQL = text(
    """
    SELECT id, order_no, prompt_en, explanation_en
    FROM questions
    WHERE concept_id = :id AND status <> 'archived'
    ORDER BY order_no
    """
)

# Only the columns dinsii_api may read: never is_correct (migration 005).
OPTIONS_SQL = text(
    """
    SELECT id, question_id, order_no, text_en
    FROM question_options
    WHERE question_id = ANY (:question_ids)
    ORDER BY question_id, order_no
    """
)

# Runs as dinsii_system (system_role), after the content-staff check.
ANSWER_KEY_SQL = text(
    "SELECT id FROM question_options WHERE question_id = ANY (:question_ids) AND is_correct"
)

PUBLISH_VIDEO_SQL = text(
    """
    UPDATE concept_videos SET status = 'published', updated_by = :actor
    WHERE concept_id = :id AND status NOT IN ('published', 'archived')
    """
)

PUBLISH_QUESTIONS_SQL = text(
    """
    UPDATE questions SET status = 'published', updated_by = :actor
    WHERE concept_id = :id AND status NOT IN ('published', 'archived')
    """
)

LOCK_CONCEPT_SQL = text(
    "SELECT id, status, updated_by, organization_id, title_en "
    "FROM concepts WHERE id = :id FOR UPDATE"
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
    title_en: str | None = None
    summary_en: str | None = None


@dataclass(frozen=True)
class Video:
    provider: str
    external_id: str
    duration_s: int | None


@dataclass(frozen=True)
class KeyPoint:
    order_no: int
    text: str


@dataclass(frozen=True)
class Option:
    id: UUID
    order_no: int
    text: str
    is_correct: bool


@dataclass(frozen=True)
class Question:
    id: UUID
    order_no: int
    prompt: str
    explanation: str | None
    options: tuple[Option, ...]


@dataclass(frozen=True)
class Lesson:
    video: Video | None
    key_points: tuple[KeyPoint, ...]
    questions: tuple[Question, ...]


@dataclass(frozen=True)
class CmsConceptDetail:
    concept: CmsConcept
    lesson: Lesson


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
            title_en=row["title_en"],
            summary_en=row["summary_en"],
        )
        for row in rows
    ]


async def _load_video(ctx: RequestContext, concept_id: UUID) -> Video | None:
    row = (await ctx.session.execute(VIDEO_SQL, {"id": concept_id})).mappings().first()
    return Video(row["provider"], row["external_id"], row["duration_s"]) if row else None


def _video_failures(video: Video | None) -> list[dict[str, str]]:
    error = (
        media_error(video.provider, video.external_id, video.duration_s)
        if video
        else "Add one video."
    )
    return [{"check": "video", "message": error}] if error else []


async def load_lesson(ctx: RequestContext, concept_id: UUID) -> Lesson:
    """Video, key points and questions with options. Caller must be content staff."""
    session = ctx.session
    video = await _load_video(ctx, concept_id)
    key_points = tuple(
        KeyPoint(order_no=row["order_no"], text=row["text_en"])
        for row in (await session.execute(KEY_POINTS_SQL, {"id": concept_id})).mappings()
    )
    question_rows = (await session.execute(QUESTIONS_SQL, {"id": concept_id})).mappings().all()
    options: dict[UUID, list[tuple[UUID, int, str]]] = {}
    correct: set[UUID] = set()
    if question_rows:
        question_ids = [row["id"] for row in question_rows]
        for row in (await session.execute(OPTIONS_SQL, {"question_ids": question_ids})).mappings():
            options.setdefault(row["question_id"], []).append(
                (row["id"], row["order_no"], row["text_en"])
            )
        async with system_role(session):
            correct = set(
                (await session.execute(ANSWER_KEY_SQL, {"question_ids": question_ids})).scalars()
            )
    return Lesson(
        video=video,
        key_points=key_points,
        questions=tuple(
            Question(
                id=row["id"],
                order_no=row["order_no"],
                prompt=row["prompt_en"],
                explanation=row["explanation_en"],
                options=tuple(
                    Option(id=oid, order_no=order_no, text=text_, is_correct=oid in correct)
                    for oid, order_no, text_ in options.get(row["id"], ())
                ),
            )
            for row in question_rows
        ),
    )


def completeness_failures(
    *, linked_chapters: int, title_en: str | None = None, lesson: Lesson | None = None
) -> list[dict[str, str]]:
    """Failed checks, one ``details`` entry each. ``lesson`` None means placement only.

    Messages are fixed text and counts: never content, names or database text.
    """
    failures: list[dict[str, str]] = []
    if linked_chapters == 0:
        failures.append(
            {"check": "linked_to_chapter", "message": "Link the concept to at least one chapter."}
        )
    if lesson is None:
        return failures
    if not (title_en and title_en.strip()):
        failures.append({"check": "title", "message": "Add a title."})
    failures.extend(_video_failures(lesson.video))
    count = len(lesson.key_points)
    if not MIN_KEY_POINTS <= count <= MAX_KEY_POINTS:
        failures.append(
            {
                "check": "key_points",
                "message": f"Add {MIN_KEY_POINTS} to {MAX_KEY_POINTS} key points "
                f"(this concept has {count}).",
            }
        )
    count = len(lesson.questions)
    if count < MIN_QUESTIONS:
        failures.append(
            {
                "check": "questions",
                "message": f"Add at least {MIN_QUESTIONS} questions (this concept has {count}).",
            }
        )
    wrong = [
        str(q.order_no)
        for q in lesson.questions
        if sum(1 for option in q.options if option.is_correct) != 1
    ]
    if wrong:
        failures.append(
            {
                "check": "one_correct_option",
                "message": "Give each question exactly one correct option "
                f"(question {', '.join(wrong)}).",
            }
        )
    return failures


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

    async def list_staff(self, user_id: UUID) -> tuple[StaffMember, ...]:
        """Profiles with a staff role (super_admin only; see app/domain/cms/people.py)."""
        async with self._database.request(user_id) as ctx:
            return await list_staff(ctx)

    async def list_students(
        self,
        user_id: UUID,
        *,
        after: UUID | None = None,
        limit: int = 50,
        request_id: str | None = None,
    ) -> StudentPage:
        """Keyset page of students (super_admin only); every read is audited."""
        async with self._database.request(user_id) as ctx:
            return await list_students(ctx, after=after, limit=limit, request_id=request_id)

    async def get_concept(self, user_id: UUID, concept_id: UUID) -> CmsConceptDetail:
        async with self._database.request(user_id) as ctx:
            _authorize(ctx)
            items = await _load_concepts(
                ctx, status=None, after=None, concept_id=concept_id, limit=1
            )
            if not items:
                raise NotFoundError("Concept not found.")
            return CmsConceptDetail(concept=items[0], lesson=await load_lesson(ctx, concept_id))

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
            if action in ("submit", "approve", "publish"):
                await ctx.session.execute(LOCK_VIDEO_SQL, {"id": concept_id})
            failures = []
            if rule.check_completeness:
                linked = (
                    await ctx.session.execute(COUNT_PLACEMENTS_SQL, {"id": concept_id})
                ).scalar_one()
                lesson = await load_lesson(ctx, concept_id) if action == "publish" else None
                failures = completeness_failures(
                    linked_chapters=linked, title_en=row["title_en"], lesson=lesson
                )
            if action in ("submit", "approve"):
                failures.extend(_video_failures(await _load_video(ctx, concept_id)))
            if failures:
                raise CompletenessError("The concept is not ready.", details=failures)

            updated_at = (
                await ctx.session.execute(
                    UPDATE_STATUS_SQL,
                    {"status": rule.target, "actor": ctx.user_id, "id": concept_id},
                )
            ).scalar_one()
            if action == "publish":
                params = {"id": concept_id, "actor": ctx.user_id}
                await ctx.session.execute(PUBLISH_VIDEO_SQL, params)
                await ctx.session.execute(PUBLISH_QUESTIONS_SQL, params)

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
