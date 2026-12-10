"""DINSII_DATABASE_* settings: allowlist, TLS, credentials, pool and environment rules.

Synthetic values only; .env is never read (``_env_file=None``) except from a
temporary file that the test writes itself.
"""

from __future__ import annotations

import ssl
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.db.session import engine_options
from tests.unit.conftest import (
    JWT_LIKE,
    POOLER,
    PW,
    REF,
    SB_SECRET_LIKE,
)

SUPABASE_URL = f"https://{REF}.supabase.co"
LOCAL = f"postgresql://dinsii_api:{PW}@127.0.0.1:55432/dinsii_local"
REMOTE = f"postgresql://dinsii_api.{REF}:{PW}@{POOLER}:5432/postgres"


def _settings(url: str | None, **extra: object) -> Settings:
    return Settings(_env_file=None, environment="test", database_url_api=url, **extra)


def _assert_hidden(info: pytest.ExceptionInfo[ValidationError]) -> None:
    text = str(info.value)
    assert PW not in text and "input_value" not in text


def test_database_is_optional_and_blank_means_unset() -> None:
    assert _settings(None).sql_database_configured is False
    assert _settings("   ").sql_database_configured is False


def test_local_dinsii_api_url_is_normalised_to_asyncpg_without_tls() -> None:
    settings = _settings(LOCAL)
    url = settings.database_url_api.get_secret_value()  # type: ignore[union-attr]
    assert url.startswith("postgresql+asyncpg://dinsii_api:")
    assert settings.database_ssl_mode == "disable"


def test_supabase_session_pooler_url_is_accepted_with_verify_full(ca_file: str) -> None:
    settings = _settings(REMOTE, supabase_url=SUPABASE_URL, database_ssl_root_cert=ca_file)
    assert settings.sql_database_configured
    assert settings.database_ssl_mode == "verify-full"
    assert settings.supabase_project_ref == REF


def test_supabase_pooler_needs_the_root_ca() -> None:
    with pytest.raises(ValidationError, match="SSL_ROOT_CERT") as info:
        _settings(REMOTE, supabase_url=SUPABASE_URL)
    _assert_hidden(info)


def test_supabase_pooler_needs_the_supabase_url_for_the_ref(ca_file: str) -> None:
    with pytest.raises(ValidationError, match="DINSII_SUPABASE_URL"):
        _settings(REMOTE, database_ssl_root_cert=ca_file)


def test_pooler_user_must_match_the_configured_project(ca_file: str) -> None:
    with pytest.raises(ValidationError) as info:
        _settings(
            REMOTE,
            supabase_url="https://zyxwvutsrqponmlkjihg.supabase.co",
            database_ssl_root_cert=ca_file,
        )
    _assert_hidden(info)


@pytest.mark.parametrize(
    "user",
    ["postgres", f"postgres.{REF}", "supabase_admin", "service_role", "dinsii_migrator",
     "dinsii_system", "authenticator"],
)  # fmt: skip
def test_privileged_database_users_are_rejected(user: str) -> None:
    with pytest.raises(ValidationError) as info:
        _settings(f"postgresql://{user}:{PW}@127.0.0.1:5432/db")
    _assert_hidden(info)


def test_errors_never_echo_the_url() -> None:
    # A long URL used to be shown (truncated) in pydantic's input_value.
    with pytest.raises(ValidationError) as info:
        _settings(f"postgresql://postgres:{PW}@127.0.0.1:5432/db?sslmode=disable")
    _assert_hidden(info)


def test_weaker_tls_for_the_pooler_is_rejected(ca_file: str) -> None:
    for mode in ("disable", "require"):
        with pytest.raises(ValidationError, match="verify-full"):
            _settings(
                REMOTE,
                supabase_url=SUPABASE_URL,
                database_ssl_root_cert=ca_file,
                database_ssl_mode=mode,
            )


