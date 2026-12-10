from typing import Any

from pydantic import BaseModel, ConfigDict, Field, StrictBool


class SupabaseTokenClaims(BaseModel):
    """Verified claims from a Supabase access token.

    Only claims needed by the application are modeled. User-editable metadata
    is intentionally ignored.
    """

    model_config = ConfigDict(extra="ignore", frozen=True)

    sub: str = Field(min_length=1, description="Supabase user ID")
    iss: str
    aud: str | list[str]
    exp: int
    iat: int
    email: str | None = None
    app_metadata: dict[str, Any] = Field(default_factory=dict)
    session_id: str | None = None
    aal: str | None = None
    # Supabase sets this on every access token: true for anonymous sign-ins.
    # Required and strict: a missing claim, null or anything but a JSON boolean
    # makes the claims invalid (401), so only an explicit false is "not anonymous".
    is_anonymous: StrictBool


class AuthenticatedUser(BaseModel):
    """Typed identity produced from a verified access token."""

    model_config = ConfigDict(frozen=True)

    id: str
    email: str | None = None
    app_metadata: dict[str, Any] = Field(default_factory=dict)
    claims: SupabaseTokenClaims


class CurrentUserResponse(BaseModel):
    """Minimal authenticated-user response for `GET /api/v1/me`."""

    id: str = Field(examples=["00000000-0000-0000-0000-000000000000"])
    email: str | None = Field(default=None, examples=["user@example.com"])
