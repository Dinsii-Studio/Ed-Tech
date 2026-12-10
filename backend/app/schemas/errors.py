from typing import Any

from pydantic import BaseModel, Field


class ErrorDetail(BaseModel):
    """Machine-readable error information returned by the API."""

    code: str = Field(examples=["not_found"])
    message: str = Field(examples=["The requested resource was not found."])
    details: list[dict[str, Any]] | None = None


class ErrorResponse(BaseModel):
    """Consistent envelope used for every API error."""

    error: ErrorDetail