def test_service_role_key_or_jwt_as_password_is_rejected() -> None:
    service_key = "opaque-service-role-key-for-tests"
    with pytest.raises(ValidationError, match="reuses"):
        _settings(LOCAL.replace(PW, service_key), supabase_service_role_key=service_key)
    with pytest.raises(ValidationError, match="reuses"):
        _settings(LOCAL.replace(PW, service_key), supabase_anon_key=service_key)
    with pytest.raises(ValidationError, match="JWT"):
        _settings(LOCAL.replace(PW, JWT_LIKE))
    with pytest.raises(ValidationError, match="API key"):
        _settings(LOCAL.replace(PW, SB_SECRET_LIKE))


def test_password_is_not_in_settings_repr() -> None:
    assert PW not in repr(_settings(LOCAL))


def test_engine_options_are_hardened(ca_file: str) -> None:
    settings = _settings(
        REMOTE,
        supabase_url=SUPABASE_URL,
        database_ssl_root_cert=ca_file,
        database_pool_recycle_seconds=900,
        database_connect_timeout_seconds=4,
        database_pool_size=3,
        database_max_overflow=2,
    )
    options = engine_options(settings)
    assert options["pool_pre_ping"] is True
    assert options["pool_recycle"] == 900
    assert options["pool_size"] == 3 and options["max_overflow"] == 2
    args = options["connect_args"]
    assert args["timeout"] == 4
    assert args["server_settings"] == {"application_name": "dinsii-api"}
    assert args["statement_cache_size"] == 0 and args["prepared_statement_cache_size"] == 0
    assert callable(args["prepared_statement_name_func"])
    context = args["ssl"]
    assert isinstance(context, ssl.SSLContext)
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname


def test_local_engine_options_disable_tls() -> None:
    assert engine_options(_settings(LOCAL))["connect_args"]["ssl"] is False


@pytest.mark.parametrize(
    ("field", "value"),
    [("database_pool_recycle_seconds", 10), ("database_connect_timeout_seconds", 0),
     ("database_pool_size", 0), ("database_ssl_mode", "prefer")],
)  # fmt: skip
def test_pool_and_tls_limits(field: str, value: object) -> None:
    with pytest.raises(ValidationError):
        _settings(LOCAL, **{field: value})


# --- Database credentials must come from the real environment in staging/production ------


def _env_file(tmp_path: Path, *lines: str) -> Path:
    path = tmp_path / "synthetic.env"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


@pytest.mark.parametrize("environment", ["staging", "production"])
def test_dotenv_database_url_is_refused_outside_dev(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, environment: str
) -> None:
    monkeypatch.delenv("DINSII_DATABASE_URL_API", raising=False)
    monkeypatch.delenv("DINSII_ENVIRONMENT", raising=False)
    env_file = _env_file(
        tmp_path, f"DINSII_ENVIRONMENT={environment}", f"DINSII_DATABASE_URL_API={LOCAL}"
    )
    with pytest.raises(Exception, match="process environment") as info:
        Settings(_env_file=env_file)
    assert PW not in str(info.value)


def test_dotenv_database_url_is_allowed_in_development(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("DINSII_DATABASE_URL_API", raising=False)
    monkeypatch.delenv("DINSII_ENVIRONMENT", raising=False)
    env_file = _env_file(
        tmp_path, "DINSII_ENVIRONMENT=development", f"DINSII_DATABASE_URL_API={LOCAL}"
    )
    assert Settings(_env_file=env_file).sql_database_configured


def test_process_environment_wins_in_production(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DINSII_ENVIRONMENT", "production")
    monkeypatch.setenv("DINSII_DATABASE_URL_API", LOCAL)
    monkeypatch.setenv("DINSII_CORS_ORIGINS", "https://app.example")
    env_file = _env_file(tmp_path, f"DINSII_DATABASE_URL_API={LOCAL}")
    assert Settings(_env_file=env_file).sql_database_configured


def test_blank_dotenv_database_url_is_ignored_in_production(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DINSII_ENVIRONMENT", "production")
    monkeypatch.delenv("DINSII_DATABASE_URL_API", raising=False)
    env_file = _env_file(tmp_path, "DINSII_DATABASE_URL_API=")
    assert Settings(_env_file=env_file).sql_database_configured is False
