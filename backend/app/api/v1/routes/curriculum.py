from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_curriculum_service, get_user_id
from app.domain.curriculum.service import CurriculumService
from app.schemas.content import (
    BoardResponse,
    ChapterResponse,
    ChaptersResponse,
    ConceptSummaryResponse,
    CurriculumReferenceResponse,
    GradeResponse,
    SubjectResponse,
    SubjectsResponse,
)
from app.schemas.errors import ErrorResponse

router = APIRouter()

_ERRORS: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Authentication required."},
    403: {
        "model": ErrorResponse,
        "description": "Not permitted, or consent_required for a pending student.",
    },
    503: {"model": ErrorResponse, "description": "Database not configured."},
}


@router.get(
    "/curriculum/reference",
    response_model=CurriculumReferenceResponse,
    summary="Published boards and grades",
    responses=_ERRORS,
)
async def curriculum_reference(
    user_id: UUID = Depends(get_user_id),
    service: CurriculumService = Depends(get_curriculum_service),
) -> CurriculumReferenceResponse:
    boards, grades = await service.reference(user_id)
    return CurriculumReferenceResponse(
        boards=[BoardResponse.model_validate(board.__dict__) for board in boards],
        grades=[GradeResponse.model_validate(grade.__dict__) for grade in grades],
    )


@router.get(
    "/curriculum/subjects",
    response_model=SubjectsResponse,
    summary="Published subjects",
    responses=_ERRORS,
)
async def list_subjects(
    user_id: UUID = Depends(get_user_id),
    service: CurriculumService = Depends(get_curriculum_service),
) -> SubjectsResponse:
    subjects = await service.list_subjects(user_id)
    return SubjectsResponse(
        subjects=[SubjectResponse.model_validate(subject.__dict__) for subject in subjects]
    )


@router.get(
    "/curriculum/subjects/{subject_id}/chapters",
    response_model=ChaptersResponse,
    summary="Published chapters of a subject, with their published concepts",
    description=(
        "A student sees their own board and grade only; `board` and `grade` filters "
        "apply to parents and staff. Only published rows are returned. Chapter and "
        "concept titles are not available until the translation tables are approved "
        "and migrated."
    ),
    responses={**_ERRORS, 404: {"model": ErrorResponse, "description": "Subject not found."}},
)
async def list_chapters(
    subject_id: UUID,
    board: str | None = Query(default=None, min_length=1, max_length=32),
    grade: int | None = Query(default=None, ge=1, le=12),
    user_id: UUID = Depends(get_user_id),
    service: CurriculumService = Depends(get_curriculum_service),
) -> ChaptersResponse:
    chapters = await service.list_chapters(
        user_id, subject_id, board_code=board, grade_number=grade
    )
    return ChaptersResponse(
        subject_id=subject_id,
        chapters=[
            ChapterResponse(
                id=chapter.id,
                order_no=chapter.order_no,
                board=chapter.board,
                grade=chapter.grade,
                concepts=[
                    ConceptSummaryResponse.model_validate(concept.__dict__)
                    for concept in chapter.concepts
                ],
            )
            for chapter in chapters
        ],
    )
