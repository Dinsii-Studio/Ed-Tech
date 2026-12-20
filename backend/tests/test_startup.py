from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app as default_app
from app.main import create_app


def test_application_starts_and_builds_the_openapi_schema(test_settings: Settings) -> None:
    application = create_app(test_settings)
    assert application.state.settings is test_settings

    with TestClient(application) as client:
        assert client.get("/api/v1/health").status_code == 200

    # The schema is still generated outside development; only its route is not
    # served there (tests/test_request_limits_and_docs.py).
    openapi = application.openapi()
    assert "/api/v1/health" in openapi["paths"]
    assert "/api/v1/me" in openapi["paths"]
    assert "/api/v1/organizations" in openapi["paths"]
    assert "/api/v1/batches" in openapi["paths"]
    assert "/api/v1/attendance/summary" in openapi["paths"]
    assert "SupabaseBearer" in openapi["components"]["securitySchemes"]


def test_default_application_is_importable_and_startable() -> None:
    assert default_app.title
    # The default app reads the process environment and .env: docs are served
    # only when that resolves to development.
    expected = 200 if default_app.state.settings.api_docs_enabled else 404

    with TestClient(default_app) as client:
        response = client.get("/openapi.json")

    assert response.status_code == expected
