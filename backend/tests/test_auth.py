import asyncio
from typing import Any

import pytest
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.testclient import TestClient

from app.api.deps import get_current_user
from app.core.config import Settings
from app.services.auth import AuthenticationConfigurationError, SupabaseAuthService
from tests.auth_helpers import (
    FakeJWKS,
    build_symmetric_token,
    create_access_token,
    generate_ec_keypair,
    generate_rsa_keypair,
)


def assert_invalid_token_response(response: Any, token: str) -> None:
    assert response.status_code == 401
    payload = response.json()
    assert set(payload) == {"error"}
    assert payload["error"]["code"] == "invalid_token"
    assert token not in response.text


def test_me_requires_authorization_header(auth_client: TestClient) -> None:
    response = auth_client.get("/api/v1/me")

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json()["error"]["code"] == "authentication_required"


@pytest.mark.parametrize(
    "authorization",
    ["Basic abc", "Bearer", "Token abc", "Bearer abc def"],
)
def test_me_rejects_malformed_bearer_headers(auth_client: TestClient, authorization: str) -> None:
    response = auth_client.get("/api/v1/me", headers={"Authorization": authorization})

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json()["error"]["code"] in {
        "authentication_required",
        "invalid_token",
    }


def test_me_rejects_malformed_token(auth_client: TestClient) -> None:
    token = "not-a-jwt"
    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert_invalid_token_response(response, token)


