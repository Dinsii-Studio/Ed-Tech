"""Opt-in, read-only connectivity check against the Supabase development pooler.

NEVER runs by default and never in CI. To run it deliberately:

    DINSII_SUPABASE_SMOKE=1
    DINSII_SUPABASE_SMOKE_EXPECTED_HOST=aws-1-ap-south-1.pooler.supabase.com
    DINSII_DATABASE_URL_API=postgresql://dinsii_api.<ref>:<password>@<that host>:5432/postgres
    DINSII_DATABASE_SSL_MODE=verify-full
    DINSII_DATABASE_SSL_ROOT_CERT=<path to the Supabase root CA, e.g. prod-ca-2021.crt>
    DINSII_SUPABASE_URL=https://<project-ref>.supabase.co   (may come from .env)
    python -m pytest -q -m supabase_smoke tests/supabase_smoke

What it does, and nothing else:
* builds the API's own Settings, so the dinsii_api allowlist, the project-ref
  match, the credential checks and verify-full TLS all apply (no bypass);
* opens ONE connection, starts a READ ONLY transaction, and runs SELECT 1 and
  catalog reads of its own role and transaction state; then rolls back.
It issues no INSERT, UPDATE, DELETE, DDL, SET ROLE or function calls that write.

Output never contains the URL, password, user name or exception text.
"""

from __future__ import annotations

import os

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.core.config import Settings
from app.core.db_connection import API_ROLE, APPROVED_POOLER_HOSTS
from app.db.session import _transport_tls, create_engine

pytestmark = pytest.mark.supabase_smoke

OPT_IN_ENV = "DINSII_SUPABASE_SMOKE"
EXPECTED_HOST_ENV = "DINSII_SUPABASE_SMOKE_EXPECTED_HOST"
CI_MARKERS = ("CI", "GITHUB_ACTIONS")

# Only these statements are sent. A test below asserts that each one is read-only.
READ_ONLY_STATEMENTS = (
    "SET TRANSACTION READ ONLY",
    "SELECT 1",
    "SELECT current_user AS role, session_user AS login_role, "
    "current_setting('transaction_read_only') AS read_only, "
    "current_setting('server_version_num')::int / 10000 AS major",
    "SELECT r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user",
)


def _blocked(reason: str) -> None:
    pytest.fail(f"BLOCKED: {reason}", pytrace=False)


def _opted_in_settings() -> Settings:
    if os.environ.get(OPT_IN_ENV) != "1":
        pytest.skip(f"Opt-in only: set {OPT_IN_ENV}=1 to run the Supabase smoke test.")
    if any(os.environ.get(marker, "").strip().lower() in {"1", "true"} for marker in CI_MARKERS):
        pytest.skip("The Supabase smoke test never runs in CI.")

    expected = os.environ.get(EXPECTED_HOST_ENV, "").strip().lower()
    if expected not in APPROVED_POOLER_HOSTS:
        _blocked(f"{EXPECTED_HOST_ENV} must be exactly the approved Session Pooler host.")

    try:
        settings = Settings()
    except Exception as exc:  # pydantic hides input values; keep only the rule
        _blocked(f"settings rejected ({type(exc).__name__}); fix the database configuration.")
        raise  # unreachable; for type checkers

    if settings.database_url_api is None:
        _blocked("DINSII_DATABASE_URL_API is not set (needs the dinsii_api pooler URL).")
    url = settings.database_url_api.get_secret_value()  # type: ignore[union-attr]
    host = (make_url(url).host or "").lower()
    if host != expected:
        _blocked(f"the database host does not match {EXPECTED_HOST_ENV}.")
    if settings.database_ssl_mode != "verify-full":
        _blocked("verify-full TLS is required.")
    return settings


def test_statements_are_read_only() -> None:
    forbidden = ("INSERT", "UPDATE", "DELETE", "CREATE", "ALTER", "DROP", "GRANT", "TRUNCATE")
    for statement in READ_ONLY_STATEMENTS:
        words = statement.upper().replace(",", " ").split()
        assert not any(word in forbidden for word in words), statement
        assert "SET ROLE" not in statement.upper()


async def test_supabase_pooler_read_only_smoke() -> None:
    settings = _opted_in_settings()
    engine = create_engine(settings)
    try:
        try:
            async with engine.connect() as conn:
                await conn.execute(text(READ_ONLY_STATEMENTS[0]))
                assert (await conn.execute(text(READ_ONLY_STATEMENTS[1]))).scalar_one() == 1
                facts = (await conn.execute(text(READ_ONLY_STATEMENTS[2]))).mappings().one()
                privileges = (await conn.execute(text(READ_ONLY_STATEMENTS[3]))).mappings().one()
                raw = await conn.get_raw_connection()
                tls, verified = _transport_tls(raw.driver_connection)
                await conn.rollback()
        except Exception as exc:
            _blocked(_classify(exc))
            return
    finally:
        await engine.dispose()

    assert tls and verified, "the connection is not using verified TLS"
    assert facts["role"] == API_ROLE and facts["login_role"] == API_ROLE, "unexpected role"
    assert facts["read_only"] == "on"
    assert privileges["rolsuper"] is False and privileges["rolbypassrls"] is False
    assert facts["major"] == 17, "expected PostgreSQL 17"


def _chain(exc: BaseException) -> list[BaseException]:
    """The exception, SQLAlchemy's wrapped driver error, and their causes."""
    seen: list[BaseException] = []
    pending: list[BaseException | None] = [exc]
    while pending:
        current = pending.pop()
        if current is None or any(current is item for item in seen) or len(seen) > 10:
            continue
        seen.append(current)
        pending.extend([getattr(current, "orig", None), current.__cause__, current.__context__])
    return seen


def _classify(exc: BaseException) -> str:
    """A safe one-line reason: exception types and a fixed hint, never their text."""
    chain = _chain(exc)
    names = {type(item).__name__ for item in chain}
    name = "/".join(sorted(names))
    text_lower = " ".join(str(item) for item in chain).lower()  # inspected, never printed
    if "certificate" in text_lower or any("ssl" in item.lower() for item in names):
        return f"TLS verification failed ({name}); check DINSII_DATABASE_SSL_ROOT_CERT."
    if (
        "tenant or user not found" in text_lower
        or names & {"InvalidPasswordError", "InvalidAuthorizationSpecificationError"}
        or "password authentication failed" in text_lower
    ):
        return (
            f"authentication refused ({name}). The dinsii_api role is probably not "
            "provisioned on the Supabase database yet (scripts/db_bootstrap.sql has not "
            "been run there), or the password is wrong."
        )
    if names & {"TimeoutError", "ConnectionRefusedError", "OSError", "gaierror"}:
        return f"the pooler could not be reached ({name})."
    return f"connection failed ({name})."
