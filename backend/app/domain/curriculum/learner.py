"""Student-only reads. Each projection uses one snapshot for parents and children."""

from dataclasses import asdict
from uuid import UUID

from sqlalchemy import text

from app.db.session import Database
from app.domain.curriculum.media import MEDIA_PARAMS
from app.domain.curriculum.mvp import catalog_params
from app.domain.curriculum.service import require_learner
from app.domain.errors import NotFoundError
from app.schemas.learn import ChapterLessons, ChapterRef, LearnerLesson, LessonSummary

# Staff policies can see drafts and other organizations. Explicit predicates
# keep mixed-role users inside their student scope even under those policies.
_VISIBLE = """
WITH visible_chapters AS (
    SELECT c.id, c.order_no
    FROM chapters c
    JOIN boards b ON b.id=c.board_id AND b.status='published'
    JOIN grades g ON g.id=c.grade_id AND g.status='published'
    JOIN subjects s ON s.id=c.subject_id AND s.status='published'
    WHERE s.code=:mvp_subject AND g.number BETWEEN :first_grade AND :last_grade
      AND c.status='published' AND c.board_id=:board_id AND c.grade_id=:grade_id
      AND (c.organization_id IS NULL OR c.organization_id=:organization_id)
), visible_links AS (
    SELECT cc.chapter_id, cc.order_no, k.id, k.title_en, k.summary_en, k.est_minutes
    FROM chapter_concepts cc JOIN concepts k ON k.id=cc.concept_id
    WHERE k.status='published'
      AND (k.organization_id IS NULL OR k.organization_id=:organization_id)
)
"""

_CHAPTER = text(
    _VISIBLE
    + """
SELECT c.id AS chapter_id, c.order_no AS chapter_order,
       k.id, k.order_no, k.title_en, k.est_minutes
FROM visible_chapters c LEFT JOIN visible_links k ON k.chapter_id=c.id
WHERE c.id=:chapter_id
ORDER BY k.order_no, k.id
"""
)

# Static SQL fragment for the published video projection (alias v).
READY_SQL = """
(upper(v.external_id COLLATE "C") <> ALL(CAST(:reserved_media AS text[]))
 AND (v.duration_s IS NULL OR v.duration_s BETWEEN :min_seconds AND :max_seconds)
 AND ((v.provider='youtube' AND v.external_id COLLATE "C" ~ :youtube_pattern)
   OR (v.provider='vimeo' AND v.external_id COLLATE "C" ~ :vimeo_pattern)))
"""

_DETAIL = text(
    _VISIBLE
    + """,
selected AS (
    SELECT k.id, k.order_no, k.title_en, k.summary_en, k.est_minutes
    FROM visible_chapters c JOIN visible_links k ON k.chapter_id=c.id
    WHERE k.id=:concept_id
    ORDER BY c.order_no, c.id, k.order_no LIMIT 1
)
SELECT k.id, k.order_no, k.title_en, k.summary_en, k.est_minutes,
    (SELECT jsonb_build_object('provider',v.provider,'external_id',v.external_id,
                               'duration_s',v.duration_s)
     FROM concept_videos v WHERE v.concept_id=k.id AND v.status='published'
       AND """
    + READY_SQL
    + """) AS video,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('order_no',p.order_no,'text',p.text_en)
                               ORDER BY p.order_no, p.id)
              FROM concept_key_points p WHERE p.concept_id=k.id), '[]') AS key_points,
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id',q.id,'order_no',q.order_no,'prompt',q.prompt_en,
        'options',COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id',o.id,'order_no',o.order_no,'text',o.text_en) ORDER BY o.order_no,o.id)
            FROM question_options o WHERE o.question_id=q.id), '[]')
        ) ORDER BY q.order_no,q.id)
        FROM questions q WHERE q.concept_id=k.id AND q.status='published'), '[]') AS questions
FROM selected k
"""
)

_MISSING = "The requested resource was not found."


async def chapter_lessons(database: Database, user_id: UUID, chapter_id: UUID) -> ChapterLessons:
    async with database.request(user_id) as ctx:
        scope = await require_learner(ctx)
        rows = (
            (
                await ctx.session.execute(
                    _CHAPTER, {**asdict(scope), **catalog_params(), "chapter_id": chapter_id}
                )
            )
            .mappings()
            .all()
        )
        if not rows:
            raise NotFoundError(_MISSING)
        return ChapterLessons(
            chapter=ChapterRef(id=chapter_id, order_no=rows[0]["chapter_order"]),
            concepts=[
                LessonSummary(
                    id=r["id"],
                    order_no=r["order_no"],
                    title_en=r["title_en"],
                    est_minutes=r["est_minutes"],
                )
                for r in rows
                if r["id"] is not None
            ],
        )


async def lesson_detail(database: Database, user_id: UUID, concept_id: UUID) -> LearnerLesson:
    async with database.request(user_id) as ctx:
        scope = await require_learner(ctx)
        params = {
            **asdict(scope),
            **catalog_params(),
            "concept_id": concept_id,
            **MEDIA_PARAMS,
        }
        row = (await ctx.session.execute(_DETAIL, params)).mappings().one_or_none()
        if row is None:
            raise NotFoundError(_MISSING)
        return LearnerLesson.model_validate(row)
