"""Published curriculum reads.

Scope note (docs/db/INITIAL_AUDIT.md S3): chapter and concept titles live in
chapter_translations / concept_translations, which the Database Execution Plan
defers. These endpoints therefore return codes, ordering, difficulty and
duration, not titles. The Manual's GET /curriculum (with progress and lock
state) also needs student_concept_progress from migration 005 and is not built.

Rules
-----
* Readers: parent, student, content staff (Blueprint §14.4). Staff still see
  only published rows here; drafts belong to the CMS endpoints.
* A student whose record is not ``active`` gets 403 consent_required
  (Manual Day 8, require_active_student).
* A student sees chapters for their own board and grade only (Blueprint
  §13.1 "chapters (for the student's board)").
* Every query filters ``status = 'published'`` explicitly, in addition to RLS.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import text

from app.db.session import Database, RequestContext
from app.domain.curriculum.mvp import catalog_params
from app.domain.errors import (
    ConsentRequiredError,
    ForbiddenError,
    NotFoundError,
    ProfileRequiredError,
)
from app.domain.policies import can_read_curriculum

SUBJECTS_SQL = text(
    "SELECT id, code, name_en, icon FROM subjects WHERE status = 'published' "
    "AND (NOT :learner OR code = :mvp_subject) ORDER BY code"
)

BOARDS_SQL = text("SELECT id, code, name_en FROM boards WHERE status = 'published' ORDER BY code")

GRADES_SQL = text(
    "SELECT id, number, label FROM grades WHERE status = 'published' "
    "AND (NOT :learner OR number BETWEEN :first_grade AND :last_grade) ORDER BY number"
)

SUBJECT_EXISTS_SQL = text(
    "SELECT 1 FROM subjects WHERE id = :subject_id AND status = 'published' "
    "AND (NOT :learner OR code = :mvp_subject)"
)

OWN_STUDENT_SQL = text(
    """
    SELECT s.status, s.board_id, s.grade_id, s.organization_id
    FROM students s
    WHERE s.user_id = app.current_user_id() AND s.deleted_at IS NULL
    """
)

CHAPTERS_SQL = text(
    """
    SELECT c.id, c.order_no, b.code AS board, g.number AS grade
    FROM chapters c
    JOIN boards b ON b.id = c.board_id AND b.status = 'published'
    JOIN grades g ON g.id = c.grade_id AND g.status = 'published'
    JOIN subjects s ON s.id = c.subject_id AND s.status = 'published'
    WHERE c.subject_id = :subject_id
      AND (NOT :learner OR (s.code = :mvp_subject AND g.number BETWEEN :first_grade AND :last_grade
          AND (c.organization_id IS NULL OR c.organization_id = :organization_id)))
      AND c.status = 'published'
      AND (CAST(:board_id AS uuid) IS NULL OR c.board_id = CAST(:board_id AS uuid))
      AND (CAST(:grade_id AS uuid) IS NULL OR c.grade_id = CAST(:grade_id AS uuid))
      AND (CAST(:board_code AS text) IS NULL OR b.code = CAST(:board_code AS text))
      AND (CAST(:grade_number AS integer) IS NULL OR g.number = CAST(:grade_number AS integer))
    ORDER BY g.number, b.code, c.order_no
    """
)

CHAPTER_CONCEPTS_SQL = text(
    """
    SELECT cc.chapter_id, k.id, k.code, k.difficulty, k.est_minutes, cc.order_no
    FROM chapter_concepts cc
    JOIN concepts k ON k.id = cc.concept_id
    WHERE cc.chapter_id = ANY (:chapter_ids) AND k.status = 'published'
      AND (NOT :learner OR k.organization_id IS NULL OR k.organization_id = :organization_id)
    ORDER BY cc.chapter_id, cc.order_no
    """
)


@dataclass(frozen=True)
class SubjectSummary:
    id: UUID
    code: str
    name_en: str
    icon: str | None


@dataclass(frozen=True)
class BoardSummary:
    id: UUID
    code: str
    name_en: str


@dataclass(frozen=True)
class GradeSummary:
    id: UUID
    number: int
    label: str


@dataclass(frozen=True)
class ConceptSummary:
    id: UUID
    code: str
    difficulty: int
    est_minutes: int
    order_no: int


@dataclass(frozen=True)
class ChapterSummary:
    id: UUID
    order_no: int
    board: str
    grade: int
    concepts: tuple[ConceptSummary, ...]


@dataclass(frozen=True)
class _StudentScope:
    board_id: UUID
    grade_id: UUID
    organization_id: UUID


async def _authorize(ctx: RequestContext) -> _StudentScope | None:
    """Return the student's own scope, or None for parents and staff."""
    if not ctx.profile_exists:
        raise ProfileRequiredError("Complete sign-up first.")
    if not can_read_curriculum(ctx.role_names):
        raise ForbiddenError("This account cannot read the curriculum.")
    if "student" not in ctx.role_names:
        return None
    row = (await ctx.session.execute(OWN_STUDENT_SQL)).mappings().first()
    if row is None:
        raise ForbiddenError("No student record is linked to this account.")
    if row["status"] != "active":
        raise ConsentRequiredError("A guardian must complete consent first.")
    return _StudentScope(
        board_id=row["board_id"], grade_id=row["grade_id"], organization_id=row["organization_id"]
    )


