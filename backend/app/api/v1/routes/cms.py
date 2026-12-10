import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import get_cms_service, get_user_id
from app.domain.cms.service import CmsConcept, CmsService
from app.schemas.cms import (
    CmsConceptPageResponse,
    CmsConceptResponse,
    ContentStatus,
    PlacementResponse,
    TransitionRequest,
    TransitionResponse,
)
from app.schemas.errors import ErrorResponse

router = APIRouter(prefix="/cms")

_REQUEST_ID = re.compile(r"[A-Za-z0-9._:-]{1,128}")

_ERRORS: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Authentication required."},
    403: {"model": ErrorResponse, "description": "Not content staff, or not a publisher."},
    503: {"model": ErrorResponse, "description": "Database not configured."},
}


def _concept(item: CmsConcept) -> CmsConceptResponse:
    return CmsConceptResponse(
        id=item.id,
        code=item.code,
        difficulty=item.difficulty,
        est_minutes=item.est_minutes,
        status=item.status,
        organization_id=item.organization_id,
        updated_at=item.updated_at,
        placements=[PlacementResponse.model_validate(p.__dict__) for p in item.placements],
        prerequisite_ids=list(item.prerequisite_ids),
    )


@router.get(
    "/concepts",
    response_model=CmsConceptPageResponse,
    summary="All concepts, any status (content staff)",
    description=(
        "Keyset pagination ordered by `code`: pass the previous page's `next_cursor` "
        "as `after`. Includes chapter placements and prerequisite ids for the "
        "curriculum graph. Titles are not available until the translation tables "
        "are approved and migrated."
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
    response_model=CmsConceptResponse,
    summary="One concept, any status (content staff)",
    responses={**_ERRORS, 404: {"model": ErrorResponse, "description": "Concept not found."}},
)
async def get_concept(
    concept_id: UUID,
    user_id: UUID = Depends(get_user_id),
    service: CmsService = Depends(get_cms_service),
) -> CmsConceptResponse:
    return _concept(await service.get_concept(user_id, concept_id))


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
        "milestone."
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
    raw_request_id = request.headers.get("x-request-id")
    request_id = (
        raw_request_id if raw_request_id and _REQUEST_ID.fullmatch(raw_request_id) else None
    )
    result = await service.transition_concept(
        user_id, content_id, body.action, note=body.note, request_id=request_id
    )
    return TransitionResponse(
        concept_id=result.concept_id,
        action=result.action,
        from_status=result.from_status,
        to_status=result.to_status,
        updated_at=result.updated_at,
    )
