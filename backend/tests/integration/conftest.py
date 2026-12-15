"""Harness for tests against a real, disposable, local PostgreSQL 17.

Enable with:
    DINSII_TEST_PG_ADMIN_URL=postgresql://postgres:<password>@127.0.0.1:55432/postgres

Required in CI: when DINSII_REQUIRE_DB_TESTS=1 (set by the root .github/workflows/backend.yml)
or the standard CI / GITHUB_ACTIONS variables are true, a missing admin URL
FAILS every database test instead of skipping it, so a broken CI setup can never
turn the whole suite into green skips. Locally the suite still skips.

Safety rules (fail closed):
* Only this variable is read. Nothing falls back to .env or to any Supabase setting.
* Only loopback hosts are accepted, and any URL mentioning "supabase" is refused.
* Every session works in its own new database (``dinsii_test_<random>``), created
  and dropped here. Roles are cluster-wide: the bootstrap creates them once and
  the harness sets fresh random passwords for this cluster only.

Which role does what:
* The superuser plays the Supabase platform (``supabase_admin``): it creates the
  database, runs the Supabase-like stubs, and seeds synthetic fixtures. A
  superuser bypasses RLS, so it never validates RLS.
* ``supabase_postgres_emu`` (a NON-superuser, like Supabase's ``postgres``) runs
  scripts/db_bootstrap.sql, so the bootstrap is always tested the way it must
  run on Supabase, never only as a superuser.
* Alembic runs as ``dinsii_migrator``.
* Every RLS and permission assertion connects as ``dinsii_api`` (optionally
  switching to ``dinsii_system`` with SET LOCAL ROLE), exactly like the API.
"""

from __future__ import annotations

import asyncio
import importlib.util
import os
import secrets
from collections.abc import AsyncIterator, Callable, Iterator, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit, urlunsplit
from uuid import UUID

import asyncpg
import pytest
from alembic import command
from alembic.config import Config

from tests.integration.learning_support import LearningDb, lesson_key, seed_attempts
from tests.integration.world import World, seed_learning_world, seed_world

ROOT = Path(__file__).resolve().parents[2]
ADMIN_URL_ENV = "DINSII_TEST_PG_ADMIN_URL"
REQUIRE_DB_TESTS_ENV = "DINSII_REQUIRE_DB_TESTS"
_TRUTHY = frozenset({"1", "true", "yes"})
LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
STUBS_SQL = (ROOT / "tests" / "bootstrap" / "00_supabase_stubs.sql").read_text(encoding="utf-8")
BOOTSTRAP_SQL = (ROOT / "scripts" / "db_bootstrap.sql").read_text(encoding="utf-8")
PLATFORM_ADMIN = "supabase_postgres_emu"


