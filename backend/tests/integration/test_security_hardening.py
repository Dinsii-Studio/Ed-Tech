"""Security-hardening pass against PostgreSQL 17 (see tests/unit/test_security_hardening.py).

* P2-1  A database error raised during a request never logs its bound values,
        nor (final review) the server's message or DETAIL.
* P2-2  Bootstrap stores no email from the token; anonymous sessions create nothing.
* P3-7  Alembic and the migrations' own SQL refuse every role but dinsii_migrator.
* P3-8  Lockout rows hold keyed digests only; a new key starts counters afresh.
"""

from __future__ import annotations

import asyncio
import importlib.util
import logging
from collections.abc import AsyncIterator, Callable
from uuid import UUID, uuid4

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.api.deps import get_database
from app.core.config import Settings
from app.db.roles import system_role
from app.db.session import Database, engine_options
from app.domain.identity.login_lockout import (
    USERNAME_MAX_FAILURES,
    LoginLockout,
    username_bucket,
)
from app.domain.identity.service import INSERT_ANCHOR_SQL
from app.main import create_app
from app.services.auth import SupabaseAuthService
from tests.auth_helpers import FakeJWKS, create_access_token, generate_ec_keypair
from tests.integration.conftest import ROOT, DbHandle, connect

pytestmark = pytest.mark.integration

API = "/api/v1"
KEY = b"synthetic-lockout-hmac-key-0123456789"  # invented, test only
OTHER_KEY = b"another-synthetic-lockout-key-9876543210"  # invented, test only
# Stands in for personal data bound into a failing statement. PostgreSQL's own
# message for this error ("division by zero") never contains the value, so the
# only way it can reach a log is SQLAlchemy's "[parameters: ...]" section.
SENTINEL = "Synthetic Child sentinel-7f3a@example.test"
FAILING_SQL = text("SELECT length(CAST(:personal AS text)) / 0")


def _settings(api_url: str) -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
        database_url_api=api_url,
    )


# --- P2-1 -----------------------------------------------------------------------


def test_database_errors_never_log_bound_parameters(
    migrated: DbHandle, caplog: pytest.LogCaptureFixture
) -> None:
    settings = _settings(migrated.api_url)
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=FakeJWKS()),
        database=Database.from_settings(settings),
    )

    async def failing_route(database: Database = Depends(get_database)) -> None:
        async with database.anonymous() as session:
            await session.execute(FAILING_SQL, {"personal": SENTINEL})

    application.add_api_route("/__test__/database-error", failing_route, methods=["GET"])
    caplog.set_level(logging.DEBUG)
    with TestClient(application, raise_server_exceptions=False) as client:
        response = client.get("/__test__/database-error")

    assert response.status_code == 500
    assert SENTINEL not in response.text
    # The unhandled error was logged by the app as safe metadata only: the
    # SQLSTATE (22012, division by zero), never the message or parameters.
    assert "sqlstate=22012" in caplog.text
    assert "division by zero" not in caplog.text
    assert SENTINEL not in caplog.text


# A distinctive address only ever used here.
SENTINEL_EMAIL = "sentinel-detail-9d41c7@example.test"
DUPLICATE_PROFILE_SQL = text(
    "INSERT INTO profiles (id, full_name, email) VALUES (:id, 'Synthetic Second', :email)"
)


