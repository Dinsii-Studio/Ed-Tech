"""Database connection security shared by the API, Alembic and the smoke test.

One place decides, for any PostgreSQL URL:

* which hosts are allowed: loopback (local Docker), or the approved Supabase
  Shared Session Pooler host on port 5432, for the API and for Alembic;
* which user may connect: exactly ``dinsii_api`` locally, exactly
  ``dinsii_api.<project-ref>`` on the pooler for the API, and exactly
  ``dinsii_migrator.<project-ref>`` on the pooler for Alembic (the ref comes
  from the configured Supabase project URL, never from the database URL itself);
* which TLS is used: ``verify-full`` with the configured Supabase root CA for
  every non-loopback host, through an explicit ``ssl.SSLContext``;
* which passwords are refused: JWT-shaped values, Supabase secret or
  publishable keys, and the configured anon or service-role keys.

Errors never contain the URL, password, user name or host: messages name the
environment variable and the rule that failed.
"""

from __future__ import annotations

import hmac
import re
import ssl
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError

SslMode = Literal["disable", "require", "verify-full"]
SSL_MODES: tuple[SslMode, ...] = ("disable", "require", "verify-full")

LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})

# The Supabase Shared Session Pooler for the development project (ap-south-1).
# Session mode listens on 5432; 6543 is the transaction pooler and is refused.
APPROVED_POOLER_HOSTS = frozenset({"aws-1-ap-south-1.pooler.supabase.com"})
SESSION_POOLER_PORT = 5432

API_ROLE = "dinsii_api"
MIGRATOR_ROLE = "dinsii_migrator"
APPLICATION_NAME = "dinsii-api"

_PROJECT_REF = re.compile(r"^[a-z0-9]{1,63}$")
_JWT_SHAPE = re.compile(r"^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$")
_SUPABASE_KEY_PREFIXES = ("sb_secret_", "sb_publishable_")


class DatabaseConfigError(ValueError):
    """A database setting is unsafe. The message never contains the value."""


@dataclass(frozen=True)
class DatabaseTarget:
    """A validated connection target. ``url`` holds the password: never log it."""

    url: URL
    is_loopback: bool
    ssl_mode: SslMode

    def __repr__(self) -> str:  # keep the URL out of reprs and tracebacks
        return f"DatabaseTarget(is_loopback={self.is_loopback}, ssl_mode={self.ssl_mode!r})"


def parse_database_url(raw: str, *, variable: str) -> URL:
    """Parse a PostgreSQL URL strictly, normalised to the asyncpg driver.

    Query parameters are refused outright. TLS comes only from the dedicated
    settings, so ``?sslmode=``/``?ssl=`` can neither weaken nor contradict it,
    and ``?host=`` cannot redirect the connection past the host checks.
    """
    try:
        url = make_url(raw.strip())
    except ArgumentError:
        raise DatabaseConfigError(f"{variable} is not a valid URL.") from None
    if url.drivername not in {"postgresql+asyncpg", "postgresql", "postgres"}:
        raise DatabaseConfigError(f"{variable} must be a postgresql:// URL.")
    if url.query:
        raise DatabaseConfigError(
            f"{variable} must not contain query parameters. Configure TLS with "
            "DINSII_DATABASE_SSL_MODE and DINSII_DATABASE_SSL_ROOT_CERT instead."
        )
    if not url.host or "," in url.host:
        raise DatabaseConfigError(f"{variable} must name exactly one host.")
    if not url.username:
        raise DatabaseConfigError(f"{variable} must include a user name.")
    if not url.database:
        raise DatabaseConfigError(f"{variable} must include a database name.")
    return url.set(drivername="postgresql+asyncpg")


def is_loopback_host(host: str | None) -> bool:
    return (host or "").strip("[]").lower() in LOOPBACK_HOSTS


def resolve_ssl_mode(configured: str | None, *, is_loopback: bool, variable: str) -> SslMode:
    """verify-full is mandatory off loopback; loopback defaults to no TLS (local Docker)."""
    if configured is not None and configured not in SSL_MODES:
        raise DatabaseConfigError(
            f"DINSII_DATABASE_SSL_MODE must be one of: {', '.join(SSL_MODES)}."
        )
    if is_loopback:
        return configured or "disable"
    if configured not in (None, "verify-full"):
        raise DatabaseConfigError(
            f"{variable} points at a non-loopback host, which requires "
            "DINSII_DATABASE_SSL_MODE=verify-full."
        )
    return "verify-full"


