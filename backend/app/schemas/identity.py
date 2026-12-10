"""Hand-written response and request schemas (Manual §9.2: never ORM rows)."""

from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.auth import CurrentUserResponse


class RoleGrantResponse(BaseModel):
    role: str
    organization_id: UUID


class ChildSummaryResponse(BaseModel):
    student_id: UUID
    display_name: str
    username: str
    status: str
    grade: int | None = None
    board: str | None = None
    relation: str
    is_primary: bool


class MeChildResponse(BaseModel):
    """Blueprint §13.1 GET /me children item."""

    student_id: UUID
    display_name: str
    status: str


class MeResponse(CurrentUserResponse):
    """GET /api/v1/me.

    ``id`` and ``email`` come from the verified token, as before. The remaining
    fields (Blueprint §13.1) are present only when the database is configured.
    """

    user_id: UUID | None = None
    profile_exists: bool | None = None
    full_name: str | None = None
    roles: list[RoleGrantResponse] | None = None
    children: list[MeChildResponse] | None = None


class BootstrapRequest(BaseModel):
    """POST /api/v1/me/bootstrap.

    ``full_name`` is required by profiles.full_name (Blueprint §10.6: 1 to 120
    characters). The email is taken from the verified token, never the body.
    """

    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=1, max_length=120)

    @field_validator("full_name")
    @classmethod
    def strip_and_reject_markup(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("full_name must not be blank")
        if "<" in cleaned or ">" in cleaned:
            # Blueprint §14.6: no HTML in text fields.
            raise ValueError("full_name must not contain markup")
        return cleaned


class BootstrapResponse(BaseModel):
    user_id: UUID
    created: bool
    roles: list[RoleGrantResponse]


class ChildrenResponse(BaseModel):
    children: list[ChildSummaryResponse]
