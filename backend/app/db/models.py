from dataclasses import dataclass
from typing import Literal, get_args
from uuid import UUID

MembershipRole = Literal["owner", "admin", "teacher", "staff", "student", "parent"]
AttendanceStatus = Literal["present", "absent", "late", "excused"]

MEMBERSHIP_ROLES: frozenset[str] = frozenset(get_args(MembershipRole))
ATTENDANCE_STATUSES: frozenset[str] = frozenset(get_args(AttendanceStatus))


@dataclass(frozen=True)
class OrganizationMembershipRecord:
    organization_id: UUID
    organization_name: str
    role: MembershipRole


@dataclass(frozen=True)
class MembershipAccessRecord:
    organization_id: UUID
    role: MembershipRole


@dataclass(frozen=True)
class BatchRecord:
    id: UUID
    organization_id: UUID
    name: str
    code: str


@dataclass(frozen=True)
class AttendanceSummaryRecord:
    total_sessions: int
    total_attendance_records: int
    present_count: int
    absent_count: int
    late_count: int
    excused_count: int
