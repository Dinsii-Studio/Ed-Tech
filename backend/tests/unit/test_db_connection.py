"""Connection security (app/core/db_connection.py): TLS, allowlist, credentials, Alembic.

All values are synthetic; the project ref is invented (tests/unit/conftest.py).
"""

from __future__ import annotations

import ssl
from pathlib import Path

import pytest

from app.core.db_connection import (
    APPLICATION_NAME,
    DatabaseConfigError,
    asyncpg_connect_args,
    build_ssl_context,
    project_ref_from_supabase_url,
    resolve_ssl_mode,
    validate_api_target,
    validate_migration_target,
    validate_password,
)
from tests.unit.conftest import (
    JWT_LIKE,
    POOLER,
    PW,
    REF,
    SB_PUBLISHABLE_LIKE,
    SB_SECRET_LIKE,
)

LOCAL = f"postgresql://dinsii_api:{PW}@127.0.0.1:55432/dinsii_local"
REMOTE = f"postgresql://dinsii_api.{REF}:{PW}@{POOLER}:5432/postgres"


def _no_secret(exc: pytest.ExceptionInfo[BaseException]) -> None:
    message = str(exc.value)
    for fragment in (PW, REF, POOLER, JWT_LIKE[:20]):
        assert fragment not in message, "error message leaked a connection detail"


# --- TLS -------------------------------------------------------------------------------


def test_loopback_defaults_to_no_tls_for_local_docker() -> None:
    target = validate_api_target(LOCAL, project_ref=None, ssl_mode=None)
    assert target.is_loopback and target.ssl_mode == "disable"
    assert build_ssl_context("disable", None) is False


@pytest.mark.parametrize("mode", ["disable", "require", "verify-full"])
def test_loopback_accepts_any_explicit_mode(mode: str) -> None:
    assert resolve_ssl_mode(mode, is_loopback=True, variable="X") == mode


def test_remote_defaults_to_verify_full() -> None:
    target = validate_api_target(REMOTE, project_ref=REF, ssl_mode=None)
    assert target.ssl_mode == "verify-full" and not target.is_loopback


@pytest.mark.parametrize("mode", ["disable", "require"])
def test_remote_refuses_weaker_tls(mode: str) -> None:
    with pytest.raises(DatabaseConfigError, match="verify-full") as info:
        validate_api_target(REMOTE, project_ref=REF, ssl_mode=mode)
    _no_secret(info)


def test_unknown_ssl_mode_is_refused() -> None:
    with pytest.raises(DatabaseConfigError):
        resolve_ssl_mode("prefer", is_loopback=True, variable="X")


@pytest.mark.parametrize(
    "query",
    ["sslmode=disable", "sslmode=verify-full", "ssl=require", "sslrootcert=/x.pem",
     "host=/var/run/postgresql", "prepared_statement_cache_size=100", "ssl=false&sslmode=require"],
)  # fmt: skip
def test_url_query_parameters_are_refused(query: str) -> None:
    for base in (LOCAL, REMOTE):
        with pytest.raises(DatabaseConfigError, match="query parameters") as info:
            validate_api_target(f"{base}?{query}", project_ref=REF, ssl_mode=None)
        _no_secret(info)


def test_verify_full_builds_a_strict_context_from_the_configured_ca(ca_file: str) -> None:
    context = build_ssl_context("verify-full", ca_file)
    assert isinstance(context, ssl.SSLContext)
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is True
    assert context.minimum_version >= ssl.TLSVersion.TLSv1_2
    # Only the configured CA is trusted.
    assert [c["subject"] for c in context.get_ca_certs()] == [
        ((("commonName", "Synthetic Test CA"),),)
    ]


def test_verify_full_requires_a_ca_file(tmp_path: Path) -> None:
    with pytest.raises(DatabaseConfigError, match="SSL_ROOT_CERT"):
        build_ssl_context("verify-full", None)
    with pytest.raises(DatabaseConfigError, match="readable file") as info:
        build_ssl_context("verify-full", str(tmp_path / "missing.pem"))
    assert "missing.pem" not in str(info.value)
    not_pem = tmp_path / "not-a-cert.pem"
    not_pem.write_text("not a certificate", encoding="utf-8")
    with pytest.raises(DatabaseConfigError, match="PEM"):
        build_ssl_context("verify-full", str(not_pem))


