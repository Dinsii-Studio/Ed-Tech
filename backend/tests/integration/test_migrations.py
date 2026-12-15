"""Alembic: empty -> head, step by step with data, downgrade, refusal of privileged roles."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from uuid import uuid4

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy.exc import DBAPIError

from tests.integration.catalog_snapshot import differences, snapshot
from tests.integration.conftest import ROOT, DbHandle

pytestmark = pytest.mark.integration

APP_TABLES = {
    "organizations", "profiles", "user_roles", "boards", "grades", "languages", "students",
    "parent_student_links", "invitations", "consent_documents", "consents", "audit_log",
    "idempotency_keys", "config_items", "config_versions", "config_epoch", "activity_log",
    "login_attempts", "subjects", "chapters", "concepts", "chapter_concepts",
    "concept_prerequisites", "concept_videos", "concept_key_points", "questions",
    "question_options", "quiz_attempts", "quiz_attempt_answers",
}  # fmt: skip


def _tables(database: DbHandle) -> set[str]:
    async def fetch() -> set[str]:
        conn = await asyncpg.connect(database.admin_url)
        try:
            rows = await conn.fetch(
                "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition"
            )
        finally:
            await conn.close()
        return {row["relname"] for row in rows} - {"alembic_version"}

    return asyncio.run(fetch())


def _current(database: DbHandle) -> str | None:
    async def fetch() -> str | None:
        conn = await asyncpg.connect(database.admin_url)
        try:
            return await conn.fetchval("SELECT version_num FROM alembic_version")
        finally:
            await conn.close()

    return asyncio.run(fetch())


def test_alembic_history_is_consistent() -> None:
    script = ScriptDirectory.from_config(Config(str(ROOT / "alembic.ini")))
    assert script.get_heads() == ["007_learning"]
    assert len(script.get_bases()) == 1


def test_empty_database_to_head(fresh_database: Callable[..., DbHandle]) -> None:
    database = fresh_database()
    command.upgrade(database.alembic_config(), "head")
    assert _current(database) == "007_learning"
    assert _tables(database) == APP_TABLES


def test_each_revision_upgrades_from_the_previous_one_with_data(
    fresh_database: Callable[..., DbHandle],
) -> None:
    database = fresh_database()
    config = database.alembic_config()
    for revision in ("000_baseline", "001_identity", "002_platform", "003_rls"):
        command.upgrade(config, revision)
        assert _current(database) == revision

    # Seed rows at 003 so that 004 runs against a populated database.
    async def seed() -> None:
        conn = await asyncpg.connect(database.admin_url)
        try:
            user = uuid4()
            await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", user)
            await conn.execute("INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", user)
            await conn.execute(
                "INSERT INTO profiles (id, full_name) VALUES ($1, 'Synthetic Upgrade')", user
            )
            await conn.execute(
                "INSERT INTO boards (code, name_en, status) VALUES ('CBSE', 'CBSE', 'published')"
            )
        finally:
            await conn.close()

    asyncio.run(seed())
    command.upgrade(config, "004_curriculum")
    assert _current(database) == "004_curriculum"
    command.upgrade(config, "005_lesson_content")
    assert _current(database) == "005_lesson_content"
    command.upgrade(config, "006_people_admin")
    assert _current(database) == "006_people_admin"
    command.upgrade(config, "007_learning")
    assert _current(database) == "007_learning"
    assert _tables(database) == APP_TABLES


def test_downgrade_to_base_and_upgrade_again(fresh_database: Callable[..., DbHandle]) -> None:
    database = fresh_database()
    config = database.alembic_config()
    command.upgrade(config, "head")
    command.downgrade(config, "base")
    assert _tables(database) == set()
    assert _current(database) is None

    command.upgrade(config, "head")
    assert _tables(database) == APP_TABLES


def test_one_step_downgrade_and_back(fresh_database: Callable[..., DbHandle]) -> None:
    database = fresh_database()
    config = database.alembic_config()
    command.upgrade(config, "head")
    command.downgrade(config, "-1")
    assert _current(database) == "006_people_admin"
    assert _tables(database) == APP_TABLES - {"quiz_attempts", "quiz_attempt_answers"}
    command.downgrade(config, "-1")
    assert _current(database) == "005_lesson_content"
    command.downgrade(config, "-1")
    assert _current(database) == "004_curriculum"
    assert "concept_videos" not in _tables(database)
    assert "subjects" in _tables(database)
    command.upgrade(config, "head")
    assert _current(database) == "007_learning"


def test_t01_007_upgrade_downgrade_upgrade_is_identical(
    fresh_database: Callable[..., DbHandle],
) -> None:
    database = fresh_database()
    config = database.alembic_config()
    command.upgrade(config, "006_people_admin")
    command.upgrade(config, "007_learning")
    first = asyncio.run(snapshot(database.admin_url))
    command.downgrade(config, "006_people_admin")
    assert _current(database) == "006_people_admin"
    assert {"quiz_attempts", "quiz_attempt_answers"}.isdisjoint(_tables(database))
    command.upgrade(config, "007_learning")
    assert _current(database) == "007_learning"
    assert differences(first, asyncio.run(snapshot(database.admin_url))) == {}


def test_007_refuses_a_server_older_than_postgresql_15() -> None:
    """The security_invoker view needs PostgreSQL 15; the guard runs right after the role check."""
    source = (ROOT / "migrations" / "versions" / "007_learning.py").read_text(encoding="utf-8")
    assert "current_setting('server_version_num')::integer < 150000" in source
    upgrade = source.split("def upgrade() -> None:", 1)[1].split("def downgrade", 1)[0]
    lines = [line.strip() for line in upgrade.strip().splitlines()]
    assert lines[:2] == ["op.execute(REQUIRE_MIGRATOR_SQL)", "op.execute(REQUIRE_PG15_SQL)"]


def test_migrations_refuse_a_superuser(
    fresh_database: Callable[..., DbHandle], admin_url: str
) -> None:
    database = fresh_database()
    config = Config(str(ROOT / "alembic.ini"))
    config.attributes["database_url"] = database.admin_url
    with pytest.raises(RuntimeError, match="Refusing to migrate"):
        command.upgrade(config, "head")


# --- Migration 000 verifies schema app; it never creates it -------------------


def _admin_execute(database: DbHandle, sql: str) -> None:
    async def run() -> None:
        conn = await asyncpg.connect(database.admin_url)
        try:
            await conn.execute(sql)
        finally:
            await conn.close()

    asyncio.run(run())


def _fetchval(database: DbHandle, sql: str) -> object:
    async def run() -> object:
        conn = await asyncpg.connect(database.admin_url)
        try:
            return await conn.fetchval(sql)
        finally:
            await conn.close()

    return asyncio.run(run())


def test_migrator_has_no_database_create(fresh_database: Callable[..., DbHandle]) -> None:
    database = fresh_database()
    assert (
        _fetchval(
            database,
            "SELECT has_database_privilege('dinsii_migrator', current_database(), 'CREATE')",
        )
        is False
    )


def test_baseline_refuses_a_missing_app_schema(fresh_database: Callable[..., DbHandle]) -> None:
    database = fresh_database()
    _admin_execute(database, "DROP SCHEMA app")
    with pytest.raises(DBAPIError, match="schema app does not exist"):
        command.upgrade(database.alembic_config(), "000_baseline")
    # Nothing was created: no schema, no functions, no version row.
    assert _fetchval(database, "SELECT to_regnamespace('app')") is None
    assert _fetchval(database, "SELECT to_regclass('public.alembic_version')") is None or (
        _fetchval(database, "SELECT count(*) FROM alembic_version") == 0
    )


@pytest.mark.parametrize("wrong_owner", ["supabase_postgres_emu", "dinsii_api"])
def test_baseline_refuses_an_app_schema_with_the_wrong_owner(
    fresh_database: Callable[..., DbHandle], wrong_owner: str
) -> None:
    database = fresh_database()
    _admin_execute(database, f"ALTER SCHEMA app OWNER TO {wrong_owner}")
    with pytest.raises(DBAPIError, match="must be owned by dinsii_migrator"):
        command.upgrade(database.alembic_config(), "000_baseline")
    assert (
        _fetchval(
            database,
            "SELECT count(*) FROM pg_proc WHERE pronamespace = 'app'::regnamespace",
        )
        == 0
    )


def test_identity_migration_refuses_a_missing_anchor(
    fresh_database: Callable[..., DbHandle],
) -> None:
    database = fresh_database()
    _admin_execute(database, "DROP SCHEMA identity_anchor CASCADE")
    config = database.alembic_config()
    command.upgrade(config, "000_baseline")
    with pytest.raises(DBAPIError, match="identity_anchor.auth_users does not exist"):
        command.upgrade(config, "001_identity")
    assert _current(database) == "000_baseline"
    assert _fetchval(database, "SELECT to_regclass('public.profiles')") is None


def test_downgrading_rls_removes_the_profile_column_grants(
    fresh_database: Callable[..., DbHandle],
) -> None:
    database = fresh_database()
    config = database.alembic_config()
    command.upgrade(config, "003_rls")
    sql = (
        "SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass "
        "AND attacl IS NOT NULL"
    )
    assert _fetchval(database, sql) == 5
    command.downgrade(config, "002_platform")
    assert _fetchval(database, sql) == 0
    assert (
        _fetchval(
            database,
            "SELECT count(*) FROM pg_policy WHERE polrelid = 'public.profiles'::regclass",
        )
        == 0
    )
    command.upgrade(config, "head")
    assert _current(database) == "007_learning"