def test_me_rejects_expired_token(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(
        signing_key,
        auth_settings,
        key_id="test-key-1",
        issued_at_offset=-120,
        expires_in=-60,
    )

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert_invalid_token_response(response, token)


def test_me_rejects_invalid_issuer(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(
        signing_key,
        auth_settings,
        key_id="test-key-1",
        issuer="https://wrong-project.supabase.co/auth/v1",
    )

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert_invalid_token_response(response, token)


def test_me_rejects_invalid_audience(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(
        signing_key,
        auth_settings,
        key_id="test-key-1",
        audience="anon",
    )

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert_invalid_token_response(response, token)


def test_me_rejects_invalid_signature(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    different_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(
        different_key,
        auth_settings,
        key_id="test-key-1",
    )

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert_invalid_token_response(response, token)


def test_me_returns_verified_user_for_valid_token(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(
        signing_key,
        auth_settings,
        key_id="test-key-1",
        subject="user-123",
        email="person@example.com",
    )

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json() == {"id": "user-123", "email": "person@example.com"}
    assert token not in response.text
    assert "role" not in response.json()
    assert "user_metadata" not in response.text
    assert jwks_fetcher.fetch_count == 1


def test_get_current_user_returns_verified_metadata_and_claims(
    auth_settings: Settings,
    auth_service: SupabaseAuthService,
    jwks_fetcher: FakeJWKS,
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(
        signing_key,
        auth_settings,
        key_id="test-key-1",
        subject="typed-user-id",
        app_metadata={"provider": "email", "providers": ["email"]},
        extra_claims={"user_metadata": {"role": "admin"}},
    )

    user = asyncio.run(
        get_current_user(
            credentials=HTTPAuthorizationCredentials(scheme="Bearer", credentials=token),
            auth_service=auth_service,
        )
    )

    assert user.id == "typed-user-id"
    assert user.email == "user@example.com"
    assert user.app_metadata == {"provider": "email", "providers": ["email"]}
    assert user.claims.iss == auth_settings.resolved_jwt_issuer
    assert user.claims.aud == auth_settings.supabase_jwt_audience
    assert "user_metadata" not in user.claims.model_dump()


def test_me_handles_missing_optional_email(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(
        signing_key,
        auth_settings,
        key_id="test-key-1",
        email=None,
    )

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json() == {"id": "test-user-id", "email": None}


def test_me_returns_service_unavailable_when_jwks_lookup_fails(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.fail = True
    token = create_access_token(signing_key, auth_settings, key_id="test-key-1")

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "authentication_unavailable"
    assert token not in response.text
    assert jwks_fetcher.fetch_count == 1


def test_me_refreshes_jwks_for_rotated_signing_key(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    first_key = generate_ec_keypair()
    second_key = generate_ec_keypair()
    jwks_fetcher.add_key(first_key, key_id="key-1")
    first_token = create_access_token(first_key, auth_settings, key_id="key-1")

    first_response = auth_client.get(
        "/api/v1/me", headers={"Authorization": f"Bearer {first_token}"}
    )
    assert first_response.status_code == 200
    assert jwks_fetcher.fetch_count == 1

    jwks_fetcher.add_key(second_key, key_id="key-2")
    second_token = create_access_token(second_key, auth_settings, key_id="key-2")

    second_response = auth_client.get(
        "/api/v1/me", headers={"Authorization": f"Bearer {second_token}"}
    )
    assert second_response.status_code == 200
    assert jwks_fetcher.fetch_count == 2

    cached_first_response = auth_client.get(
        "/api/v1/me", headers={"Authorization": f"Bearer {first_token}"}
    )
    assert cached_first_response.status_code == 200
    assert jwks_fetcher.fetch_count == 2


def test_me_reuses_cached_jwks_for_known_key(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    token = create_access_token(signing_key, auth_settings, key_id="test-key-1")

    for _ in range(2):
        response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})
        assert response.status_code == 200

    assert jwks_fetcher.fetch_count == 1


def test_me_accepts_configured_rs256_tokens(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    signing_key = generate_rsa_keypair()
    jwks_fetcher.add_key(signing_key, key_id="rsa-key-1", algorithm="RS256")
    token = create_access_token(
        signing_key,
        auth_settings,
        key_id="rsa-key-1",
        algorithm="RS256",
    )

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json()["id"] == "test-user-id"


def test_me_rejects_symmetric_token_algorithms(
    auth_client: TestClient, auth_settings: Settings, jwks_fetcher: FakeJWKS
) -> None:
    token = build_symmetric_token(auth_settings)

    response = auth_client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    assert_invalid_token_response(response, token)
    assert jwks_fetcher.fetch_count == 0


def test_invalid_jwks_url_raises_configuration_error() -> None:
    # Test that _validate_jwks_url uses the centralized validator correctly
    settings_prod = Settings(
        _env_file=None,
        environment="production",
        supabase_url="https://test-project.supabase.co",
        supabase_jwks_url="https://valid-jwks.example.com/jwks.json",
    )
    auth_service_prod = SupabaseAuthService(settings_prod)

    # Valid HTTPS URL should pass validation in production
    try:
        auth_service_prod._validate_jwks_url("https://valid-jwks.example.com/jwks.json")
    except AuthenticationConfigurationError:
        assert False, "Valid HTTPS JWKS URL should not raise"

    # Invalid external HTTP URL should fail validation in production
    try:
        auth_service_prod._validate_jwks_url("http://external-jwks.example.com/jwks.json")
        assert False, "Invalid HTTP JWKS URL should raise"
    except AuthenticationConfigurationError:
        pass  # Expected

    # Valid loopback HTTP URL should pass validation in test environment
    settings_test = Settings(
        _env_file=None,
        environment="test",
        supabase_url="https://test-project.supabase.co",
        supabase_jwks_url="http://localhost:9999/jwks.json",
    )
    auth_service_test = SupabaseAuthService(settings_test)
    try:
        auth_service_test._validate_jwks_url(
            "http://localhost:9999/jwks.json"
        )  # Loopback HTTP allowed in test environment
    except AuthenticationConfigurationError:
        assert False, "Loopback HTTP JWKS URL should be accepted in test environment"

    # Invalid external HTTP URL should fail validation in test environment
    try:
        auth_service_test._validate_jwks_url("http://external-jwks.example.com/jwks.json")
        assert False, "Invalid HTTP JWKS URL should raise in test"
    except AuthenticationConfigurationError:
        pass  # Expected
