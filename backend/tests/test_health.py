from datetime import datetime

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def test_health_endpoint_returns_meaningful_payload(
    client: TestClient, test_settings: Settings
) -> None:
    response = client.get(f"{test_settings.api_v1_prefix}/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == test_settings.app_name
    assert payload["version"] == test_settings.app_version
    assert payload["environment"] == "test"
    assert payload["checks"] == {
        "api": "ok",
        "supabase_configuration": "not_configured",
    }

    timestamp = datetime.fromisoformat(payload["timestamp"])
    assert timestamp.tzinfo is not None


def test_health_endpoint_does_not_expose_supabase_secrets() -> None:
    settings = Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon-key-placeholder",
        supabase_service_role_key="service-role-key-placeholder",
    )

    with TestClient(create_app(settings)) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.text
    assert "anon-key-placeholder" not in body
    assert "service-role-key-placeholder" not in body
    assert response.json()["checks"]["supabase_configuration"] == "configured"


def test_unknown_route_uses_consistent_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    payload = response.json()
    assert set(payload) == {"error"}
    assert payload["error"]["code"] == "not_found"
    assert isinstance(payload["error"]["message"], str)


def test_disallowed_method_uses_consistent_error_envelope(client: TestClient) -> None:
    response = client.post("/api/v1/health")

    assert response.status_code == 405
    assert response.json()["error"]["code"] == "method_not_allowed"


def test_cors_allows_configured_origin(client: TestClient, test_settings: Settings) -> None:
    response = client.options(
        "/api/v1/health",
        headers={
            "Origin": test_settings.cors_origins[0],
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == test_settings.cors_origins[0]


def test_cors_rejects_unlisted_origin(client: TestClient) -> None:
    response = client.options(
        "/api/v1/health",
        headers={
            "Origin": "https://not-allowed.example",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert "access-control-allow-origin" not in response.headers