@pytest.mark.parametrize(
    "path",
    [
        # The application's own path: dinsii_api -> dinsii_system. Because RLS
        # applies to these roles, PostgreSQL itself leaves the key out of DETAIL.
        "app_roles",
        # Control: an RLS-exempt superuser on an engine with the application's
        # options. Here DETAIL does carry the address ("Key (lower(email::text))
        # =(...) already exists."), so this proves nothing reaches the logs.
        "detail_with_value",
    ],
)
def test_a_unique_violation_logs_sqlstate_but_never_its_detail(
    fresh_database: Callable[[], DbHandle], caplog: pytest.LogCaptureFixture, path: str
) -> None:
    database = fresh_database()
    command.upgrade(database.alembic_config(), "head")
    first, second = uuid4(), uuid4()

    async def seed() -> None:
        async with connect(database.admin_url) as conn:
            await conn.execute("INSERT INTO auth.users (id) VALUES ($1), ($2)", first, second)
            await conn.execute("INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", first)
            if path == "detail_with_value":
                await conn.execute(
                    "INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", second
                )
            await conn.execute(
                "INSERT INTO profiles (id, full_name, email) VALUES ($1, 'Synthetic First', $2)",
                first,
                SENTINEL_EMAIL,
            )

    asyncio.run(seed())

    settings = _settings(database.api_url)
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=FakeJWKS()),
        database=Database.from_settings(settings),
    )
    superuser_url = database.admin_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    superuser = create_async_engine(superuser_url, **engine_options(settings))
    raw_messages: list[str] = []
    parameters = {"id": second, "email": SENTINEL_EMAIL.upper()}

    async def duplicate_email(database: Database = Depends(get_database)) -> None:
        try:
            if path == "app_roles":
                # The writes bootstrap makes, with an email that is already taken.
                async with database.request(UUID(str(second))) as ctx, system_role(ctx.session):
                    await ctx.session.execute(INSERT_ANCHOR_SQL, {"id": ctx.user_id})
                    await ctx.session.execute(DUPLICATE_PROFILE_SQL, parameters)
            else:
                async with superuser.begin() as conn:
                    await conn.execute(DUPLICATE_PROFILE_SQL, parameters)
        except DBAPIError as exc:
            raw_messages.append(str(exc))
            raise

    application.add_api_route("/__test__/duplicate-email", duplicate_email, methods=["GET"])
    caplog.set_level(logging.DEBUG)
    try:
        # raise_server_exceptions=True: the error must not escape to the server.
        with TestClient(application) as client:
            response = client.get("/__test__/duplicate-email", headers={"X-Request-ID": "req-7"})
    finally:
        asyncio.run(superuser.dispose())

    assert response.status_code == 500
    assert response.json()["error"] == {
        "code": "internal_error",
        "message": "An unexpected error occurred.",
        "details": None,
    }
    [raw] = raw_messages
    assert "profiles_email_uq" in raw
    if path == "detail_with_value":
        # Control: the raw exception really carries the address in DETAIL.
        assert "DETAIL" in raw and SENTINEL_EMAIL in raw
    # Nothing logged anywhere (app, SQLAlchemy, asyncpg) contains it.
    for needle in (
        SENTINEL_EMAIL,
        SENTINEL_EMAIL.upper(),
        "DETAIL",
        "profiles_email_uq",
        "duplicate key",
    ):
        assert needle not in caplog.text
        assert needle not in response.text
    [record] = [r for r in caplog.records if r.name == "app.core.errors"]
    assert record.exc_info is None
    assert record.db_sqlstate == "23505"  # type: ignore[attr-defined]
    assert "IntegrityError" in record.db_exception_types  # type: ignore[attr-defined]
    assert "UniqueViolationError" in record.db_exception_types  # type: ignore[attr-defined]
    assert record.request_id == "req-7"  # type: ignore[attr-defined]
    assert "duplicate_email" in record.getMessage()

    async def second_profile() -> int:
        async with connect(database.admin_url) as conn:
            return int(await conn.fetchval("SELECT count(*) FROM profiles WHERE id = $1", second))

    assert asyncio.run(second_profile()) == 0


async def test_without_hide_parameters_the_value_would_leak(migrated: DbHandle) -> None:
    """Control: proves the test above would catch a regression."""
    settings = _settings(migrated.api_url)
    options = {**engine_options(settings), "hide_parameters": False}
    url = settings.api_database_target().url
    leaky = create_async_engine(url, **options)
    safe = Database.from_settings(settings)
    try:
        for engine, leaks in ((leaky, True), (safe.engine, False)):
            with pytest.raises(DBAPIError) as excinfo:
                async with engine.connect() as conn:
                    await conn.execute(FAILING_SQL, {"personal": SENTINEL})
            assert (SENTINEL in str(excinfo.value)) is leaks
    finally:
        await leaky.dispose()
        await safe.dispose()


# --- P2-2 -----------------------------------------------------------------------


def _token_headers(
    settings: Settings, jwks: FakeJWKS, user: str, **claims: object
) -> dict[str, str]:
    key = generate_ec_keypair()
    key_id = f"key-{uuid4().hex[:8]}"
    jwks.add_key(key, key_id=key_id)
    token = create_access_token(
        key,
        settings,
        key_id=key_id,
        subject=user,
        email="newcomer@example.test",
        extra_claims=claims or None,
    )
    return {"Authorization": f"Bearer {token}"}


def test_bootstrap_stores_no_token_email_and_refuses_anonymous_sessions(
    fresh_database: Callable[[], DbHandle],
) -> None:
    database = fresh_database()
    command.upgrade(database.alembic_config(), "head")
    confirmed_looking, anonymous = uuid4(), uuid4()

    async def prepare() -> None:
        async with connect(database.admin_url) as conn:
            await conn.execute(
                "INSERT INTO auth.users (id) VALUES ($1), ($2)", confirmed_looking, anonymous
            )

    asyncio.run(prepare())

    settings = _settings(database.api_url)
    jwks = FakeJWKS()
    application = create_app(
        settings,
        auth_service=SupabaseAuthService(settings, jwks_fetcher=jwks),
        database=Database.from_settings(settings),
    )
    with TestClient(application) as client:
        created = client.post(
            f"{API}/me/bootstrap",
            json={"full_name": "Synthetic Parent"},
            headers=_token_headers(
                settings,
                jwks,
                str(confirmed_looking),
                is_anonymous=False,
                user_metadata={"email_verified": True},
            ),
        )
        refused = client.post(
            f"{API}/me/bootstrap",
            json={"full_name": "Synthetic Anonymous"},
            headers=_token_headers(settings, jwks, str(anonymous), is_anonymous=True),
        )

    assert created.status_code == 201
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "anonymous_not_allowed"

    async def rows() -> tuple[object, int, int]:
        async with connect(database.admin_url) as conn:
            email = await conn.fetchval(
                "SELECT email FROM profiles WHERE id = $1", confirmed_looking
            )
            profiles = await conn.fetchval("SELECT count(*) FROM profiles WHERE id = $1", anonymous)
            anchors = await conn.fetchval(
                "SELECT count(*) FROM identity_anchor.auth_users WHERE id = $1", anonymous
            )
            return email, profiles, anchors

    email, anonymous_profiles, anonymous_anchors = asyncio.run(rows())
    assert email is None
    assert (anonymous_profiles, anonymous_anchors) == (0, 0)