def build_ssl_context(mode: SslMode, root_cert: str | None) -> ssl.SSLContext | bool:
    """The ``ssl`` argument for asyncpg: False, or an explicit SSLContext."""
    if mode == "disable":
        return False
    if mode == "require":  # loopback only (resolve_ssl_mode refuses it elsewhere)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        return context
    if not root_cert or not root_cert.strip():
        raise DatabaseConfigError(
            "DINSII_DATABASE_SSL_ROOT_CERT must point at the Supabase root CA certificate "
            "when DINSII_DATABASE_SSL_MODE is verify-full."
        )
    path = Path(root_cert.strip())
    if not path.is_file():
        raise DatabaseConfigError("DINSII_DATABASE_SSL_ROOT_CERT does not name a readable file.")
    try:
        # Only the configured CA is trusted: system roots are not loaded.
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.load_verify_locations(cafile=str(path))
    except (OSError, ssl.SSLError):
        raise DatabaseConfigError(
            "DINSII_DATABASE_SSL_ROOT_CERT is not a valid PEM CA certificate."
        ) from None
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.check_hostname = True
    context.verify_mode = ssl.CERT_REQUIRED
    return context


def validate_password(
    password: str | None, *, variable: str, forbidden_secrets: Iterable[str | None] = ()
) -> None:
    """Refuse API keys and JWTs used as a PostgreSQL password."""
    if not password:
        return
    if _JWT_SHAPE.match(password):
        raise DatabaseConfigError(
            f"{variable} contains a JWT-shaped password. Supabase API keys are not "
            "database passwords."
        )
    if password.startswith(_SUPABASE_KEY_PREFIXES):
        raise DatabaseConfigError(
            f"{variable} contains a Supabase API key as the password. API keys are not "
            "database passwords."
        )
    for secret in forbidden_secrets:
        if secret and hmac.compare_digest(password.encode(), secret.encode()):
            raise DatabaseConfigError(
                f"{variable} reuses a configured Supabase API key as the password."
            )


def validate_api_target(
    raw: str,
    *,
    project_ref: str | None,
    ssl_mode: str | None,
    forbidden_secrets: Iterable[str | None] = (),
    variable: str = "DINSII_DATABASE_URL_API",
) -> DatabaseTarget:
    """Validate the API's connection: allowlisted host, user, TLS and password."""
    url = parse_database_url(raw, variable=variable)
    loopback = is_loopback_host(url.host)
    username = url.username or ""

    if loopback:
        if username != API_ROLE:
            raise DatabaseConfigError(f"{variable} must connect as {API_ROLE} on a local host.")
    else:
        host = (url.host or "").lower()
        if host not in APPROVED_POOLER_HOSTS:
            raise DatabaseConfigError(
                f"{variable} host is not an approved Supabase Session Pooler host."
            )
        if (url.port or SESSION_POOLER_PORT) != SESSION_POOLER_PORT:
            raise DatabaseConfigError(
                f"{variable} must use the Session Pooler port {SESSION_POOLER_PORT}."
            )
        if not project_ref or not _PROJECT_REF.match(project_ref):
            raise DatabaseConfigError(
                f"{variable} targets Supabase, so DINSII_SUPABASE_URL must be set to the "
                "project's https://<project-ref>.supabase.co URL."
            )
        if not hmac.compare_digest(username.encode(), f"{API_ROLE}.{project_ref}".encode()):
            raise DatabaseConfigError(
                f"{variable} must connect as {API_ROLE}.<project-ref> for the project in "
                "DINSII_SUPABASE_URL."
            )

    validate_password(url.password, variable=variable, forbidden_secrets=forbidden_secrets)
    mode = resolve_ssl_mode(ssl_mode, is_loopback=loopback, variable=variable)
    return DatabaseTarget(url=url, is_loopback=loopback, ssl_mode=mode)


