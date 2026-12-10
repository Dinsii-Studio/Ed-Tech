from collections.abc import Awaitable
from datetime import date
from typing import TypeVar
from uuid import UUID

from app.core.errors import AppError
from app.db.errors import DataAccessError, DataAccessNotConfiguredError
from app.db.models import AttendanceSummaryRecord, MembershipAccessRecord, MembershipRole
from app.db.protocols import DataRepository
from app.schemas.attendance import (
    AttendanceSummaryResponse,
    BatchResponse,
    OrganizationResponse,
)

T = TypeVar("T")

ATTENDANCE_READ_ROLES: frozenset[MembershipRole] = frozenset({"owner", "admin", "teacher", "staff"})


class AttendanceService:
    """Apply organization authorization before user-scoped data access."""

    def __init__(self, repository: DataRepository) -> None:
        self._repository = repository

    async def list_organizations(
        self,
        *,
        user_id: str,
        access_token: str,
    ) -> list[OrganizationResponse]:
        memberships = await self._execute(
            self._repository.list_memberships(
                user_id=user_id,
                access_token=access_token,
            )
        )
        return [
            OrganizationResponse(
                id=membership.organization_id,
                name=membership.organization_name,
                role=membership.role,
            )
            for membership in memberships
        ]

    async def list_batches(
        self,
        *,
        user_id: str,
        organization_id: UUID,
        access_token: str,
    ) -> list[BatchResponse]:
        await self._require_membership(
            user_id=user_id,
            organization_id=organization_id,
            access_token=access_token,
        )

        batches = await self._execute(
            self._repository.list_batches(
                organization_id=organization_id,
                access_token=access_token,
            )
        )
        return [
            BatchResponse(
                id=batch.id,
                organization_id=batch.organization_id,
                name=batch.name,
                code=batch.code,
            )
            for batch in batches
        ]

    async def get_attendance_summary(
        self,
        *,
        user_id: str,
        organization_id: UUID,
        batch_id: UUID,
        date_from: date | None,
        date_to: date | None,
        access_token: str,
    ) -> AttendanceSummaryResponse:
        if date_from is not None and date_to is not None and date_from > date_to:
            raise AppError(
                "invalid_date_range",
                "date_from must be on or before date_to.",
                status_code=422,
            )

        await self._require_membership(
            user_id=user_id,
            organization_id=organization_id,
            access_token=access_token,
        )

        batch = await self._execute(
            self._repository.get_batch(
                organization_id=organization_id,
                batch_id=batch_id,
                access_token=access_token,
            )
        )
        if batch is None:
            raise AppError(
                "batch_not_found",
                "The requested batch was not found in this organization.",
                status_code=404,
            )

        summary = await self._execute(
            self._repository.get_attendance_summary(
                organization_id=organization_id,
                batch_id=batch_id,
                date_from=date_from,
                date_to=date_to,
                access_token=access_token,
            )
        )

        return AttendanceSummaryResponse(
            organization_id=organization_id,
            batch_id=batch_id,
            date_from=date_from,
            date_to=date_to,
            total_sessions=summary.total_sessions,
            total_attendance_records=summary.total_attendance_records,
            present_count=summary.present_count,
            absent_count=summary.absent_count,
            late_count=summary.late_count,
            excused_count=summary.excused_count,
            attendance_percentage=calculate_attendance_percentage(summary),
        )

    async def _require_membership(
        self,
        *,
        user_id: str,
        organization_id: UUID,
        access_token: str,
    ) -> MembershipAccessRecord:
        membership = await self._execute(
            self._repository.get_membership(
                user_id=user_id,
                organization_id=organization_id,
                access_token=access_token,
            )
        )
        if membership is None or membership.role not in ATTENDANCE_READ_ROLES:
            raise AppError(
                "organization_access_denied",
                "You do not have permission to access this organization.",
                status_code=403,
            )
        return membership

    async def _execute(self, operation: Awaitable[T]) -> T:
        try:
            return await operation
        except DataAccessNotConfiguredError as exc:
            raise AppError(
                "data_unavailable",
                "Database access is not configured on this server.",
                status_code=503,
            ) from exc
        except DataAccessError as exc:
            raise AppError(
                "data_unavailable",
                "Database access is temporarily unavailable.",
                status_code=503,
            ) from exc


def calculate_attendance_percentage(summary: AttendanceSummaryRecord) -> float:
    """Calculate attendance excluding excused and unmarked from the denominator."""
    denominator = summary.present_count + summary.absent_count + summary.late_count
    if denominator == 0:
        return 0.0
    return round(
        (summary.present_count + summary.late_count) * 100.0 / denominator,
        2,
    )
