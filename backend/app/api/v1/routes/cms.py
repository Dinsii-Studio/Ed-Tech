import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import get_cms_service, get_user_id
from app.domain.cms.service import CmsConcept, CmsConceptDetail, CmsService
from app.schemas.cms import (
    CmsConceptDetailResponse,
    CmsConceptPageResponse,
    CmsConceptResponse,
    ContentStatus,
    KeyPointResponse,
    OptionResponse,
    PlacementResponse,
    QuestionResponse,
    StaffListResponse,
    StaffMemberResponse,
    StudentPageResponse,
    StudentSummaryResponse,
    TransitionRequest,
    TransitionResponse,
    VideoResponse,
)
from app.schemas.errors import ErrorResponse

router = APIRouter(prefix="/cms")

_REQUEST_ID = re.compile(r"[A-Za-z0-9._:-]{1,128}")

_ERRORS: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Authentication required."},
    403: {"model": ErrorResponse, "description": "Not content staff, or not a publisher."},
    503: {"model": ErrorResponse, "description": "Database not configured."},
}


def _request_id(request: Request) -> str | None:
    raw = request.headers.get("x-request-id")
    return raw if raw and _REQUEST_ID.fullmatch(raw) else None


def _concept(item: CmsConcept) -> CmsConceptResponse:
    return CmsConceptResponse(
        id=item.id,
        code=item.code,
        title_en=item.title_en,
        difficulty=item.difficulty,
        est_minutes=item.est_minutes,
        status=item.status,
        organization_id=item.organization_id,
        updated_at=item.updated_at,
        placements=[PlacementResponse.model_validate(p.__dict__) for p in item.placements],
        prerequisite_ids=list(item.prerequisite_ids),
    )


def _detail(detail: CmsConceptDetail) -> CmsConceptDetailResponse:
    lesson = detail.lesson
    video = lesson.video
    return CmsConceptDetailResponse(
        **_concept(detail.concept).model_dump(),
        summary_en=detail.concept.summary_en,
        video=(
            VideoResponse(
                provider=video.provider,  # validated against the Literal; CHECK in 005
                external_id=video.external_id,
                duration_s=video.duration_s,
            )
            if video is not None
            else None
        ),
        key_points=[KeyPointResponse(order_no=k.order_no, text=k.text) for k in lesson.key_points],
        questions=[
            QuestionResponse(
                id=q.id,
                order_no=q.order_no,
                prompt=q.prompt,
                explanation=q.explanation,
                options=[
                    OptionResponse(
                        id=o.id, order_no=o.order_no, text=o.text, is_correct=o.is_correct
                    )
                    for o in q.options
                ],
            )
            for q in lesson.questions
        ],
    )


@router.get(
    "/concepts",
    response_model=CmsConceptPageResponse,
    summary="All concepts, any status (content staff)",
    description=(
        "Keyset pagination ordered by `code`: pass the previous page's `next_cursor` "
        "as `after`. Includes chapter placements and prerequisite ids for the "
        "curriculum graph. `title_en` is null until a title is written; lesson content "
        "is on `GET /cms/concepts/{id}`."
    ),
    responses=_ERRORS,
)
async def list_concepts(
    status: ContentStatus | None = Query(default=None),
    after: str | None = Query(default=None, min_length=1, max_length=64),
    limit: int = Query(default=50, ge=1, le=100),
    user_id: UUID = Depends(get_user_id),
    service: CmsService = Depends(get_cms_service),
) -> CmsConceptPageResponse:
    page = await service.list_concepts(user_id, status=status, after=after, limit=limit)
    return CmsConceptPageResponse(
        items=[_concept(item) for item in page.items], next_cursor=page.next_cursor
    )