def validate_migration_target(
    raw: str,
    *,
    environ: Mapping[str, str],
    variable: str = "DINSII_DATABASE_URL_MIGRATOR",
) -> DatabaseTarget:
    """Alembic's connection: loopback, or the approved Session Pooler with verify-full.

    Off loopback, every one of these must hold:

    * ``DINSII_ALEMBIC_ALLOW_REMOTE_HOST`` names exactly the URL's host (a
      per-run operator approval);
    * the host is an approved Supabase Shared Session Pooler host (the same
      allowlist as the API), so no other project's pooler, no direct host and
      no arbitrary server can be migrated;
    * the port is the Session Pooler port 5432 (the 6543 transaction pooler
      would drop the session-level settings migrations rely on);
    * the user is exactly ``dinsii_migrator.<project-ref>``, the ref taken from
      ``DINSII_SUPABASE_URL`` in the process environment, never from the URL.

    Loopback hosts are unchanged: any user name is accepted here, and the role
    check (dinsii_migrator only, no superuser, no BYPASSRLS) runs after
    connecting, in migrations/env.py.
    """
    url = parse_database_url(raw, variable=variable)
    loopback = is_loopback_host(url.host)
    if not loopback:
        host = (url.host or "").lower()
        approved = environ.get("DINSII_ALEMBIC_ALLOW_REMOTE_HOST", "").strip().lower()
        if not approved or approved != host:
            raise DatabaseConfigError(
                f"Refusing to migrate a non-loopback host: set DINSII_ALEMBIC_ALLOW_REMOTE_HOST "
                f"to exactly the host in {variable} to approve this run."
            )
        if host not in APPROVED_POOLER_HOSTS:
            raise DatabaseConfigError(
                f"{variable} host is not an approved Supabase Session Pooler host."
            )
        if (url.port or SESSION_POOLER_PORT) != SESSION_POOLER_PORT:
            raise DatabaseConfigError(
                f"{variable} must use the Session Pooler port {SESSION_POOLER_PORT}; "
                "the transaction pooler is refused for migrations."
            )
        project_ref = project_ref_from_supabase_url(
            environ.get("DINSII_SUPABASE_URL", "").strip().rstrip("/") or None
        )
        if not project_ref:
            raise DatabaseConfigError(
                f"{variable} targets Supabase, so DINSII_SUPABASE_URL must be set in the "
                "process environment to the project's https://<project-ref>.supabase.co URL."
            )
        if not hmac.compare_digest(
            (url.username or "").encode(), f"{MIGRATOR_ROLE}.{project_ref}".encode()
        ):
            raise DatabaseConfigError(
                f"{variable} must connect as {MIGRATOR_ROLE}.<project-ref> for the project in "
                "DINSII_SUPABASE_URL."
            )
    validate_password(url.password, variable=variable)
    configured = environ.get("DINSII_DATABASE_SSL_MODE", "").strip() or None
    mode = resolve_ssl_mode(configured, is_loopback=loopback, variable=variable)
    return DatabaseTarget(url=url, is_loopback=loopback, ssl_mode=mode)


def asyncpg_connect_args(
    target: DatabaseTarget,
    *,
    root_cert: str | None,
    connect_timeout_seconds: float,
    pooler_safe: bool = True,
) -> dict[str, Any]:
    """connect_args for create_async_engine (they take precedence over the URL)."""
    args: dict[str, Any] = {
        "ssl": build_ssl_context(target.ssl_mode, root_cert),
        "timeout": connect_timeout_seconds,
        "server_settings": {"application_name": APPLICATION_NAME},
    }
    if pooler_safe:
        # Supavisor may hand the next transaction to another server connection;
        # never rely on server-side prepared statements (Blueprint §11.4).
        args.update(
            statement_cache_size=0,
            prepared_statement_cache_size=0,
        )
    return args


def project_ref_from_supabase_url(supabase_url: str | None) -> str | None:
    """``abc`` from ``https://abc.supabase.co`` (already validated by Settings)."""
    if not supabase_url:
        return None
    host = supabase_url.removeprefix("https://").split("/", 1)[0]
    if not host.endswith(".supabase.co"):
        return None
    ref = host.removesuffix(".supabase.co")
    return ref if _PROJECT_REF.match(ref) else None
