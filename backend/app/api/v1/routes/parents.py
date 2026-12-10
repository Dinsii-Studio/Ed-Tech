from uuid import UUID

from fastapi import APIRouter, Depends

from app.api.deps import get_identity_service, get_user_id
from app.domain.identity.service import IdentityService
from app.schemas.errors import ErrorResponse
from app.schemas.identity import ChildrenResponse, ChildSummaryResponse

router = APIRouter()


@router.get(
    "/parents/children",
    response_model=ChildrenResponse,
    summary="List the caller's linked children",
    description=(
        "Parent only. Returns children with an active guardian link to the caller. "
        "Child creation (POST /parents/children) is not available in this milestone: "
        "it requires the Supabase Auth admin API (Manual §9.4)."
    ),
    responses={
        401: {"model": ErrorResponse, "description": "Authentication required."},
        403: {"model": ErrorResponse, "description": "Not a parent, or no profile."},
        503: {"model": ErrorResponse, "description": "Database not configured."},
    },
)
async def list_children(
    user_id: UUID = Depends(get_user_id),
    service: IdentityService = Depends(get_identity_service),
) -> ChildrenResponse:
    children = await service.list_children(user_id)
    return ChildrenResponse(
        children=[ChildSummaryResponse.model_validate(child.__dict__) for child in children]
    )
