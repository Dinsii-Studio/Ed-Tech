from dataclasses import dataclass, field
from datetime import date
from uuid import UUID

from app.db.errors import DataAccessError, DataAccessNotConfiguredError
from app.db.models import (
    AttendanceSummaryRecord,
    BatchRecord,
    MembershipAccessRecord,
    OrganizationMembershipRecord,
)


@dataclass
class FakeDataRepository:
    """In-memory repository for API and service tests."""

    memberships_by_user: dict[str, list[OrganizationMembershipRecord]] = field(default_factory=dict)
    batches_by_organization: dict[UUID, list[BatchRecord]] = field(default_factory=dict)
    summary: AttendanceSummaryRecord = field(
        default_factory=lambda: AttendanceSummaryRecord(
            total_sessions=0,
            total_attendance_records=0,
            present_count=0,
            absent_count=0,
            late_count=0,
            excused_count=0,
        )
    )
    error: DataAccessError | None = None
    configured: bool = True
    access_tokens: list[str] = field(default_factory=list)
    closed: bool = False

    @property
    def is_configured(self) -> bool:
        return self.configured

    async def list_memberships(
        self,
        *,
        user_id: str,
        access_token: str,
    ) -> list[OrganizationMembershipRecord]:
        self._before_request(access_token)
        return list(self.memberships_by_user.get(user_id, []))

    async def get_membership(
        self,
        *,
        user_id: str,
        organization_id: UUID,
        access_token: str,
    ) -> MembershipAccessRecord | None:
        self._before_request(access_token)
        for membership in self.memberships_by_user.get(user_id, []):
            if membership.organization_id == organization_id:
                return MembershipAccessRecord(
                    organization_id=membership.organization_id,
                    role=membership.role,
                )
        return None

    async def list_batches(
        self,
        *,
        organization_id: UUID,
        access_token: str,
    ) -> list[BatchRecord]:
        self._before_request(access_token)
        return list(self.batches_by_organization.get(organization_id, []))

    async def get_batch(
        self,
        *,
        organization_id: UUID,
        batch_id: UUID,
        access_token: str,
    ) -> BatchRecord | None:
        self._before_request(access_token)
        for batch in self.batches_by_organization.get(organization_id, []):
            if batch.id == batch_id:
                return batch
        return None

    async def get_attendance_summary(
        self,
        *,
        organization_id: UUID,
        batch_id: UUID,
        date_from: date | None,
        date_to: date | None,
        access_token: str,
    ) -> AttendanceSummaryRecord:
        self._before_request(access_token)
        return self.summary

    async def aclose(self) -> None:
        self.closed = True

    def _before_request(self, access_token: str) -> None:
        self.access_tokens.append(access_token)
        if not self.configured:
            raise DataAccessNotConfiguredError("Data access is not configured.")
        if self.error is not None:
            raise self.error
