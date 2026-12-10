from datetime import date
from typing import Protocol
from uuid import UUID

from app.db.models import (
    AttendanceSummaryRecord,
    BatchRecord,
    MembershipAccessRecord,
    OrganizationMembershipRecord,
)


class DataRepository(Protocol):
    """User-scoped data access used by authorization and attendance services."""

    @property
    def is_configured(self) -> bool: ...

    async def list_memberships(
        self,
        *,
        user_id: str,
        access_token: str,
    ) -> list[OrganizationMembershipRecord]: ...

    async def get_membership(
        self,
        *,
        user_id: str,
        organization_id: UUID,
        access_token: str,
    ) -> MembershipAccessRecord | None: ...

    async def list_batches(
        self,
        *,
        organization_id: UUID,
        access_token: str,
    ) -> list[BatchRecord]: ...

    async def get_batch(
        self,
        *,
        organization_id: UUID,
        batch_id: UUID,
        access_token: str,
    ) -> BatchRecord | None: ...

    async def get_attendance_summary(
        self,
        *,
        organization_id: UUID,
        batch_id: UUID,
        date_from: date | None,
        date_to: date | None,
        access_token: str,
    ) -> AttendanceSummaryRecord: ...

    async def aclose(self) -> None: ...
