from datetime import date
from uuid import UUID

from pydantic import BaseModel, Field

from app.db.models import MembershipRole


class OrganizationResponse(BaseModel):
    """An organization the authenticated user can access."""

    id: UUID = Field(examples=["11111111-1111-4111-8111-111111111111"])
    name: str = Field(examples=["Dinsii Academy"])
    role: MembershipRole = Field(examples=["owner"])


class BatchResponse(BaseModel):
    """A batch in the requested organization."""

    id: UUID = Field(examples=["22222222-2222-4222-8222-222222222222"])
    organization_id: UUID = Field(examples=["11111111-1111-4111-8111-111111111111"])
    name: str = Field(examples=["Full Stack Cohort A"])
    code: str = Field(examples=["FSC-A"])


class AttendanceSummaryResponse(BaseModel):
    """Aggregated attendance for one organization batch."""

    organization_id: UUID
    batch_id: UUID
    date_from: date | None = None
    date_to: date | None = None
    total_sessions: int = Field(ge=0)
    total_attendance_records: int = Field(ge=0)
    present_count: int = Field(ge=0)
    absent_count: int = Field(ge=0)
    late_count: int = Field(ge=0)
    excused_count: int = Field(ge=0)
    attendance_percentage: float = Field(ge=0, le=100)
