from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app as default_app
from app.main import create_app


def test_application_starts_and_serves_openapi(test_settings: Settings) -> None:
    application = create_app(test_settings)
    assert application.state.settings is test_settings

    with TestClient(application) as client:
        response = client.get("/openapi.json")

    assert response.status_code == 200
    openapi = response.json()
    assert "/api/v1/health" in openapi["paths"]
    assert "/api/v1/me" in openapi["paths"]
    assert "/api/v1/organizations" in openapi["paths"]
    assert "/api/v1/batches" in openapi["paths"]
    assert "/api/v1/attendance/summary" in openapi["paths"]
    assert "SupabaseBearer" in openapi["components"]["securitySchemes"]


def test_default_application_is_importable_and_startable() -> None:
    assert default_app.title

    with TestClient(default_app) as client:
        response = client.get("/openapi.json")

    assert response.status_code == 200
