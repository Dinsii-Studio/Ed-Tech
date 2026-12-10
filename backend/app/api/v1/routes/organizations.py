from fastapi import APIRouter, Depends

from app.api.deps import get_access_token, get_attendance_service, get_current_user
from app.schemas.attendance import OrganizationResponse
from app.schemas.auth import AuthenticatedUser
from app.schemas.errors import ErrorResponse
from app.services.attendance import AttendanceService

router = APIRouter(prefix="/organizations")


@router.get(
    "",
    response_model=list[OrganizationResponse],
    summary="List accessible organizations",
    description=(
        "Returns the organizations in which the authenticated user has a "
        "membership. Authorization is enforced by organization membership records."
    ),
    responses={
        401: {"model": ErrorResponse, "description": "Authentication required."},
        503: {
            "model": ErrorResponse,
            "description": "Authentication or database access unavailable.",
        },
    },
)
async def list_organizations(
    current_user: AuthenticatedUser = Depends(get_current_user),
    access_token: str = Depends(get_access_token),
    service: AttendanceService = Depends(get_attendance_service),
) -> list[OrganizationResponse]:
    return await service.list_organizations(
        user_id=current_user.id,
        access_token=access_token,
    )
