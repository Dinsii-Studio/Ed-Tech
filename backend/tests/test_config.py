import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_cors_wildcard_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, cors_origins=["*"])


def test_cors_origins_accept_comma_separated_string() -> None:
    settings = Settings(
        _env_file=None,
        cors_origins="http://localhost:3000, https://studio.example.com/",
    )

    assert settings.cors_origins == [
        "http://localhost:3000",
        "https://studio.example.com",
    ]


def test_cors_origins_are_read_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "DINSII_CORS_ORIGINS",
        "https://studio.example.com,https://admin.example.com",
    )

    settings = Settings(_env_file=None)

    assert settings.cors_origins == [
        "https://studio.example.com",
        "https://admin.example.com",
    ]


def test_blank_supabase_values_are_not_configured() -> None:
    settings = Settings(
        _env_file=None,
        supabase_url="",
        supabase_anon_key="",
        supabase_service_role_key="",
        supabase_jwt_issuer="",
        supabase_jwks_url="",
    )

    assert settings.supabase_configured is False
    assert settings.jwt_configured is False


def test_standard_supabase_endpoints_are_derived() -> None:
    settings = Settings(
        _env_file=None,
        supabase_url="https://test-project.supabase.co/",
    )

    assert settings.resolved_jwt_issuer == ("https://test-project.supabase.co/auth/v1")
    assert settings.resolved_jwks_url == (
        "https://test-project.supabase.co/auth/v1/.well-known/jwks.json"
    )
    assert settings.resolved_rest_url == ("https://test-project.supabase.co/rest/v1")
    assert settings.jwt_configured is True
    assert settings.supabase_configured is False
    assert settings.database_configured is False


def test_database_configuration_requires_url_and_anon_key() -> None:
    assert (
        Settings(
            _env_file=None,
            supabase_url="https://project-example.supabase.co",
        ).database_configured
        is False
    )
    assert (
        Settings(
            _env_file=None,
            supabase_anon_key="anon-key-placeholder",
        ).database_configured
        is False
    )
    assert (
        Settings(
            _env_file=None,
            supabase_url="https://project-example.supabase.co",
            supabase_anon_key="anon-key-placeholder",
        ).database_configured
        is True
    )


def test_service_role_key_does_not_enable_database_access() -> None:
    settings = Settings(
        _env_file=None,
        supabase_url="https://project-example.supabase.co",
        supabase_service_role_key="service-role-key-placeholder",
    )

    assert settings.database_configured is False
    assert settings.resolved_rest_url == ("https://project-example.supabase.co/rest/v1")


def test_explicit_supabase_auth_endpoints_override_derived_values() -> None:
    settings = Settings(
        _env_file=None,
        supabase_url="https://test-project.supabase.co",
        supabase_jwt_issuer="https://auth.example.com/auth/v1",
        supabase_jwks_url="https://auth.example.com/jwks.json",
    )

    assert settings.resolved_jwt_issuer == "https://auth.example.com/auth/v1"
    assert settings.resolved_jwks_url == "https://auth.example.com/jwks.json"


def test_jwt_algorithms_are_parsed_and_normalized() -> None:
    settings = Settings(
        _env_file=None,
        supabase_jwt_algorithms="es256, RS256",
    )

    assert settings.supabase_jwt_algorithms == ["ES256", "RS256"]


@pytest.mark.parametrize("algorithm", ["HS256", "none"])
def test_symmetric_or_none_jwt_algorithms_are_rejected(algorithm: str) -> None:
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            supabase_jwt_algorithms=[algorithm],
        )


def test_blank_jwt_audience_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            supabase_jwt_audience="",
        )