def test_require_mode_encrypts_without_verifying() -> None:
    context = build_ssl_context("require", None)
    assert isinstance(context, ssl.SSLContext)
    assert context.verify_mode == ssl.CERT_NONE


def test_connect_args_are_pooler_safe_and_named(ca_file: str) -> None:
    target = validate_api_target(REMOTE, project_ref=REF, ssl_mode="verify-full")
    args = asyncpg_connect_args(target, root_cert=ca_file, connect_timeout_seconds=4.0)
    assert args["timeout"] == 4.0
    assert args["server_settings"] == {"application_name": APPLICATION_NAME}
    assert args["statement_cache_size"] == 0 and args["prepared_statement_cache_size"] == 0
    assert isinstance(args["ssl"], ssl.SSLContext)


# --- API role allowlist ----------------------------------------------------------------


@pytest.mark.parametrize(
    "user",
    ["postgres", "supabase_admin", "service_role", "authenticator", "authenticated", "anon",
     "dinsii_migrator", "dinsii_system", "pgbouncer", "supabase_auth_admin", "DINSII_API",
     "dinsii_api2", f"dinsii_api.{REF}"],
)  # fmt: skip
def test_local_host_allows_only_dinsii_api(user: str) -> None:
    with pytest.raises(DatabaseConfigError) as info:
        validate_api_target(
            f"postgresql://{user}:{PW}@127.0.0.1:55432/db", project_ref=REF, ssl_mode=None
        )
    _no_secret(info)


@pytest.mark.parametrize(
    "user",
    ["dinsii_api", f"postgres.{REF}", f"service_role.{REF}", f"dinsii_migrator.{REF}",
     f"dinsii_system.{REF}", f"authenticator.{REF}", "dinsii_api.otherprojectref00000",
     f"dinsii_api.{REF}x", f"dinsii_api.{REF.upper()}"],
)  # fmt: skip
def test_pooler_allows_only_dinsii_api_for_the_configured_project(user: str) -> None:
    with pytest.raises(DatabaseConfigError) as info:
        validate_api_target(
            f"postgresql://{user}:{PW}@{POOLER}:5432/postgres", project_ref=REF, ssl_mode=None
        )
    _no_secret(info)


def test_pooler_requires_the_project_ref_from_the_supabase_url() -> None:
    with pytest.raises(DatabaseConfigError, match="DINSII_SUPABASE_URL"):
        validate_api_target(REMOTE, project_ref=None, ssl_mode=None)


@pytest.mark.parametrize(
    "host_port",
    [
        "aws-0-ap-south-1.pooler.supabase.com:5432",  # another pooler
        f"db.{REF}.supabase.co:5432",  # direct connection
        f"{POOLER}:6543",  # transaction pooler port
        "evil.example:5432",
        f"{POOLER}.evil.example:5432",
        "10.0.0.5:5432",
    ],
)
def test_only_the_approved_session_pooler_host_and_port(host_port: str) -> None:
    with pytest.raises(DatabaseConfigError) as info:
        validate_api_target(
            f"postgresql://dinsii_api.{REF}:{PW}@{host_port}/postgres",
            project_ref=REF,
            ssl_mode=None,
        )
    _no_secret(info)


def test_pooler_default_port_is_the_session_port() -> None:
    target = validate_api_target(
        f"postgresql://dinsii_api.{REF}:{PW}@{POOLER}/postgres", project_ref=REF, ssl_mode=None
    )
    assert target.url.host == POOLER


@pytest.mark.parametrize(
    "url",
    ["mysql://dinsii_api:x@127.0.0.1/db", "postgresql://127.0.0.1/db",
     "postgresql://dinsii_api:x@/db", "postgresql://dinsii_api:x@127.0.0.1:5432",
     "postgresql://dinsii_api:x@h1,h2/db", "not a url"],
)  # fmt: skip
def test_malformed_urls_are_refused(url: str) -> None:
    with pytest.raises(DatabaseConfigError):
        validate_api_target(url, project_ref=REF, ssl_mode=None)