@router.get(
    "/concepts/{concept_id}",
    response_model=CmsConceptDetailResponse,
    summary="One concept with its lesson content, any status (content staff)",
    description=(
        "Adds `title_en`, `summary_en`, `video`, `key_points` and `questions` (with "
        "options and the answer key `is_correct`) for the CMS preview. Archived videos "
        "and questions are left out."
    ),
    responses={**_ERRORS, 404: {"model": ErrorResponse, "description": "Concept not found."}},
)
async def get_concept(
    concept_id: UUID,
    user_id: UUID = Depends(get_user_id),
    service: CmsService = Depends(get_cms_service),
) -> CmsConceptDetailResponse:
    return _detail(await service.get_concept(user_id, concept_id))


@router.post(
    "/content/{content_type}/{content_id}/transitions",
    response_model=TransitionResponse,
    summary="Move content through the review workflow",
    description=(
        "Actions: `submit` (draft → in_review, any content staff), `approve` "
        "(in_review → approved), `reject` (in_review/approved → draft, note required), "
        "`publish` (approved → published), `archive` (published → archived), "
        "`restore` (archived → draft). All but `submit` need content_publisher or "
        "super_admin. The submitter cannot approve their own submission. Each "
        "transition writes an audit_log row. Only `concepts` is supported in this "
        "milestone. `submit` needs a chapter link; `publish` also needs a title, one "
        "video, 3–8 key points and at least 5 questions with exactly one correct option "
        "each (422 `completeness_failed`, one `details` entry per failed check), and "
        "publishes the concept's video and questions with it."
    ),
    responses={
        **_ERRORS,
        404: {"model": ErrorResponse, "description": "Content not found."},
        409: {"model": ErrorResponse, "description": "Not in a state this action starts from."},
        422: {"model": ErrorResponse, "description": "Invalid body or failed checks."},
    },
)
async def transition_content(
    content_type: Literal["concepts"],
    content_id: UUID,
    body: TransitionRequest,
    request: Request,
    user_id: UUID = Depends(get_user_id),
    service: CmsService = Depends(get_cms_service),
) -> TransitionResponse:
    result = await service.transition_concept(
        user_id, content_id, body.action, note=body.note, request_id=_request_id(request)
    )
    return TransitionResponse(
        concept_id=result.concept_id,
        action=result.action,
        from_status=result.from_status,
        to_status=result.to_status,
        updated_at=result.updated_at,
    )


_PEOPLE_ERRORS: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Authentication required."},
    403: {"model": ErrorResponse, "description": "Not a super admin."},
    503: {"model": ErrorResponse, "description": "Database not configured."},
}


@router.get(
    "/staff",
    response_model=StaffListResponse,
    summary="Staff accounts and their roles (super_admin)",
    description=(
        "Every profile holding a staff role (super_admin, org_admin, mentor, "
        "content_editor, content_publisher), with those roles. Read only. No email "
        "or phone number is returned. 403 for everyone except super_admin."
    ),
    responses=_PEOPLE_ERRORS,
)
async def list_staff(
    user_id: UUID = Depends(get_user_id),
    service: CmsService = Depends(get_cms_service),
) -> StaffListResponse:
    staff = await service.list_staff(user_id)
    return StaffListResponse(
        items=[
            StaffMemberResponse(
                id=m.id, full_name=m.full_name, roles=list(m.roles), created_at=m.created_at
            )
            for m in staff
        ]
    )


@router.get(
    "/students",
    response_model=StudentPageResponse,
    summary="All students, minimal fields (super_admin)",
    description=(
        "Keyset pagination ordered by `created_at`, then `id`: pass the previous "
        "page's `next_cursor` as `after`. Only `id`, `display_name`, `board`, `grade`, "
        "`status` and `created_at` are returned. Every call writes an audit_log row "
        "(`students.list`). 403 for everyone except super_admin."
    ),
    responses=_PEOPLE_ERRORS,
)
async def list_students(
    request: Request,
    after: UUID | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    user_id: UUID = Depends(get_user_id),
    service: CmsService = Depends(get_cms_service),
) -> StudentPageResponse:
    page = await service.list_students(
        user_id, after=after, limit=limit, request_id=_request_id(request)
    )
    return StudentPageResponse(
        items=[StudentSummaryResponse.model_validate(item.__dict__) for item in page.items],
        next_cursor=page.next_cursor,
    )
