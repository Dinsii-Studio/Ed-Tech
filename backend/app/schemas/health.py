from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class HealthChecks(BaseModel):
    """Non-secret readiness facts about the running API."""

    api: Literal["ok"] = "ok"
    supabase_configuration: Literal["configured", "not_configured"] = Field(
        description="Whether Supabase credentials are present. Connectivity is not tested."
    )


class HealthResponse(BaseModel):
    """Response returned by `GET /api/v1/health`."""

    status: Literal["ok"] = "ok"
    service: str
    version: str
    environment: str
    timestamp: datetime
    checks: HealthChecks
