from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_access_token, get_attendance_service, get_current_user
from app.schemas.attendance import BatchResponse
from app.schemas.auth import AuthenticatedUser
from app.schemas.errors import ErrorResponse
from app.services.attendance import AttendanceService

router = APIRouter(prefix="/batches")


@router.get(
    "",
    response_model=list[BatchResponse],
    summary="List organization batches",
    description=(
        "Returns batches for one organization. The authenticated user must have "
        "an owner, admin, teacher, or staff role in that organization."
    ),
    responses={
        401: {"model": ErrorResponse, "description": "Authentication required."},
        403: {"model": ErrorResponse, "description": "Organization access denied."},
        422: {"model": ErrorResponse, "description": "Invalid organization ID."},
        503: {
            "model": ErrorResponse,
            "description": "Authentication or database access unavailable.",
        },
    },
)
async def list_batches(
    organization_id: UUID = Query(
        ...,
        description="Organization whose batches should be listed.",
    ),
    current_user: AuthenticatedUser = Depends(get_current_user),
    access_token: str = Depends(get_access_token),
    service: AttendanceService = Depends(get_attendance_service),
) -> list[BatchResponse]:
    return await service.list_batches(
        user_id=current_user.id,
        organization_id=organization_id,
        access_token=access_token,
    )
