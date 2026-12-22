"""Importing lesson content from a JSON file (scripts/import_content.py).

One file is one chapter: board, grade, subject, the chapter number and title,
and its concepts in order, each with a title, summary, video, key points and
multiple-choice questions.

Rules
-----
* Runs as dinsii_api with ``app.user_id`` set to a content publisher (or super
  admin), through ``Database.request``: RLS, the grants, the approval lock of
  migration 005 and the audit trail apply exactly as they do for the CMS. A
  publisher is required because a missing chapter is created as 'published'.
* Boards, grades and subjects must already exist; they are reference data.
* The chapter (board, grade, subject, number) is created as 'published' if it
  is missing; its title is set if it differs.
* Concepts are upserted by ``code``, always as 'draft' (an 'in_review' concept
  whose content changes goes back to 'draft'). A concept that is 'approved',
  'published' or 'archived' is never changed: if its content differs from the
  file, the whole import is refused and nothing is written. If it is the same,
  only its chapter placement is ensured.
* Each concept is placed in the chapter at its position in the file.
* Removing content: key points and options beyond the file's count are
  deleted; questions beyond it and a video the file no longer has are
  archived (Blueprint 10.1: content is archived, not deleted).
* One transaction. ``dry_run`` performs every write, so RLS and constraints
  are checked too, then rolls back.
* One audit_log row per concept created or updated and per chapter created or
  retitled (action ``concept.import`` / ``chapter.import``), written as
  dinsii_system like every CMS audit row.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import text

from app.db.roles import system_role
from app.db.session import Database, RequestContext
from app.domain.cms.service import (
    KeyPoint,
    Lesson,
    Option,
    Question,
    Video,
    completeness_failures,
    load_lesson,
)
from app.domain.curriculum.media import MAX_SECONDS, MIN_SECONDS, media_error
from app.domain.policies import can_publish_content

FORMAT = "dinsii-content/1"
LOCKED_STATUSES = frozenset({"approved", "published", "archived"})
CODE_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$"


# --- File format (hand-written, strict) -------------------------------------------


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, frozen=True)


class ImportOption(_Strict):
    text: str = Field(min_length=1, max_length=300)
    correct: bool = False


class ImportQuestion(_Strict):
    prompt: str = Field(min_length=1, max_length=500)
    options: list[ImportOption] = Field(min_length=2, max_length=6)
    explanation: str | None = Field(default=None, min_length=1, max_length=1000)

    @model_validator(mode="after")
    def exactly_one_correct(self) -> ImportQuestion:
        if sum(1 for option in self.options if option.correct) != 1:
            raise ValueError("each question needs exactly one option with correct: true")
        texts = [option.text.casefold() for option in self.options]
        if len(set(texts)) != len(texts):
            raise ValueError("options of a question must differ")
        return self


class ImportVideo(_Strict):
    model_config = ConfigDict(str_strip_whitespace=False)
    provider: Literal["youtube", "vimeo"]
    external_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    duration_s: int | None = Field(default=None, ge=MIN_SECONDS, le=MAX_SECONDS)

    @field_validator("duration_s", mode="before")
    @classmethod
    def reject_boolean(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("Expected seconds.")
        return value

    @model_validator(mode="after")
    def validate_media(self) -> "ImportVideo":
        error = media_error(self.provider, self.external_id, self.duration_s, draft=True)
        if error:
            raise ValueError(error)
        return self


class ImportConcept(_Strict):
    code: str = Field(pattern=CODE_PATTERN)
    title: str = Field(min_length=1, max_length=200)
    summary: str | None = Field(default=None, min_length=1, max_length=1000)
    difficulty: int = Field(ge=1, le=5)
    est_minutes: int = Field(ge=1, le=120)
    video: ImportVideo | None = None
    key_points: list[str] = Field(default_factory=list, max_length=20)
    questions: list[ImportQuestion] = Field(default_factory=list, max_length=50)

    @field_validator("key_points")
    @classmethod
    def key_points_are_short_and_present(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value]
        if any(not 1 <= len(item) <= 300 for item in cleaned):
            raise ValueError("each key point must be 1 to 300 characters")
        return cleaned


class ImportChapter(_Strict):
    number: int = Field(ge=1, le=99)
    title: str = Field(min_length=1, max_length=200)


class ContentFile(_Strict):
    format: Literal["dinsii-content/1"]
    synthetic: bool
    notice: str | None = Field(default=None, max_length=1000)
    board: str = Field(min_length=1, max_length=32)
    grade: int = Field(ge=1, le=12)
    subject: str = Field(min_length=1, max_length=64)
    chapter: ImportChapter
    concepts: list[ImportConcept] = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def codes_are_unique(self) -> ContentFile:
        codes = [concept.code.lower() for concept in self.concepts]
        duplicates = sorted({code for code in codes if codes.count(code) > 1})
        if duplicates:
            raise ValueError(f"duplicate concept codes: {', '.join(duplicates)}")
        return self


def parse_content(raw: str | bytes) -> ContentFile:
    """Parse and validate a content file. Raises ``pydantic.ValidationError`` or ValueError."""
    return ContentFile.model_validate(json.loads(raw))


# --- Comparing the file with the database -------------------------------------------

Snapshot = tuple[Any, ...]


def lesson_from_file(concept: ImportConcept) -> Lesson:
    """The file's lesson in the service's shape (ids are placeholders)."""
    placeholder = UUID(int=0)
    return Lesson(
        video=(
            Video(concept.video.provider, concept.video.external_id, concept.video.duration_s)
            if concept.video
            else None
        ),
        key_points=tuple(KeyPoint(n, item) for n, item in enumerate(concept.key_points, 1)),
        questions=tuple(
            Question(
                id=placeholder,
                order_no=n,
                prompt=question.prompt,
                explanation=question.explanation,
                options=tuple(
                    Option(placeholder, m, option.text, option.correct)
                    for m, option in enumerate(question.options, 1)
                ),
            )
            for n, question in enumerate(concept.questions, 1)
        ),
    )


def snapshot(
    *, title: str | None, summary: str | None, difficulty: int, est_minutes: int, lesson: Lesson
) -> Snapshot:
    """Everything the import writes for one concept, in comparable form (no ids, no order gaps)."""
    video = lesson.video
    return (
        title,
        summary,
        difficulty,
        est_minutes,
        (video.provider, video.external_id, video.duration_s) if video else None,
        tuple(point.text for point in lesson.key_points),
        tuple(
            (
                question.prompt,
                question.explanation,
                tuple((option.text, option.is_correct) for option in question.options),
            )
            for question in lesson.questions
        ),
    )


def file_snapshot(concept: ImportConcept) -> Snapshot:
    return snapshot(
        title=concept.title,
        summary=concept.summary,
        difficulty=concept.difficulty,
        est_minutes=concept.est_minutes,
        lesson=lesson_from_file(concept),
    )


ConceptAction = Literal["create", "update", "unchanged", "refuse"]


def decide(existing_status: str | None, same_content: bool) -> ConceptAction:
    if existing_status is None:
        return "create"
    if same_content:
        return "unchanged"
    if existing_status in LOCKED_STATUSES:
        return "refuse"
    return "update"


def publish_warnings(concept: ImportConcept) -> list[str]:
    """What the publish check would still ask for once the concept is placed."""
    failures = completeness_failures(
        linked_chapters=1, title_en=concept.title, lesson=lesson_from_file(concept)
    )
    return [failure["message"] for failure in failures]


# --- Running an import ------------------------------------------------------------


class ImportRefusedError(Exception):
    """The file cannot be imported as a whole; nothing was written."""

    def __init__(self, problems: Sequence[str]) -> None:
        super().__init__("; ".join(problems))
        self.problems = list(problems)


class _DryRunRollback(Exception):
    pass


@dataclass
class ConceptResult:
    code: str
    action: ConceptAction
    old_status: str | None = None
    placement: Literal["added", "moved", "kept"] = "kept"
    warnings: list[str] = field(default_factory=list)


@dataclass
class ImportSummary:
    chapter: str
    chapter_action: Literal["created", "retitled", "unchanged"]
    concepts: list[ConceptResult]
    dry_run: bool
    request_id: str

    def count(self, action: str) -> int:
        return sum(1 for item in self.concepts if item.action == action)

    @property
    def placements_changed(self) -> int:
        return sum(1 for item in self.concepts if item.placement != "kept")


# One low-volume chapter import at a time. Take this before any catalog locks.
# The separate lookup statement must see the winner after a waiter wakes up.
IMPORT_LOCK_SQL = text(
    "SELECT current_setting('transaction_isolation') FROM pg_advisory_xact_lock(611, 1)"
)

LOOKUP_SQL = text(
    """
    SELECT (SELECT id FROM boards WHERE code = :board) AS board_id,
           (SELECT id FROM grades WHERE number = :grade) AS grade_id,
           (SELECT id FROM subjects WHERE code = :subject) AS subject_id
    """
)
CHAPTER_SQL = text(
    """
    SELECT id, title_en, status, organization_id FROM chapters
    WHERE board_id = :board_id AND grade_id = :grade_id AND subject_id = :subject_id
      AND order_no = :number
    FOR UPDATE
    """
)
INSERT_CHAPTER_SQL = text(
    """
    INSERT INTO chapters (board_id, grade_id, subject_id, order_no, title_en, status,
                          created_by, updated_by)
    VALUES (:board_id, :grade_id, :subject_id, :number, :title, 'published', :actor, :actor)
    RETURNING id
    """
)
RETITLE_CHAPTER_SQL = text(
    "UPDATE chapters SET title_en = :title, updated_by = :actor WHERE id = :id"
)
CONCEPTS_BY_CODE_SQL = text(
    """
    SELECT id, code, title_en, summary_en, difficulty, est_minutes, status, organization_id
    FROM concepts WHERE lower(code COLLATE "C") = ANY (:codes)
    FOR UPDATE
    """
)
INSERT_CONCEPT_SQL = text(
    """
    INSERT INTO concepts (code, title_en, summary_en, difficulty, est_minutes, status,
                          created_by, updated_by)
    VALUES (:code, :title, :summary, :difficulty, :est_minutes, 'draft', :actor, :actor)
    RETURNING id
    """
)
UPDATE_CONCEPT_SQL = text(
    """
    UPDATE concepts SET title_en = :title, summary_en = :summary, difficulty = :difficulty,
                        est_minutes = :est_minutes, status = 'draft', updated_by = :actor
    WHERE id = :id
    """
)
UPSERT_VIDEO_SQL = text(
    """
    INSERT INTO concept_videos (concept_id, provider, external_id, duration_s, status,
                                created_by, updated_by)
    VALUES (:concept_id, :provider, :external_id, :duration_s, 'draft', :actor, :actor)
    ON CONFLICT (concept_id) DO UPDATE
      SET provider = EXCLUDED.provider, external_id = EXCLUDED.external_id,
          duration_s = EXCLUDED.duration_s, status = 'draft', updated_by = EXCLUDED.updated_by
    """
)
ARCHIVE_VIDEO_SQL = text(
    """
    UPDATE concept_videos SET status = 'archived', updated_by = :actor
    WHERE concept_id = :concept_id AND status <> 'archived'
    """
)
DELETE_KEY_POINTS_SQL = text("DELETE FROM concept_key_points WHERE concept_id = :concept_id")
INSERT_KEY_POINT_SQL = text(
    "INSERT INTO concept_key_points (concept_id, order_no, text_en) "
    "VALUES (:concept_id, :order_no, :text)"
)
UPSERT_QUESTION_SQL = text(
    """
    INSERT INTO questions (concept_id, order_no, prompt_en, explanation_en, status,
                           created_by, updated_by)
    VALUES (:concept_id, :order_no, :prompt, :explanation, 'draft', :actor, :actor)
    ON CONFLICT (concept_id, order_no) DO UPDATE
      SET prompt_en = EXCLUDED.prompt_en, explanation_en = EXCLUDED.explanation_en,
          status = 'draft', updated_by = EXCLUDED.updated_by
    RETURNING id
    """
)
ARCHIVE_EXTRA_QUESTIONS_SQL = text(
    """
    UPDATE questions SET status = 'archived', updated_by = :actor
    WHERE concept_id = :concept_id AND order_no > :count AND status <> 'archived'
    """
)
# dinsii_api cannot read is_correct, so nothing below filters on it: the key is
# cleared for the whole question, then set on one option.
CLEAR_ANSWER_KEY_SQL = text(
    "UPDATE question_options SET is_correct = false WHERE question_id = :question_id"
)
OPTION_IDS_SQL = text("SELECT id, order_no FROM question_options WHERE question_id = :question_id")
UPDATE_OPTION_SQL = text(
    "UPDATE question_options SET text_en = :text, is_correct = :correct WHERE id = :id"
)
INSERT_OPTION_SQL = text(
    "INSERT INTO question_options (question_id, order_no, text_en, is_correct) "
    "VALUES (:question_id, :order_no, :text, :correct)"
)
DELETE_EXTRA_OPTIONS_SQL = text(
    "DELETE FROM question_options WHERE question_id = :question_id AND order_no > :count"
)
PLACEMENT_SQL = text(
    "SELECT order_no FROM chapter_concepts WHERE chapter_id = :chapter_id AND concept_id = :id"
)
INSERT_PLACEMENT_SQL = text(
    "INSERT INTO chapter_concepts (chapter_id, concept_id, order_no) "
    "VALUES (:chapter_id, :id, :order_no)"
)
MOVE_PLACEMENT_SQL = text(
    "UPDATE chapter_concepts SET order_no = :order_no "
    "WHERE chapter_id = :chapter_id AND concept_id = :id"
)
INSERT_AUDIT_SQL = text(
    """
    INSERT INTO audit_log (actor_id, actor_role, organization_id, action, entity_type,
                           entity_id, old_values, new_values, reason, request_id)
    VALUES (:actor_id, :actor_role, NULL, :action, :entity_type, :entity_id,
            CAST(:old_values AS jsonb), CAST(:new_values AS jsonb), :reason, :request_id)
    """
)


async def _audit(
    ctx: RequestContext,
    *,
    action: str,
    entity_type: str,
    entity_id: UUID,
    old: dict[str, Any] | None,
    new: dict[str, Any],
    reason: str,
    request_id: str,
) -> None:
    actor_role = "super_admin" if "super_admin" in ctx.role_names else "content_publisher"
    async with system_role(ctx.session):
        await ctx.session.execute(
            INSERT_AUDIT_SQL,
            {
                "actor_id": ctx.user_id,
                "actor_role": actor_role,
                "action": action,
                "entity_type": entity_type,
                "entity_id": str(entity_id),
                "old_values": json.dumps(old) if old is not None else None,
                "new_values": json.dumps(new),
                "reason": reason,
                "request_id": request_id,
            },
        )


async def _write_lesson(ctx: RequestContext, concept_id: UUID, concept: ImportConcept) -> None:
    session = ctx.session
    actor = ctx.user_id
    if concept.video is None:
        await session.execute(ARCHIVE_VIDEO_SQL, {"concept_id": concept_id, "actor": actor})
    else:
        await session.execute(
            UPSERT_VIDEO_SQL,
            {
                "concept_id": concept_id,
                "provider": concept.video.provider,
                "external_id": concept.video.external_id,
                "duration_s": concept.video.duration_s,
                "actor": actor,
            },
        )

    await session.execute(DELETE_KEY_POINTS_SQL, {"concept_id": concept_id})
    for order_no, point in enumerate(concept.key_points, 1):
        await session.execute(
            INSERT_KEY_POINT_SQL, {"concept_id": concept_id, "order_no": order_no, "text": point}
        )

    for order_no, question in enumerate(concept.questions, 1):
        question_id = (
            await session.execute(
                UPSERT_QUESTION_SQL,
                {
                    "concept_id": concept_id,
                    "order_no": order_no,
                    "prompt": question.prompt,
                    "explanation": question.explanation,
                    "actor": actor,
                },
            )
        ).scalar_one()
        await session.execute(CLEAR_ANSWER_KEY_SQL, {"question_id": question_id})
        existing = {
            row["order_no"]: row["id"]
            for row in (
                await session.execute(OPTION_IDS_SQL, {"question_id": question_id})
            ).mappings()
        }
        for option_no, option in enumerate(question.options, 1):
            params = {"text": option.text, "correct": option.correct}
            if option_no in existing:
                await session.execute(UPDATE_OPTION_SQL, {**params, "id": existing[option_no]})
            else:
                await session.execute(
                    INSERT_OPTION_SQL,
                    {**params, "question_id": question_id, "order_no": option_no},
                )
        await session.execute(
            DELETE_EXTRA_OPTIONS_SQL,
            {"question_id": question_id, "count": len(question.options)},
        )
    await session.execute(
        ARCHIVE_EXTRA_QUESTIONS_SQL,
        {"concept_id": concept_id, "count": len(concept.questions), "actor": actor},
    )


async def _ensure_placement(
    ctx: RequestContext, chapter_id: UUID, concept_id: UUID, order_no: int
) -> Literal["added", "moved", "kept"]:
    params = {"chapter_id": chapter_id, "id": concept_id, "order_no": order_no}
    current = (await ctx.session.execute(PLACEMENT_SQL, params)).scalar_one_or_none()
    if current is None:
        await ctx.session.execute(INSERT_PLACEMENT_SQL, params)
        return "added"
    if current != order_no:
        await ctx.session.execute(MOVE_PLACEMENT_SQL, params)
        return "moved"
    return "kept"


async def run_import(
    database: Database,
    actor_id: UUID,
    content: ContentFile,
    *,
    source_name: str,
    dry_run: bool,
) -> ImportSummary:
    """Import one file in one transaction. Raises ImportRefusedError with every problem found."""
    request_id = f"import:{uuid4()}"
    reason = f"content import from {source_name}"[:300]
    chapter_label = (
        f"{content.board} grade {content.grade} {content.subject} "
        f"chapter {content.chapter.number} ({content.chapter.title})"
    )
    summary: ImportSummary | None = None
    try:
        async with database.request(actor_id) as ctx:
            if not ctx.profile_exists:
                raise ImportRefusedError(["the --actor user has no profile"])
            if not can_publish_content(ctx.role_names):
                raise ImportRefusedError(
                    ["the --actor user must be a content_publisher or super_admin"]
                )
            session = ctx.session

            isolation = (await session.execute(IMPORT_LOCK_SQL)).scalar_one()
            if isolation != "read committed":
                raise ImportRefusedError(["Concept imports require READ COMMITTED isolation."])

            ids = (
                (
                    await session.execute(
                        LOOKUP_SQL,
                        {
                            "board": content.board,
                            "grade": content.grade,
                            "subject": content.subject,
                        },
                    )
                )
                .mappings()
                .one()
            )
            missing = [
                f"{name} {value!r} does not exist"
                for name, value, found in (
                    ("board", content.board, ids["board_id"]),
                    ("grade", content.grade, ids["grade_id"]),
                    ("subject", content.subject, ids["subject_id"]),
                )
                if found is None
            ]
            if missing:
                raise ImportRefusedError(missing)

            # Decide everything before writing anything.
            requested = {c.code.lower(): c.code for c in content.concepts}
            matches = await session.execute(CONCEPTS_BY_CODE_SQL, {"codes": list(requested)})
            rows = {}
            for match in matches.mappings():
                code = match["code"]
                incoming = requested[code.lower()]
                if code != incoming:
                    raise ImportRefusedError(
                        [
                            f"Concept {incoming} conflicts with an existing code by case. "
                            "Use the exact stored spelling or request staff review."
                        ]
                    )
                if match["organization_id"] is not None:
                    raise ImportRefusedError(["Shared imports cannot reuse tenant concepts."])
                rows[code] = match

            results: list[ConceptResult] = []
            refused: list[str] = []
            for concept in content.concepts:
                row = rows.get(concept.code)
                same = False
                if row is not None:
                    existing = snapshot(
                        title=row["title_en"],
                        summary=row["summary_en"],
                        difficulty=row["difficulty"],
                        est_minutes=row["est_minutes"],
                        lesson=await load_lesson(ctx, row["id"]),
                    )
                    same = existing == file_snapshot(concept)
                action = decide(row["status"] if row is not None else None, same)
                if action == "refuse":
                    refused.append(
                        f"concept {concept.code} is {row['status'] if row else '?'} and its "
                        "content differs from the file; change it in the CMS (reject or "
                        "restore to draft) before importing"
                    )
                results.append(
                    ConceptResult(
                        code=concept.code,
                        action=action,
                        old_status=row["status"] if row is not None else None,
                        warnings=publish_warnings(concept),
                    )
                )
            if refused:
                raise ImportRefusedError(refused)

            chapter_params = {**ids, "number": content.chapter.number}
            chapter = (await session.execute(CHAPTER_SQL, chapter_params)).mappings().first()
            chapter_action: Literal["created", "retitled", "unchanged"] = "unchanged"
            if chapter is None:
                chapter_id = (
                    await session.execute(
                        INSERT_CHAPTER_SQL,
                        {**chapter_params, "title": content.chapter.title, "actor": actor_id},
                    )
                ).scalar_one()
                chapter_action = "created"
            else:
                if chapter["organization_id"] is not None:
                    raise ImportRefusedError(["Shared imports cannot reuse tenant chapters."])
                chapter_id = chapter["id"]
                if chapter["title_en"] != content.chapter.title:
                    await session.execute(
                        RETITLE_CHAPTER_SQL,
                        {"title": content.chapter.title, "actor": actor_id, "id": chapter_id},
                    )
                    chapter_action = "retitled"
            if chapter_action != "unchanged":
                await _audit(
                    ctx,
                    action="chapter.import",
                    entity_type="chapter",
                    entity_id=chapter_id,
                    old=None if chapter is None else {"title_en": chapter["title_en"]},
                    new={"title_en": content.chapter.title, "number": content.chapter.number},
                    reason=reason,
                    request_id=request_id,
                )

            for position, (concept, result) in enumerate(
                zip(content.concepts, results, strict=True), 1
            ):
                params = {
                    "code": concept.code,
                    "title": concept.title,
                    "summary": concept.summary,
                    "difficulty": concept.difficulty,
                    "est_minutes": concept.est_minutes,
                    "actor": actor_id,
                }
                if result.action == "create":
                    concept_id = (await session.execute(INSERT_CONCEPT_SQL, params)).scalar_one()
                else:
                    concept_id = rows[concept.code]["id"]
                    if result.action == "update":
                        await session.execute(UPDATE_CONCEPT_SQL, {**params, "id": concept_id})
                if result.action in ("create", "update"):
                    await _write_lesson(ctx, concept_id, concept)
                    await _audit(
                        ctx,
                        action="concept.import",
                        entity_type="concept",
                        entity_id=concept_id,
                        old=None if result.old_status is None else {"status": result.old_status},
                        new={
                            "status": "draft",
                            "video": concept.video is not None,
                            "key_points": len(concept.key_points),
                            "questions": len(concept.questions),
                        },
                        reason=reason,
                        request_id=request_id,
                    )
                result.placement = await _ensure_placement(ctx, chapter_id, concept_id, position)

            summary = ImportSummary(
                chapter=chapter_label,
                chapter_action=chapter_action,
                concepts=results,
                dry_run=dry_run,
                request_id=request_id,
            )
            if dry_run:
                raise _DryRunRollback
    except _DryRunRollback:
        pass
    assert summary is not None
    return summary


def format_summary(summary: ImportSummary) -> str:
    lines = [
        ("DRY RUN (rolled back, nothing written)" if summary.dry_run else "IMPORTED (committed)"),
        f"Chapter: {summary.chapter}: {summary.chapter_action}",
    ]
    for item in summary.concepts:
        status = f" (was {item.old_status})" if item.old_status else ""
        lines.append(f"  {item.code}: {item.action}{status}, placement {item.placement}")
        for warning in item.warnings:
            lines.append(f"      before publishing: {warning}")
    lines.append(
        f"Concepts: {summary.count('create')} created, {summary.count('update')} updated, "
        f"{summary.count('unchanged')} unchanged; placements changed: "
        f"{summary.placements_changed}"
    )
    lines.append(f"Audit request_id: {summary.request_id}")
    return "\n".join(lines)
