from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_access_token, get_attendance_service, get_current_user
from app.schemas.attendance import AttendanceSummaryResponse
from app.schemas.auth import AuthenticatedUser
from app.schemas.errors import ErrorResponse
from app.services.attendance import AttendanceService

router = APIRouter(prefix="/attendance")


@router.get(
    "/summary",
    response_model=AttendanceSummaryResponse,
    summary="Get batch attendance summary",
    description=(
        "Returns attendance counts for one batch. Only present, absent, and late "
        "records contribute to the attendance percentage; excused records are "
        "reported separately. Students without a record are unmarked, not absent, "
        "and do not affect the percentage denominator. The endpoint reads through "
        "the user's token so database RLS remains an independent authorization "
        "boundary."
    ),
    responses={
        401: {"model": ErrorResponse, "description": "Authentication required."},
        403: {"model": ErrorResponse, "description": "Organization access denied."},
        404: {"model": ErrorResponse, "description": "Batch not found."},
        422: {
            "model": ErrorResponse,
            "description": "Invalid organization, batch, or date range.",
        },
        503: {
            "model": ErrorResponse,
            "description": "Authentication or database access unavailable.",
        },
    },
)
async def get_attendance_summary(
    organization_id: UUID = Query(
        ...,
        description="Organization that owns the batch.",
    ),
    batch_id: UUID = Query(..., description="Batch to summarize."),
    date_from: date | None = Query(
        None,
        description="Optional inclusive lower bound for session dates.",
    ),
    date_to: date | None = Query(
        None,
        description="Optional inclusive upper bound for session dates.",
    ),
    current_user: AuthenticatedUser = Depends(get_current_user),
    access_token: str = Depends(get_access_token),
    service: AttendanceService = Depends(get_attendance_service),
) -> AttendanceSummaryResponse:
    return await service.get_attendance_summary(
        user_id=current_user.id,
        organization_id=organization_id,
        batch_id=batch_id,
        date_from=date_from,
        date_to=date_to,
        access_token=access_token,
    )