def test_project_ref_extraction() -> None:
    assert project_ref_from_supabase_url(f"https://{REF}.supabase.co") == REF
    assert project_ref_from_supabase_url("http://127.0.0.1:54321") is None
    assert project_ref_from_supabase_url(None) is None


def test_target_repr_hides_the_url() -> None:
    target = validate_api_target(REMOTE, project_ref=REF, ssl_mode=None)
    assert PW not in repr(target) and REF not in repr(target)


# --- Credentials -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "password",
    [JWT_LIKE, SB_SECRET_LIKE, SB_PUBLISHABLE_LIKE],
)
def test_api_keys_are_not_database_passwords(password: str) -> None:
    for template in (LOCAL, REMOTE):
        with pytest.raises(DatabaseConfigError, match="password") as info:
            validate_api_target(template.replace(PW, password), project_ref=REF, ssl_mode=None)
        _no_secret(info)


def test_password_equal_to_a_configured_key_is_refused() -> None:
    key = "configured-opaque-key-value-0001"
    with pytest.raises(DatabaseConfigError, match="reuses"):
        validate_password(key, variable="X", forbidden_secrets=[None, key])
    validate_password("a-different-password", variable="X", forbidden_secrets=[key])


# --- Alembic remote guard ----------------------------------------------------------------

MIGRATOR_REMOTE = f"postgresql://dinsii_migrator.{REF}:{PW}@{POOLER}:5432/postgres"
# Everything an approved Session Pooler migration run needs in the process environment.
APPROVED_ENV = {
    "DINSII_ALEMBIC_ALLOW_REMOTE_HOST": POOLER,
    "DINSII_SUPABASE_URL": f"https://{REF}.supabase.co",
}


def test_migrations_on_loopback_need_no_approval() -> None:
    target = validate_migration_target(
        f"postgresql://dinsii_migrator:{PW}@127.0.0.1:55432/dinsii_local", environ={}
    )
    assert target.is_loopback and target.ssl_mode == "disable"


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "[::1]"])
def test_local_migrations_keep_loopback_behaviour(host: str) -> None:
    # Loopback needs no approval, no Supabase URL, accepts any port, and leaves the
    # role check to migrations/env.py; the 5432/user rules are for the pooler only.
    target = validate_migration_target(
        f"postgresql://dinsii_migrator:{PW}@{host}:6543/dinsii_local", environ={}
    )
    assert target.is_loopback and target.ssl_mode == "disable"


def test_valid_session_pooler_migration_target() -> None:
    target = validate_migration_target(MIGRATOR_REMOTE, environ=APPROVED_ENV)
    assert not target.is_loopback
    assert target.ssl_mode == "verify-full"
    assert target.url.port == 5432
    assert target.url.username == f"dinsii_migrator.{REF}"
    # The port may be omitted: it then defaults to the session port.
    implicit = MIGRATOR_REMOTE.replace(":5432/", "/")
    assert validate_migration_target(implicit, environ=APPROVED_ENV).ssl_mode == "verify-full"
    # A trailing slash on the Supabase URL is tolerated.
    slash_env = {**APPROVED_ENV, "DINSII_SUPABASE_URL": f"https://{REF}.supabase.co/"}
    assert validate_migration_target(MIGRATOR_REMOTE, environ=slash_env).url.host == POOLER


@pytest.mark.parametrize("port", [6543, 5433, 443, 1])
def test_pooler_migrations_refuse_any_port_but_the_session_port(port: int) -> None:
    url = MIGRATOR_REMOTE.replace(":5432/", f":{port}/")
    with pytest.raises(DatabaseConfigError, match="5432") as info:
        validate_migration_target(url, environ=APPROVED_ENV)
    _no_secret(info)


