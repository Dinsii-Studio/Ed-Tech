from datetime import UTC, datetime

from app.core.config import Settings
from app.schemas.health import HealthChecks, HealthResponse


class HealthService:
    """Builds health information without performing network calls."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def get_health(self) -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=self._settings.app_name,
            version=self._settings.app_version,
            environment=self._settings.environment,
            timestamp=datetime.now(UTC),
            checks=HealthChecks(
                api="ok",
                supabase_configuration=(
                    "configured" if self._settings.supabase_configured else "not_configured"
                ),
            ),
        )