async def require_learner(ctx: RequestContext) -> _StudentScope:
    """Only the student's own organization can grant lesson access."""
    if not ctx.profile_exists:
        raise ProfileRequiredError("Complete sign-up first.")
    orgs = [r.organization_id for r in ctx.roles if r.role == "student"]
    if len(orgs) != 1:
        raise ForbiddenError("You do not have permission to perform this action.")
    scope = await _authorize(ctx)
    if scope is None or scope.organization_id != orgs[0]:
        raise ForbiddenError("You do not have permission to perform this action.")
    return scope


async def _catalog_scope(ctx: RequestContext) -> _StudentScope | None:
    if "student" in ctx.role_names:
        return await require_learner(ctx)
    return await _authorize(ctx)


class CurriculumService:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def list_subjects(self, user_id: UUID) -> tuple[SubjectSummary, ...]:
        async with self._database.request(user_id) as ctx:
            scope = await _catalog_scope(ctx)
            params = {**catalog_params(), "learner": scope is not None}
            rows = (await ctx.session.execute(SUBJECTS_SQL, params)).mappings()
            return tuple(SubjectSummary(**row) for row in rows)

    async def reference(
        self, user_id: UUID
    ) -> tuple[tuple[BoardSummary, ...], tuple[GradeSummary, ...]]:
        """Published boards and grades, for filters and onboarding pickers."""
        async with self._database.request(user_id) as ctx:
            scope = await _catalog_scope(ctx)
            params = {**catalog_params(), "learner": scope is not None}
            boards = tuple(
                BoardSummary(**row) for row in (await ctx.session.execute(BOARDS_SQL)).mappings()
            )
            grades = tuple(
                GradeSummary(**row)
                for row in (await ctx.session.execute(GRADES_SQL, params)).mappings()
            )
            return boards, grades

    async def list_chapters(
        self,
        user_id: UUID,
        subject_id: UUID,
        *,
        board_code: str | None = None,
        grade_number: int | None = None,
    ) -> tuple[ChapterSummary, ...]:
        async with self._database.request(user_id) as ctx:
            scope = await _catalog_scope(ctx)
            filters = {
                **catalog_params(),
                "subject_id": subject_id,
                "learner": scope is not None,
                "organization_id": scope.organization_id if scope else None,
            }
            exists = (await ctx.session.execute(SUBJECT_EXISTS_SQL, filters)).first()
            if exists is None:
                raise NotFoundError("Subject not found.")

            params: dict[str, object] = {
                **filters,
                "board_id": scope.board_id if scope else None,
                "grade_id": scope.grade_id if scope else None,
                # A student's own scope wins over any query filter.
                "board_code": None if scope else board_code,
                "grade_number": None if scope else grade_number,
            }
            chapters = (await ctx.session.execute(CHAPTERS_SQL, params)).mappings().all()
            if not chapters:
                return ()

            concept_rows = (
                await ctx.session.execute(
                    CHAPTER_CONCEPTS_SQL,
                    {**filters, "chapter_ids": [row["id"] for row in chapters]},
                )
            ).mappings()
            by_chapter: dict[UUID, list[ConceptSummary]] = {}
            for row in concept_rows:
                by_chapter.setdefault(row["chapter_id"], []).append(
                    ConceptSummary(
                        id=row["id"],
                        code=row["code"],
                        difficulty=row["difficulty"],
                        est_minutes=row["est_minutes"],
                        order_no=row["order_no"],
                    )
                )
            return tuple(
                ChapterSummary(
                    id=row["id"],
                    order_no=row["order_no"],
                    board=row["board"],
                    grade=row["grade"],
                    concepts=tuple(by_chapter.get(row["id"], ())),
                )
                for row in chapters
            )