def _load_scram_module() -> Any:
    spec = importlib.util.spec_from_file_location(
        "dinsii_scram_verifier", ROOT / "scripts" / "scram_verifier.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


scram = _load_scram_module()

# A role created by a CREATEROLE non-superuser is granted to its creator WITH
# ADMIN, without INHERIT or SET (PostgreSQL 16+). On a reused local cluster the
# dinsii roles may predate the emulated administrator; give it exactly that
# membership so the bootstrap sees what it would see on Supabase.
ADMIN_OPTION_SQL = f"""
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['dinsii_migrator', 'dinsii_api', 'dinsii_system'] LOOP
    IF to_regrole(r) IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM pg_auth_members m
        WHERE m.roleid = to_regrole(r) AND m.member = '{PLATFORM_ADMIN}'::regrole
          AND m.admin_option) THEN
      EXECUTE format('GRANT %I TO {PLATFORM_ADMIN} WITH ADMIN TRUE, INHERIT FALSE, SET FALSE', r);
    END IF;
  END LOOP;
END
$$
"""


def database_suite_required(environ: Mapping[str, str]) -> bool:
    """True in CI: the database suite must run, never skip."""
    return any(
        environ.get(name, "").strip().lower() in _TRUTHY
        for name in (REQUIRE_DB_TESTS_ENV, "CI", "GITHUB_ACTIONS")
    )


def _admin_url() -> str:
    raw = os.environ.get(ADMIN_URL_ENV, "").strip()
    if not raw and database_suite_required(os.environ):
        pytest.fail(
            f"{ADMIN_URL_ENV} is not set, but the database suite is required here "
            f"({REQUIRE_DB_TESTS_ENV}, CI or GITHUB_ACTIONS). Refusing to skip it."
        )
    if not raw:
        pytest.skip(
            f"Set {ADMIN_URL_ENV}=postgresql://postgres:<password>@127.0.0.1:55432/postgres "
            "to run the database tests (disposable local PostgreSQL 17 only)."
        )
    parts = urlsplit(raw)
    if parts.scheme not in {"postgresql", "postgres"}:
        pytest.fail(f"{ADMIN_URL_ENV} must be a postgresql:// URL.")
    if parts.hostname not in LOOPBACK_HOSTS or "supabase" in raw.lower():
        pytest.fail(f"{ADMIN_URL_ENV} must point at a loopback host; refusing to continue.")
    return raw


def with_database(url: str, database: str) -> str:
    parts = urlsplit(url)
    return urlunsplit((parts.scheme, parts.netloc, f"/{database}", parts.query, ""))


def with_login(url: str, user: str, password: str, database: str) -> str:
    parts = urlsplit(url)
    host = parts.hostname or "127.0.0.1"
    if ":" in host:
        host = f"[{host}]"
    port = f":{parts.port}" if parts.port else ""
    netloc = f"{quote(user)}:{quote(password)}@{host}{port}"
    return urlunsplit(("postgresql", netloc, f"/{database}", "", ""))


def bootstrap_sql(migrator_verifier: str, api_verifier: str) -> str:
    """scripts/db_bootstrap.sql without psql meta-commands, variables filled in.

    The values are SCRAM verifiers (base64 and fixed punctuation, no quotes) or,
    in negative tests, random hex, so quoting them as literals is safe.
    """
    for value in (migrator_verifier, api_verifier):
        assert "'" not in value and "\\" not in value
    lines = [line for line in BOOTSTRAP_SQL.splitlines() if not line.lstrip().startswith("\\")]
    sql = "\n".join(lines)
    return sql.replace(":'migrator_verifier'", f"'{migrator_verifier}'").replace(
        ":'api_verifier'", f"'{api_verifier}'"
    )


@dataclass
class DbHandle:
    name: str
    admin_url: str
    migrator_url: str
    api_url: str
    platform_admin_url: str
    world: World | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    def alembic_config(self) -> Config:
        config = Config(str(ROOT / "alembic.ini"))
        config.attributes["database_url"] = self.migrator_url
        return config


@dataclass(frozen=True)
class Passwords:
    migrator: str
    api: str
    platform_admin: str

    @property
    def migrator_verifier(self) -> str:
        return str(scram.scram_sha256_verifier(self.migrator))

    @property
    def api_verifier(self) -> str:
        return str(scram.scram_sha256_verifier(self.api))


@pytest.fixture(scope="session")
def admin_url() -> str:
    return _admin_url()


@pytest.fixture(scope="session")
def passwords() -> Passwords:
    return Passwords(
        migrator=secrets.token_hex(24),
        api=secrets.token_hex(24),
        platform_admin=secrets.token_hex(24),
    )


async def prepare_platform(db_admin: str, passwords: Passwords) -> None:
    """As the superuser: Supabase-like stubs, emulated administrator's login."""
    conn = await asyncpg.connect(db_admin)
    try:
        await conn.execute(STUBS_SQL)
        verifier = scram.scram_sha256_verifier(passwords.platform_admin)
        await conn.execute(f"ALTER ROLE {PLATFORM_ADMIN} PASSWORD '{verifier}'")
        await conn.execute(ADMIN_OPTION_SQL)
    finally:
        await conn.close()


async def run_bootstrap(url: str, migrator_verifier: str, api_verifier: str) -> None:
    conn = await asyncpg.connect(url)
    try:
        await conn.execute(bootstrap_sql(migrator_verifier, api_verifier))
    finally:
        await conn.close()


async def _create_database(admin: str, passwords: Passwords, *, bootstrap: bool = True) -> DbHandle:
    name = f"dinsii_test_{secrets.token_hex(6)}"
    conn = await asyncpg.connect(admin)
    try:
        await conn.execute(f'CREATE DATABASE "{name}"')
    finally:
        await conn.close()

    db_admin = with_database(admin, name)
    platform_admin_url = with_login(admin, PLATFORM_ADMIN, passwords.platform_admin, name)
    if bootstrap:
        await prepare_platform(db_admin, passwords)
        await run_bootstrap(platform_admin_url, passwords.migrator_verifier, passwords.api_verifier)
        # Roles are cluster-wide and survive between sessions (the bootstrap
        # never changes existing passwords); give them this session's.
        conn = await asyncpg.connect(db_admin)
        try:
            await conn.execute(
                f"ALTER ROLE dinsii_migrator PASSWORD '{passwords.migrator_verifier}'"
            )
            await conn.execute(f"ALTER ROLE dinsii_api PASSWORD '{passwords.api_verifier}'")
        finally:
            await conn.close()

    return DbHandle(
        name=name,
        admin_url=db_admin,
        migrator_url=with_login(admin, "dinsii_migrator", passwords.migrator, name),
        api_url=with_login(admin, "dinsii_api", passwords.api, name),
        platform_admin_url=platform_admin_url,
    )


async def _drop_database(admin: str, name: str) -> None:
    conn = await asyncpg.connect(admin)
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
    finally:
        await conn.close()


@pytest.fixture
def fresh_database(admin_url: str, passwords: Passwords) -> Iterator[Callable[..., DbHandle]]:
    """Factory for empty databases (no migrations applied).

    Bootstrapped by the emulated Supabase administrator unless
    ``bootstrap=False``, which leaves a bare database for bootstrap tests.
    """
    created: list[str] = []

    def factory(*, bootstrap: bool = True) -> DbHandle:
        database = asyncio.run(_create_database(admin_url, passwords, bootstrap=bootstrap))
        created.append(database.name)
        return database

    yield factory
    for name in created:
        asyncio.run(_drop_database(admin_url, name))


@pytest.fixture(scope="session")
def migrated(admin_url: str, passwords: Passwords) -> Iterator[DbHandle]:
    """One database at head with the synthetic world, shared read-mostly.

    Tests that write must do so inside a transaction they roll back.
    """
    database = asyncio.run(_create_database(admin_url, passwords))
    try:
        command.upgrade(database.alembic_config(), "head")
        database.world = asyncio.run(seed_world(database.admin_url))
        yield database
    finally:
        asyncio.run(_drop_database(admin_url, database.name))


async def _seed_learning(database: DbHandle) -> LearningDb:
    world = await seed_world(database.admin_url)
    learning = await seed_learning_world(database.admin_url, world)
    keys_pub = await lesson_key(database.admin_url, world.k_pub)
    keys_orgb = await lesson_key(database.admin_url, world.k_orgb)
    attempts = await seed_attempts(database.admin_url, database.api_url, world, keys_pub)
    return LearningDb(
        admin_url=database.admin_url,
        migrator_url=database.migrator_url,
        api_url=database.api_url,
        world=world,
        learning=learning,
        keys_pub=keys_pub,
        keys_orgb=keys_orgb,
        attempts=attempts,
    )


@pytest.fixture(scope="session")
def learning_db(admin_url: str, passwords: Passwords) -> Iterator[LearningDb]:
    """A second database at head for the 007 tests (seed_world plus the learning
    additions and four attempts committed through the submit flow).

    Separate from ``migrated`` so the counts other tests rely on do not change.
    Tests that write must roll back.
    """
    database = asyncio.run(_create_database(admin_url, passwords))
    try:
        command.upgrade(database.alembic_config(), "head")
        yield asyncio.run(_seed_learning(database))
    finally:
        asyncio.run(_drop_database(admin_url, database.name))


@pytest.fixture
def world(migrated: DbHandle) -> World:
    assert migrated.world is not None
    return migrated.world


@asynccontextmanager
async def connect(url: str) -> AsyncIterator[asyncpg.Connection]:
    conn = await asyncpg.connect(url)
    try:
        yield conn
    finally:
        await conn.close()


@asynccontextmanager
async def api_tx(
    database: DbHandle, user_id: UUID | None = None, *, system: bool = False
) -> AsyncIterator[asyncpg.Connection]:
    """A transaction as dinsii_api with the request context set, always rolled back."""
    async with connect(database.api_url) as conn:
        transaction = conn.transaction()
        await transaction.start()
        try:
            if user_id is not None:
                await conn.execute("SELECT set_config('app.user_id', $1, true)", str(user_id))
            if system:
                await conn.execute("SET LOCAL ROLE dinsii_system")
            yield conn
        finally:
            await transaction.rollback()


@asynccontextmanager
async def admin_tx(database: DbHandle) -> AsyncIterator[asyncpg.Connection]:
    """A superuser transaction for constraint tests, always rolled back."""
    async with connect(database.admin_url) as conn:
        transaction = conn.transaction()
        await transaction.start()
        try:
            yield conn
        finally:
            await transaction.rollback()
