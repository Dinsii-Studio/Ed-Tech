"""Read-only student lessons."""

from uuid import UUID

from fastapi import APIRouter, Depends

from app.api.deps import get_database, get_user_id
from app.db.session import Database
from app.domain.curriculum.learner import chapter_lessons, lesson_detail
from app.schemas.learn import ChapterLessons, LearnerError, LearnerLesson

router = APIRouter(
    prefix="/learn",
    responses={
        status: {"model": LearnerError} for status in (401, 403, 404, 405, 413, 422, 500, 503)
    },
)


@router.get("/chapters/{chapter_id}/concepts")
async def list_chapter_concepts(
    chapter_id: UUID,
    user_id: UUID = Depends(get_user_id),
    database: Database = Depends(get_database),
) -> ChapterLessons:
    return await chapter_lessons(database, user_id, chapter_id)


@router.get("/concepts/{concept_id}")
async def get_lesson(
    concept_id: UUID,
    user_id: UUID = Depends(get_user_id),
    database: Database = Depends(get_database),
) -> LearnerLesson:
    return await lesson_detail(database, user_id, concept_id)