@pytest.mark.parametrize(
    "user",
    ["dinsii_migrator", "postgres", f"postgres.{REF}", f"dinsii_api.{REF}",
     f"dinsii_system.{REF}", f"supabase_admin.{REF}", "dinsii_migrator.otherprojectref0000",
     f"dinsii_migrator.{REF}x", f"dinsii_migrator.{REF.upper()}", f"DINSII_MIGRATOR.{REF}",
     f"dinsii_migrator.{REF}.extra"],
)  # fmt: skip
def test_pooler_migrations_require_dinsii_migrator_for_the_configured_project(user: str) -> None:
    url = f"postgresql://{user}:{PW}@{POOLER}:5432/postgres"
    with pytest.raises(DatabaseConfigError, match="dinsii_migrator.<project-ref>") as info:
        validate_migration_target(url, environ=APPROVED_ENV)
    _no_secret(info)


@pytest.mark.parametrize(
    "supabase_url",
    [None, "", "   ", "http://127.0.0.1:54321", "https://example.com",
     f"https://{REF}.supabase.co.evil.example"],
)  # fmt: skip
def test_pooler_migrations_require_the_project_ref_from_the_supabase_url(
    supabase_url: str | None,
) -> None:
    environ = {"DINSII_ALEMBIC_ALLOW_REMOTE_HOST": POOLER}
    if supabase_url is not None:
        environ["DINSII_SUPABASE_URL"] = supabase_url
    with pytest.raises(DatabaseConfigError, match="DINSII_SUPABASE_URL") as info:
        validate_migration_target(MIGRATOR_REMOTE, environ=environ)
    _no_secret(info)


@pytest.mark.parametrize(
    "host",
    ["aws-0-ap-south-1.pooler.supabase.com",  # another pooler (another region/project)
     "aws-1-ap-southeast-1.pooler.supabase.com",
     f"db.{REF}.supabase.co",  # direct connection
     "evil.example", "10.0.0.5"],
)  # fmt: skip
def test_approved_but_unlisted_remote_hosts_are_refused_for_migrations(host: str) -> None:
    # Even when the operator approves that exact host, only the allowlisted
    # Session Pooler may be migrated.
    environ = {**APPROVED_ENV, "DINSII_ALEMBIC_ALLOW_REMOTE_HOST": host}
    url = f"postgresql://dinsii_migrator.{REF}:{PW}@{host}:5432/postgres"
    with pytest.raises(DatabaseConfigError, match="Session Pooler host") as info:
        validate_migration_target(url, environ=environ)
    _no_secret(info)


@pytest.mark.parametrize(
    "approved",
    [None, "", "*", "pooler.supabase.com", "aws-0-ap-south-1.pooler.supabase.com",
     f"{POOLER}.", f" {POOLER}x"],
)  # fmt: skip
def test_remote_migrations_require_the_exact_host_approval(approved: str | None) -> None:
    environ = {} if approved is None else {"DINSII_ALEMBIC_ALLOW_REMOTE_HOST": approved}
    with pytest.raises(DatabaseConfigError, match="Refusing to migrate") as info:
        validate_migration_target(MIGRATOR_REMOTE, environ=environ)
    _no_secret(info)


def test_approved_remote_migration_requires_verify_full() -> None:
    environ = APPROVED_ENV
    assert validate_migration_target(MIGRATOR_REMOTE, environ=environ).ssl_mode == "verify-full"
    for weaker in ("disable", "require"):
        with pytest.raises(DatabaseConfigError, match="verify-full"):
            validate_migration_target(
                MIGRATOR_REMOTE, environ={**environ, "DINSII_DATABASE_SSL_MODE": weaker}
            )


def test_migration_url_rules_match_the_api() -> None:
    environ = APPROVED_ENV
    with pytest.raises(DatabaseConfigError, match="query parameters"):
        validate_migration_target(MIGRATOR_REMOTE + "?sslmode=disable", environ=environ)
    with pytest.raises(DatabaseConfigError, match="password"):
        validate_migration_target(MIGRATOR_REMOTE.replace(PW, JWT_LIKE), environ=environ)


def test_alembic_env_uses_the_guard_and_keeps_the_privileged_role_refusal() -> None:
    source = (Path(__file__).resolve().parents[2] / "migrations" / "env.py").read_text("utf-8")
    assert "validate_migration_target(" in source
    assert "asyncpg_connect_args(" in source
    assert "Refusing to migrate as role" in source
    assert "rolsuper or row.rolbypassrls" in source