# --- P3-7 -----------------------------------------------------------------------


def _config(url: str) -> Config:
    config = Config(str(ROOT / "alembic.ini"))
    config.attributes["database_url"] = url
    return config


def _current(database: DbHandle) -> object:
    async def run() -> object:
        async with connect(database.admin_url) as conn:
            return await conn.fetchval("SELECT version_num FROM alembic_version")

    return asyncio.run(run())


@pytest.mark.parametrize("role", ["supabase_postgres_emu", "dinsii_api"])
def test_alembic_refuses_other_roles_for_upgrade_and_downgrade(
    fresh_database: Callable[[], DbHandle], role: str
) -> None:
    database = fresh_database()
    url = database.platform_admin_url if role == "supabase_postgres_emu" else database.api_url
    command.upgrade(database.alembic_config(), "000_baseline")

    with pytest.raises(RuntimeError, match="migrations run only as dinsii_migrator") as up:
        command.upgrade(_config(url), "001_identity")
    assert role in str(up.value)
    assert _current(database) == "000_baseline"

    command.upgrade(database.alembic_config(), "head")
    with pytest.raises(RuntimeError, match="migrations run only as dinsii_migrator"):
        command.downgrade(_config(url), "-1")
    assert _current(database) == "009_student_binding"


def _guard_sql(revision: str) -> str:
    path = ROOT / "migrations" / "versions" / f"{revision}.py"
    spec = importlib.util.spec_from_file_location(f"guard_{revision}", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return str(module.REQUIRE_MIGRATOR_SQL)


@pytest.mark.parametrize(
    "revision",
    [
        "001_identity",
        "002_platform",
        "003_rls",
        "004_curriculum",
        "005_lesson_content",
        "006_people_admin",
        "007_learning",
        "008_consent_revocation",
        "009_student_binding",
    ],
)
async def test_migration_sql_refuses_other_roles_itself(migrated: DbHandle, revision: str) -> None:
    """Covers SQL rendered with `alembic upgrade --sql` and run by hand."""
    sql = _guard_sql(revision)
    for url in (migrated.platform_admin_url, migrated.api_url):
        async with connect(url) as conn:
            with pytest.raises(asyncpg.InsufficientPrivilegeError, match=revision):
                await conn.execute(sql)
    async with connect(migrated.migrator_url) as conn:
        await conn.execute(sql)  # the migrator passes


# --- P3-8 -----------------------------------------------------------------------


@pytest.fixture
async def database(migrated: DbHandle) -> AsyncIterator[Database]:
    db = Database.from_settings(_settings(migrated.api_url))
    try:
        yield db
    finally:
        await db.dispose()


async def test_lockout_rows_hold_keyed_digests_and_rotation_starts_afresh(
    database: Database, migrated: DbHandle
) -> None:
    import hashlib

    username = f"syn_{uuid4().hex[:8]}"
    ip = f"198.51.100.{uuid4().int % 250}"
    current = LoginLockout(database, KEY)
    for _ in range(USERNAME_MAX_FAILURES):
        await current.record_failure(username, ip)
    assert await current.retry_after_seconds(username, f"192.0.2.{uuid4().int % 250}") is not None

    async with connect(migrated.admin_url) as conn:
        buckets = {
            row["bucket"]
            for row in await conn.fetch(
                "SELECT bucket FROM login_attempts WHERE bucket = ANY ($1::text[])",
                [username_bucket(username, KEY), username_bucket(username, OTHER_KEY)],
            )
        }
        unkeyed = await conn.fetchval(
            "SELECT count(*) FROM login_attempts WHERE bucket LIKE '%' || $1 || '%' "
            "OR bucket LIKE '%' || $2 || '%' OR bucket LIKE '%' || $3 || '%'",
            username,
            hashlib.sha256(username.encode()).hexdigest(),
            hashlib.sha256(ip.encode()).hexdigest(),
        )
    assert buckets == {username_bucket(username, KEY)}
    assert unkeyed == 0  # neither the raw values nor their plain hashes are stored

    # Key rotation: the old lock is not found under the new key.
    rotated = LoginLockout(database, OTHER_KEY)
    assert await rotated.retry_after_seconds(username, f"192.0.2.{uuid4().int % 250}") is None
