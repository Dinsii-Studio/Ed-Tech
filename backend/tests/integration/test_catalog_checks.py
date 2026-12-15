"""docs/db-checks.sql (every check returns zero rows) and role properties."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable

import asyncpg
import pytest
from alembic import command

from tests.integration.catalog_snapshot import differences, snapshot
from tests.integration.conftest import ROOT, DbHandle, admin_tx, api_tx, connect
from tests.integration.world import World

pytestmark = pytest.mark.integration

CHECKS_FILE = ROOT / "docs" / "db-checks.sql"


def _blocks(kind: str) -> list[tuple[str, str]]:
    """The "-- check:" (must return zero rows) or "-- info:" (informational) blocks."""
    text = CHECKS_FILE.read_text(encoding="utf-8")
    text = text.split("\n-- Deferred until migration 005", 1)[0]
    parts = re.split(r"^-- (check|info): (\S+)\s*$", text, flags=re.MULTILINE)
    # parts = [preamble, kind1, name1, body1, kind2, name2, body2, ...]
    return [
        (parts[i + 1], parts[i + 2].strip()) for i in range(1, len(parts), 3) if parts[i] == kind
    ]


def _checks() -> list[tuple[str, str]]:
    return _blocks("check")


CHECK_SQL = dict(_checks())
INFO_SQL = dict(_blocks("info"))


def _statements(text: str) -> str:
    return "\n".join(
        line for line in text.splitlines() if line.strip() and not line.startswith("--")
    )


def _session_sql() -> tuple[str, str]:
    """What the file runs before its first block and after its last one."""
    text = CHECKS_FILE.read_text(encoding="utf-8")
    head = re.split(r"^-- (?:check|info): ", text, maxsplit=1, flags=re.MULTILINE)[0]
    # The rest of the "-- Deferred" marker line is comment, not code.
    tail = text.split("\n-- Deferred until migration 005", 1)[1].split("\n", 1)[1]
    return _statements(head), _statements(tail)


PRELUDE, EPILOGUE = _session_sql()
PINNED_PATH = "pg_catalog, pg_temp"


async def _fetch_as_the_file_runs(conn: asyncpg.Connection, sql: str) -> list[asyncpg.Record]:
    """One block, inside the file's own READ ONLY transaction and search_path pin."""
    await conn.execute(PRELUDE)
    try:
        return await conn.fetch(sql)
    finally:
        await conn.execute(EPILOGUE)


# The checks that scan schema public, limited to Dinsii relations (dinsii_rel).
SCOPED_CHECKS = (
    "tables_without_forced_rls",
    "tables_without_policies",
    "supabase_api_roles_hold_table_rights",
    "column_grants_to_api_roles_or_public",
    "partitions_with_direct_grants",
    "application_objects_not_owned_by_migrator",
    "security_definer_functions",
    "profiles_not_anchored",
)


def test_checks_file_is_parsed() -> None:
    names = [name for name, _ in _checks()]
    assert len(names) == 33
    assert len(names) == len(set(names))
    assert list(INFO_SQL) == ["unrelated_public_objects"]
    assert set(SCOPED_CHECKS) <= set(names)


@pytest.mark.parametrize(("name", "sql"), _checks(), ids=[name for name, _ in _checks()])
async def test_db_check_returns_zero_rows(migrated: DbHandle, name: str, sql: str) -> None:
    async with connect(migrated.migrator_url) as conn:
        rows = await _fetch_as_the_file_runs(conn, sql)
    assert rows == [], f"{name}: {[dict(row) for row in rows]}"


async def test_info_block_lists_nothing_on_a_dinsii_only_database(migrated: DbHandle) -> None:
    async with connect(migrated.migrator_url) as conn:
        rows = await _fetch_as_the_file_runs(conn, INFO_SQL["unrelated_public_objects"])
    assert rows == [], [dict(row) for row in rows]


async def test_the_file_runs_read_only_with_a_pinned_search_path(migrated: DbHandle) -> None:
    async with connect(migrated.migrator_url) as conn:
        default_path = await conn.fetchval("SHOW search_path")
        await conn.execute(PRELUDE)
        try:
            assert await conn.fetchval("SHOW search_path") == PINNED_PATH
            assert await conn.fetchval("SHOW transaction_read_only") == "on"
            with pytest.raises(asyncpg.ReadOnlySQLTransactionError):
                await conn.execute("CREATE TABLE public.probe_read_only (id int)")
        finally:
            await conn.execute(EPILOGUE)
        # ROLLBACK ends the transaction and SET LOCAL goes with it.
        assert not conn.is_in_transaction()
        assert await conn.fetchval("SHOW search_path") == default_path
        assert await conn.fetchval("SELECT to_regclass('public.probe_read_only')") is None


async def test_a_planted_operator_in_public_cannot_change_a_finding(migrated: DbHandle) -> None:
    """An =(oid, regrole) in public outranks the catalog operator unless the path is pinned.

    The finding is real (INHERIT on the api -> system membership). Under an
    ordinary search_path the planted operator rewrites it into a false
    "missing" row; under the file's pin the true finding is reported.
    """
    check = CHECK_SQL["api_system_membership_not_set_only"]
    async with admin_tx(migrated) as conn:
        superuser = await _bootstrap_superuser(conn)
        await conn.execute("GRANT dinsii_system TO dinsii_api WITH INHERIT TRUE")
        await conn.execute(
            "CREATE FUNCTION public.probe_never(oid, regrole) RETURNS boolean "
            "LANGUAGE sql IMMUTABLE AS 'SELECT false'; "
            "CREATE OPERATOR public.= (LEFTARG = oid, RIGHTARG = regrole, "
            "FUNCTION = public.probe_never)"
        )
        await conn.execute('SET LOCAL search_path = "$user", public')
        hijacked = [tuple(row) for row in await conn.fetch(check)]
        await conn.execute(PRELUDE.splitlines()[1])  # the file's SET LOCAL search_path
        pinned = [tuple(row) for row in await conn.fetch(check)]
    assert hijacked == [("missing: dinsii_api is not a member of dinsii_system", None)]
    assert pinned == [("options must be SET only, found: INHERIT", superuser)]


async def _first_columns(conn: asyncpg.Connection, sql: str) -> set[str]:
    return {str(row[0]) for row in await conn.fetch(sql)}


# Objects another tenant of schema public might own on Supabase (for example the
# legacy attendance tables): no RLS, broad grants to the API roles, a partition
# with a direct grant, a SECURITY DEFINER function. None of them is Dinsii's.
UNRELATED_OBJECTS_SQL = """
CREATE TABLE public.attendance (id integer PRIMARY KEY, student text);
CREATE SEQUENCE public.attendance_seq OWNED BY public.attendance.id;
GRANT ALL ON public.attendance TO anon, authenticated, service_role, PUBLIC;
GRANT UPDATE (student) ON public.attendance TO anon;
CREATE TABLE public.attendance_log (at date) PARTITION BY RANGE (at);
CREATE TABLE public.attendance_log_2026 PARTITION OF public.attendance_log
    FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
GRANT SELECT ON public.attendance_log_2026 TO anon;
CREATE VIEW public.attendance_view AS SELECT id FROM public.attendance;
CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER attendance_touch BEFORE INSERT ON public.attendance
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
CREATE TABLE public.attendance_members (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE);
"""


async def test_scoped_checks_ignore_unrelated_public_objects(migrated: DbHandle) -> None:
    """Unrelated objects in public are reported by the info block, not as findings."""
    async with admin_tx(migrated) as conn:
        await conn.execute(UNRELATED_OBJECTS_SQL)
        for name in SCOPED_CHECKS:
            rows = await conn.fetch(CHECK_SQL[name])
            assert rows == [], f"{name}: {[dict(row) for row in rows]}"
        info = await conn.fetch(INFO_SQL["unrelated_public_objects"])
    listed = {(row["object_type"], row["name"]) for row in info}
    assert listed == {
        ("relation", "attendance"),
        ("relation", "attendance_pkey"),
        ("relation", "attendance_seq"),
        ("relation", "attendance_log"),
        ("relation", "attendance_log_2026"),
        ("relation", "attendance_view"),
        ("relation", "attendance_members"),
        ("relation", "attendance_members_pkey"),
        ("function", "handle_new_user()"),
    }


# Dinsii objects that are wrong in ways the scoping must not hide: one owned by
# the migrator but missing from the explicit list, listed ones with the wrong
# owner, a table owned by dinsii_api, and SECURITY DEFINER functions that are
# Dinsii's by owner or by the trigger that runs them.
DINSII_MISCONFIGURED_SQL = """
CREATE TABLE public.unlisted_dinsii (id integer PRIMARY KEY);
ALTER TABLE public.unlisted_dinsii OWNER TO dinsii_migrator;
GRANT SELECT ON public.unlisted_dinsii TO anon;
GRANT UPDATE (id) ON public.unlisted_dinsii TO authenticated;
CREATE TABLE public.api_owned (id integer);
ALTER TABLE public.api_owned OWNER TO dinsii_api;
GRANT SELECT ON public.activity_log_2026_12 TO anon;
ALTER TABLE public.activity_log_2027_06 OWNER TO CURRENT_USER;
ALTER TABLE public.boards OWNER TO CURRENT_USER;
ALTER TABLE public.boards NO FORCE ROW LEVEL SECURITY;
CREATE FUNCTION public.dinsii_definer() RETURNS integer
    LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';
ALTER FUNCTION public.dinsii_definer() OWNER TO dinsii_migrator;
CREATE FUNCTION public.foreign_trigger_fn() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER boards_foreign BEFORE INSERT ON public.boards
    FOR EACH ROW EXECUTE FUNCTION public.foreign_trigger_fn();
"""


async def test_dinsii_objects_cannot_escape_the_scoped_checks(migrated: DbHandle) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(DINSII_MISCONFIGURED_SQL)
        found = {name: await _first_columns(conn, CHECK_SQL[name]) for name in SCOPED_CHECKS}
        boards_indexes = await _first_columns(
            conn,
            "SELECT indexrelid::regclass::text FROM pg_index "
            "WHERE indrelid = 'public.boards'::regclass",
        )
        partition_indexes = await _first_columns(
            conn,
            "SELECT indexrelid::regclass::text FROM pg_index "
            "WHERE indrelid = 'public.activity_log_2027_06'::regclass",
        )
        info = await _first_columns(
            conn,
            f"SELECT name FROM ({INFO_SQL['unrelated_public_objects'].rstrip(';')}) i",
        )
    assert found["tables_without_forced_rls"] == {"unlisted_dinsii", "api_owned", "boards"}
    assert found["tables_without_policies"] == {"unlisted_dinsii", "api_owned"}
    assert found["supabase_api_roles_hold_table_rights"] == {
        "unlisted_dinsii",
        "activity_log_2026_12",
    }
    assert found["column_grants_to_api_roles_or_public"] == {"unlisted_dinsii"}
    assert found["partitions_with_direct_grants"] == {"activity_log_2026_12"}
    assert found["application_objects_not_owned_by_migrator"] == (
        {"api_owned", "boards", "activity_log_2027_06"} | boards_indexes | partition_indexes
    )
    assert boards_indexes and partition_indexes
    assert found["security_definer_functions"] == {"dinsii_definer()", "foreign_trigger_fn()"}
    # Not mistaken for unrelated objects (foreign_trigger_fn is listed there by
    # owner, and is still a finding above because a Dinsii trigger runs it).
    assert (
        not {"unlisted_dinsii", "api_owned", "boards", "activity_log_2027_06", "dinsii_definer()"}
        & info
    )


# --- profiles_not_anchored, scoped to Dinsii relations ------------------------------

PROFILES_ANCHOR_FK = (
    "SELECT conname FROM pg_constraint WHERE conrelid = 'public.profiles'::regclass "
    "AND contype = 'f' AND confrelid = 'identity_anchor.auth_users'::regclass"
)
DIRECT = " references auth.users directly"
NO_ANCHOR = "profiles has no validated RESTRICT foreign key to the identity anchor"


async def test_unrelated_table_referencing_auth_users_is_not_a_finding(
    migrated: DbHandle,
) -> None:
    """Another application in public may reference auth.users; that is not Dinsii's concern."""
    async with admin_tx(migrated) as conn:
        await conn.execute(
            "CREATE TABLE public.other_app_members ("
            "  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE)"
        )
        direct_fks = await conn.fetchval(
            "SELECT count(*) FROM pg_constraint k JOIN pg_class r ON r.oid = k.confrelid "
            "JOIN pg_namespace n ON n.oid = r.relnamespace "
            "WHERE k.conrelid = 'public.other_app_members'::regclass AND k.contype = 'f' "
            "AND n.nspname = 'auth' AND r.relname = 'users'"
        )
        rows = await conn.fetch(CHECK_SQL["profiles_not_anchored"])
        info = await _first_columns(
            conn, f"SELECT name FROM ({INFO_SQL['unrelated_public_objects'].rstrip(';')}) i"
        )
    assert direct_fks == 1  # the foreign key really exists
    assert rows == [], [dict(row) for row in rows]
    assert "other_app_members" in info


@pytest.mark.parametrize(
    ("setup", "flagged"),
    [
        pytest.param(
            # Listed and migrator-owned: Dinsii's own profiles table.
            "ALTER TABLE public.profiles ADD CONSTRAINT profiles_direct_auth "
            "FOREIGN KEY (id) REFERENCES auth.users(id) NOT VALID",
            "profiles",
            id="dinsii-profiles",
        ),
        pytest.param(
            # Caught by the list half: profiles with the wrong owner.
            "ALTER TABLE public.profiles OWNER TO CURRENT_USER; "
            "ALTER TABLE public.profiles ADD CONSTRAINT profiles_direct_auth "
            "FOREIGN KEY (id) REFERENCES auth.users(id) NOT VALID",
            "profiles",
            id="listed-but-wrong-owner",
        ),
        pytest.param(
            # Caught by the owner half: a migrator-owned table missing from the list.
            "CREATE TABLE public.unlisted_dinsii_users ("
            "  id uuid PRIMARY KEY REFERENCES auth.users(id)); "
            "ALTER TABLE public.unlisted_dinsii_users OWNER TO dinsii_migrator",
            "unlisted_dinsii_users",
            id="owned-but-unlisted",
        ),
    ],
)
async def test_dinsii_relation_referencing_auth_users_directly_is_flagged(
    migrated: DbHandle, setup: str, flagged: str
) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(setup)
        rows = await conn.fetch(CHECK_SQL["profiles_not_anchored"])
    assert [row["problem"] for row in rows] == [flagged + DIRECT]


@pytest.mark.parametrize(
    "replacement",
    [
        pytest.param(None, id="anchor-foreign-key-dropped"),
        pytest.param("CASCADE", id="anchor-foreign-key-cascades"),
        pytest.param("SET NULL", id="anchor-foreign-key-sets-null"),
    ],
)
async def test_identity_anchor_relationship_is_still_validated(
    migrated: DbHandle, replacement: str | None
) -> None:
    """The profiles -> identity_anchor.auth_users ON DELETE RESTRICT half is unchanged."""
    async with admin_tx(migrated) as conn:
        assert await conn.fetch(CHECK_SQL["profiles_not_anchored"]) == []
        name = await conn.fetchval(PROFILES_ANCHOR_FK)
        assert name is not None
        await conn.execute(f'ALTER TABLE public.profiles DROP CONSTRAINT "{name}"')
        if replacement is not None:
            await conn.execute(
                "ALTER TABLE public.profiles ADD CONSTRAINT profiles_anchor_changed "
                "FOREIGN KEY (id) REFERENCES identity_anchor.auth_users(id) "
                f"ON DELETE {replacement}"
            )
        rows = await conn.fetch(CHECK_SQL["profiles_not_anchored"])
    assert [row["problem"] for row in rows] == [NO_ANCHOR]


async def test_not_valid_identity_anchor_foreign_key_is_a_finding_until_validated(
    migrated: DbHandle,
) -> None:
    """References the anchor, ON DELETE RESTRICT, but NOT VALID: reported until validated."""
    async with admin_tx(migrated) as conn:
        name = await conn.fetchval(PROFILES_ANCHOR_FK)
        assert name is not None
        await conn.execute(f'ALTER TABLE public.profiles DROP CONSTRAINT "{name}"')
        await conn.execute(
            f'ALTER TABLE public.profiles ADD CONSTRAINT "{name}" '
            "FOREIGN KEY (id) REFERENCES identity_anchor.auth_users(id) "
            "ON DELETE RESTRICT NOT VALID"
        )
        state = await conn.fetchrow(
            "SELECT confdeltype::text AS deltype, convalidated FROM pg_constraint "
            "WHERE conrelid = 'public.profiles'::regclass AND conname = $1",
            name,
        )
        invalid = await conn.fetch(CHECK_SQL["profiles_not_anchored"])
        await conn.execute(f'ALTER TABLE public.profiles VALIDATE CONSTRAINT "{name}"')
        validated = await conn.fetch(CHECK_SQL["profiles_not_anchored"])
    assert (state["deltype"], state["convalidated"]) == ("r", False)
    assert sorted(row["problem"] for row in invalid) == sorted(
        [NO_ANCHOR, f"profiles foreign key {name} to the identity anchor is NOT VALID"]
    )
    assert validated == [], [dict(row) for row in validated]


# --- Runtime-role ownership, role attributes and memberships ------------------------
#
# Each case is planted inside a superuser transaction that is always rolled back:
# ALTER ROLE, CREATE ROLE, GRANT and ALTER DATABASE ... OWNER are transactional,
# so nothing leaks into the shared cluster.


async def _check_rows(conn: asyncpg.Connection, name: str) -> list[tuple[object, ...]]:
    # The file's own pin. It also makes pg_describe_object schema-qualify every
    # object outside pg_catalog. (A superuser transaction that has already
    # planted objects cannot become READ ONLY; that half is tested above.)
    await conn.execute(f"SET LOCAL search_path = {PINNED_PATH}")
    return [tuple(row) for row in await conn.fetch(CHECK_SQL[name])]


async def _bootstrap_superuser(conn: asyncpg.Connection) -> str:
    return str(await conn.fetchval("SELECT rolname FROM pg_roles WHERE oid = 10"))


@pytest.mark.parametrize(
    ("plant", "expected"),
    [
        pytest.param(
            "CREATE TABLE public.probe_owned (id int); "
            "ALTER TABLE public.probe_owned OWNER TO dinsii_api",
            ("dinsii_api", "table public.probe_owned"),
            id="table-in-public",
        ),
        pytest.param(
            "CREATE TABLE app.probe_owned (id int); "
            "ALTER TABLE app.probe_owned OWNER TO dinsii_system",
            ("dinsii_system", "table app.probe_owned"),
            id="table-in-app",
        ),
        pytest.param(
            "CREATE VIEW app.probe_view AS SELECT 1 AS one; "
            "ALTER VIEW app.probe_view OWNER TO dinsii_api",
            ("dinsii_api", "view app.probe_view"),
            id="view-in-app",
        ),
        pytest.param(
            "CREATE SEQUENCE public.probe_seq; "
            "ALTER SEQUENCE public.probe_seq OWNER TO dinsii_system",
            ("dinsii_system", "sequence public.probe_seq"),
            id="sequence",
        ),
        pytest.param(
            "CREATE FUNCTION public.probe_fn() RETURNS int LANGUAGE sql AS 'SELECT 1'; "
            "ALTER FUNCTION public.probe_fn() OWNER TO dinsii_api",
            ("dinsii_api", "function public.probe_fn()"),
            id="invoker-function-in-public",
        ),
        pytest.param(
            "CREATE PROCEDURE app.probe_proc() LANGUAGE sql AS 'SELECT 1'; "
            "ALTER PROCEDURE app.probe_proc() OWNER TO dinsii_system",
            # pg_describe_object describes a procedure as a function.
            ("dinsii_system", "function app.probe_proc()"),
            id="procedure-in-app",
        ),
        pytest.param(
            "CREATE SCHEMA probe_schema AUTHORIZATION dinsii_system",
            ("dinsii_system", "schema probe_schema"),
            id="schema",
        ),
        pytest.param(
            "CREATE TYPE public.probe_enum AS ENUM ('a'); "
            "ALTER TYPE public.probe_enum OWNER TO dinsii_api",
            ("dinsii_api", "type public.probe_enum"),
            id="enum-type",
        ),
        pytest.param(
            "CREATE DOMAIN app.probe_domain AS int; "
            "ALTER DOMAIN app.probe_domain OWNER TO dinsii_system",
            ("dinsii_system", "type app.probe_domain"),
            id="domain-in-app",
        ),
    ],
)
async def test_objects_owned_by_a_runtime_role_are_found_in_any_schema(
    migrated: DbHandle, plant: str, expected: tuple[str, str]
) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(plant)
        rows = await _check_rows(conn, "runtime_roles_own_objects")
    assert rows == [expected]


async def test_a_database_owned_by_a_runtime_role_is_found(migrated: DbHandle) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(f'ALTER DATABASE "{migrated.name}" OWNER TO dinsii_api')
        rows = await _check_rows(conn, "runtime_roles_own_objects")
    assert rows == [("dinsii_api", f"database {migrated.name}")]


async def test_grants_and_policies_naming_runtime_roles_are_not_ownership(
    migrated: DbHandle,
) -> None:
    """The migrated database grants to and has policies for both runtime roles."""
    async with connect(migrated.admin_url) as conn:
        references = await conn.fetchval(
            "SELECT count(*) FROM pg_shdepend WHERE deptype IN ('a', 'r') "
            "AND refobjid IN ('dinsii_api'::regrole, 'dinsii_system'::regrole)"
        )
    async with connect(migrated.migrator_url) as conn:
        rows = await conn.fetch(CHECK_SQL["runtime_roles_own_objects"])
    assert references > 0
    assert rows == []


@pytest.mark.parametrize(
    ("role", "attributes", "expected"),
    [
        ("dinsii_migrator", "INHERIT", "INHERIT"),
        ("dinsii_api", "INHERIT", "INHERIT"),
        ("dinsii_system", "INHERIT", "INHERIT"),
        ("dinsii_api", "REPLICATION", "REPLICATION"),
        ("dinsii_system", "SUPERUSER", "SUPERUSER"),
        ("dinsii_migrator", "BYPASSRLS", "BYPASSRLS"),
        ("dinsii_api", "CREATEDB", "CREATEDB"),
        ("dinsii_system", "CREATEROLE", "CREATEROLE"),
        ("dinsii_api", "CREATEDB REPLICATION INHERIT", "CREATEDB, REPLICATION, INHERIT"),
    ],
)
async def test_unsafe_role_attributes_are_named(
    migrated: DbHandle, role: str, attributes: str, expected: str
) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(f"ALTER ROLE {role} {attributes}")
        rows = await _check_rows(conn, "dinsii_roles_missing_or_privileged")
    assert rows == [(role, f"unsafe attributes: {expected}")]


async def test_a_system_role_that_can_log_in_is_found(migrated: DbHandle) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute("ALTER ROLE dinsii_system LOGIN")
        rows = await _check_rows(conn, "system_role_can_log_in")
    assert rows == [("dinsii_system",)]


@pytest.mark.parametrize(
    ("options", "found"),
    [
        pytest.param("INHERIT TRUE", "INHERIT", id="inherit"),
        pytest.param("ADMIN TRUE", "ADMIN", id="admin"),
        pytest.param("SET FALSE", "no SET", id="no-set"),
        pytest.param("ADMIN TRUE, INHERIT TRUE, SET FALSE", "INHERIT, no SET, ADMIN", id="all"),
    ],
)
async def test_api_system_membership_must_be_set_only_in_every_row(
    migrated: DbHandle, options: str, found: str
) -> None:
    """A second row from another grantor is judged on its own."""
    async with admin_tx(migrated) as conn:
        superuser = await _bootstrap_superuser(conn)
        await conn.execute(f"GRANT dinsii_system TO dinsii_api WITH {options}")
        rows = await _check_rows(conn, "api_system_membership_not_set_only")
    assert rows == [(f"options must be SET only, found: {found}", superuser)]


async def test_a_missing_api_system_membership_is_found(migrated: DbHandle) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(
            "DO $$ DECLARE g text; BEGIN "
            "FOR g IN SELECT grantor::regrole::text FROM pg_auth_members "
            "WHERE roleid = 'dinsii_system'::regrole AND member = 'dinsii_api'::regrole LOOP "
            "EXECUTE format('REVOKE dinsii_system FROM dinsii_api GRANTED BY %I', g); "
            "END LOOP; END $$"
        )
        rows = await _check_rows(conn, "api_system_membership_not_set_only")
    assert rows == [("missing: dinsii_api is not a member of dinsii_system", None)]


ONLY_ADMIN = "only ADMIN OPTION alone is permitted"
NOT_ADMINISTRATOR = "only a CREATEROLE or SUPERUSER administrator may hold ADMIN OPTION alone"
NO_OTHER_ROLE = "a Dinsii role may be a member of no other role"


@pytest.mark.parametrize(
    ("plant", "expected"),
    [
        pytest.param(
            "CREATE ROLE probe_x NOLOGIN; "
            "GRANT dinsii_migrator TO probe_x WITH INHERIT FALSE, SET TRUE",
            [("probe_x", "dinsii_migrator", f"holds SET; {ONLY_ADMIN}")],
            id="set-on-migrator",
        ),
        pytest.param(
            "CREATE ROLE probe_x NOLOGIN CREATEROLE; "
            "GRANT dinsii_migrator TO probe_x WITH ADMIN TRUE, INHERIT FALSE, SET TRUE",
            [("probe_x", "dinsii_migrator", f"holds SET; {ONLY_ADMIN}")],
            id="administrator-keeping-set-on-migrator",
        ),
        pytest.param(
            "CREATE ROLE probe_x NOLOGIN; GRANT dinsii_api TO probe_x WITH INHERIT TRUE, SET FALSE",
            [("probe_x", "dinsii_api", f"holds INHERIT; {ONLY_ADMIN}")],
            id="inherit-on-api",
        ),
        pytest.param(
            "CREATE ROLE probe_x NOLOGIN; "
            "GRANT dinsii_system TO probe_x WITH ADMIN TRUE, INHERIT FALSE, SET FALSE",
            [("probe_x", "dinsii_system", NOT_ADMINISTRATOR)],
            id="admin-option-without-createrole",
        ),
        pytest.param(
            "GRANT pg_read_all_data TO dinsii_api",
            [("dinsii_api", "pg_read_all_data", NO_OTHER_ROLE)],
            id="api-in-pg_read_all_data",
        ),
        pytest.param(
            "GRANT dinsii_migrator TO dinsii_system WITH INHERIT FALSE, SET TRUE",
            [("dinsii_system", "dinsii_migrator", NO_OTHER_ROLE)],
            id="system-can-become-migrator",
        ),
    ],
)
async def test_unexpected_memberships_are_found(
    migrated: DbHandle, plant: str, expected: list[tuple[str, str, str]]
) -> None:
    async with admin_tx(migrated) as conn:
        superuser = await _bootstrap_superuser(conn)
        await conn.execute(plant)
        rows = await _check_rows(conn, "unexpected_dinsii_role_memberships")
    assert rows == [(member, role, superuser, problem) for member, role, problem in expected]


@pytest.mark.parametrize(
    ("member_options", "found"),
    [
        pytest.param("INHERIT TRUE, SET FALSE", True, id="inherits-the-administrator"),
        pytest.param("INHERIT FALSE, SET TRUE", True, id="can-set-the-administrator"),
        pytest.param("INHERIT FALSE, SET FALSE", False, id="inert-membership"),
    ],
)
async def test_admin_option_usable_by_a_non_administrator_is_found(
    migrated: DbHandle, member_options: str, found: bool
) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(
            "CREATE ROLE probe_group NOLOGIN CREATEROLE; CREATE ROLE probe_user LOGIN; "
            "GRANT dinsii_api TO probe_group WITH ADMIN TRUE, INHERIT FALSE, SET FALSE; "
            f"GRANT probe_group TO probe_user WITH {member_options}"
        )
        rows = await _check_rows(conn, "unexpected_dinsii_role_memberships")
    expected = (
        "probe_user",
        "dinsii_api",
        None,
        "can use the ADMIN OPTION that probe_group holds; "
        "only a CREATEROLE or SUPERUSER administrator may",
    )
    assert rows == ([expected] if found else [])


async def test_administrator_admin_option_alone_is_not_a_finding(migrated: DbHandle) -> None:
    """No false positive for the creator's ADMIN OPTION, nor for a second administrator."""
    async with admin_tx(migrated) as conn:
        creator_rows = await conn.fetchval(
            "SELECT count(*) FROM pg_auth_members m JOIN pg_roles p ON p.oid = m.member "
            "WHERE m.roleid::regrole::text IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system') "
            "AND p.rolcreaterole AND NOT p.rolsuper "
            "AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option"
        )
        await conn.execute(
            "CREATE ROLE probe_admin NOLOGIN CREATEROLE; "
            "GRANT dinsii_migrator, dinsii_api, dinsii_system TO probe_admin "
            "WITH ADMIN TRUE, INHERIT FALSE, SET FALSE"
        )
        rows = await _check_rows(conn, "unexpected_dinsii_role_memberships")
    assert creator_rows >= 3  # the emulated postgres holds ADMIN alone on all three
    assert rows == []


async def test_api_connects_as_a_non_privileged_role(migrated: DbHandle) -> None:
    async with connect(migrated.api_url) as conn:
        row = await conn.fetchrow(
            "SELECT current_user AS name, r.rolsuper, r.rolbypassrls, "
            "current_setting('statement_timeout') AS st, current_setting('lock_timeout') AS lt "
            "FROM pg_roles r WHERE r.rolname = current_user"
        )
    assert row["name"] == "dinsii_api"
    assert row["rolsuper"] is False and row["rolbypassrls"] is False
    assert row["st"] == "5s" and row["lt"] == "3s"


async def test_api_cannot_run_ddl(migrated: DbHandle) -> None:
    async with api_tx(migrated) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute("CREATE TABLE public.api_should_not_create (id int)")


async def test_system_role_cannot_log_in(migrated: DbHandle) -> None:
    url = migrated.api_url.replace("dinsii_api:", "dinsii_system:", 1)
    # NOLOGIN and no password: refused either at authentication or at login.
    with pytest.raises(
        (asyncpg.InvalidAuthorizationSpecificationError, asyncpg.InvalidPasswordError)
    ):
        await asyncpg.connect(url)


async def test_api_does_not_inherit_system_rights(migrated: DbHandle) -> None:
    async with api_tx(migrated) as conn:
        # Without SET ROLE, the system-only tables are not readable.
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.fetch("SELECT * FROM login_attempts")


async def test_api_can_enter_and_leave_the_system_role(migrated: DbHandle) -> None:
    async with api_tx(migrated) as conn:
        await conn.execute("SET LOCAL ROLE dinsii_system")
        assert await conn.fetchval("SELECT current_user") == "dinsii_system"
        assert await conn.fetchval("SELECT count(*) FROM login_attempts") >= 0
        await conn.execute("SET LOCAL ROLE NONE")
        assert await conn.fetchval("SELECT current_user") == "dinsii_api"


async def test_api_cannot_become_the_migrator(migrated: DbHandle) -> None:
    async with api_tx(migrated) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute("SET LOCAL ROLE dinsii_migrator")


async def test_no_dinsii_role_may_create_schemas(migrated: DbHandle) -> None:
    """Schema app comes from the bootstrap; migration 000 only verifies it."""
    async with connect(migrated.admin_url) as conn:
        row = await conn.fetchrow(
            "SELECT has_database_privilege('dinsii_migrator', current_database(), 'CREATE') AS m,"
            " has_database_privilege('dinsii_api', current_database(), 'CREATE') AS a,"
            " has_database_privilege('dinsii_system', current_database(), 'CREATE') AS s,"
            " pg_get_userbyid((SELECT nspowner FROM pg_namespace WHERE nspname = 'app')) AS owner,"
            " (SELECT rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole"
            "    FROM pg_roles WHERE rolname = 'dinsii_migrator') AS privileged"
        )
    assert (row["m"], row["a"], row["s"]) == (False, False, False)
    assert row["owner"] == "dinsii_migrator"
    assert row["privileged"] is False


async def test_config_epoch_has_its_single_row(migrated: DbHandle, world: World) -> None:
    """The row-count half of config_epoch_not_single_row, through the intended read path."""
    async with api_tx(migrated, world.parent_a) as conn:
        rows = await conn.fetch("SELECT id, epoch FROM config_epoch")
    assert [(r["id"], r["epoch"]) for r in rows] == [(1, 0)]


async def test_forced_rls_still_hides_config_epoch_from_its_owner(migrated: DbHandle) -> None:
    """Why the catalog check does not count rows: FORCE RLS applies to the owner too."""
    async with connect(migrated.migrator_url) as conn:
        assert await conn.fetchval("SELECT count(*) FROM config_epoch") == 0
        forced = await conn.fetchval(
            "SELECT relforcerowsecurity FROM pg_class WHERE oid = 'public.config_epoch'::regclass"
        )
    assert forced is True


async def test_org_policy_runs_the_helper_once_per_statement(
    migrated: DbHandle, world: World
) -> None:
    """The ::uuid[] form keeps the helper in an InitPlan (not re-run per row)."""
    async with api_tx(migrated, world.member_b) as conn:
        explain = await conn.fetch("EXPLAIN (COSTS OFF) SELECT id FROM organizations")
        plan = " | ".join(row[0] for row in explain)
        visible = {row["id"] for row in await conn.fetch("SELECT id FROM organizations")}
    assert "InitPlan" in plan, plan
    assert visible == {world.org_b}


async def test_profile_update_grants_are_column_level_and_exact(migrated: DbHandle) -> None:
    """Verified from the catalogs (table and column ACLs), not by trying writes."""
    async with connect(migrated.migrator_url) as conn:
        table_level = await conn.fetch(
            "SELECT a.grantee::regrole::text AS grantee, a.privilege_type FROM pg_class c, "
            "aclexplode(c.relacl) a WHERE c.oid = 'public.profiles'::regclass "
            "AND a.grantee <> c.relowner ORDER BY 1, 2"
        )
        column_level = await conn.fetch(
            "SELECT att.attname, a.grantee::regrole::text AS grantee, a.privilege_type "
            "FROM pg_attribute att, aclexplode(att.attacl) a "
            "WHERE att.attrelid = 'public.profiles'::regclass AND att.attacl IS NOT NULL "
            "ORDER BY 1, 2, 3"
        )
        protected = await conn.fetch(
            "SELECT r.rolname, c.col, has_column_privilege(r.rolname, 'public.profiles', "
            "c.col, 'UPDATE') AS can_update FROM (VALUES ('dinsii_api'), ('dinsii_system')) "
            "r(rolname), (VALUES ('id'), ('created_at'), ('updated_at'), ('last_login_at')) "
            "c(col)"
        )
    assert [tuple(r) for r in table_level] == [
        ("dinsii_api", "SELECT"),
        ("dinsii_system", "INSERT"),
        ("dinsii_system", "SELECT"),
    ]
    assert [tuple(r) for r in column_level] == [
        (column, "dinsii_system", "UPDATE")
        for column in sorted(["email", "full_name", "mobile", "status", "whatsapp_opt_in"])
    ]
    assert all(row["can_update"] is False for row in protected), [dict(r) for r in protected]


async def test_deletion_policy_is_one_way_and_self_only(migrated: DbHandle) -> None:
    async with connect(migrated.migrator_url) as conn:
        row = await conn.fetchrow(
            "SELECT polpermissive, polcmd::text AS polcmd, polroles::regrole[]::text[] AS roles, "
            "pg_get_expr(polqual, polrelid) AS using_expr, "
            "pg_get_expr(polwithcheck, polrelid) AS check_expr "
            "FROM pg_policy WHERE polrelid = 'public.profiles'::regclass "
            "AND polname = 'profiles_system_deletion_own_only'"
        )
    assert row["polpermissive"] is False and row["polcmd"] == "w"
    assert row["roles"] == ["dinsii_system"]
    assert row["using_expr"] == "(status <> 'deleted'::text)"
    assert row["check_expr"] == (
        "((status <> 'deleted'::text) OR (id = ( SELECT app.current_user_id() AS current_user_id)))"
    )


# --- Migration 007: T13 (downgrade restores 006) and T14 (the checks find faults) --------


def test_t13_catalog_after_downgrading_007_equals_006(
    fresh_database: Callable[..., DbHandle],
) -> None:
    database = fresh_database()
    config = database.alembic_config()
    command.upgrade(config, "006_people_admin")
    at_006 = asyncio.run(snapshot(database.admin_url))
    command.upgrade(config, "007_learning")
    at_007 = asyncio.run(snapshot(database.admin_url))
    command.downgrade(config, "006_people_admin")
    after_downgrade = asyncio.run(snapshot(database.admin_url))

    assert differences(at_006, after_downgrade) == {}
    # And 007 really did change all of these, so the comparison means something.
    changed = differences(at_006, at_007)
    assert set(changed) == {
        "relations", "columns", "constraints", "indexes", "policies", "functions", "triggers",
        "views",
    }  # fmt: skip
    assert not any(changed[name]["missing"] for name in changed if name != "columns")
    assert [row[1] for row in changed["policies"]["extra"] if row[0] != "quiz_attempts"
            and row[0] != "quiz_attempt_answers"] == [
        "concepts_system_select_published",
        "question_options_answer_key_grading",
        "questions_system_select_published",
    ]  # fmt: skip
    # app.forbid_change() belongs to 003 and survives the downgrade.
    assert any(row[0] == "app.forbid_change()" for row in after_downgrade["functions"])


LEARNING_FAULTS = [
    pytest.param(
        "ALTER TABLE quiz_attempts NO FORCE ROW LEVEL SECURITY",
        "learning_tables_rls_not_forced",
        [("quiz_attempts",)],
        id="not-forced",
    ),
    pytest.param(
        "ALTER TABLE quiz_attempt_answers DISABLE ROW LEVEL SECURITY",
        "learning_tables_rls_not_forced",
        [("quiz_attempt_answers",)],
        id="disabled",
    ),
    pytest.param(
        "DROP TABLE quiz_attempt_answers",
        "learning_tables_rls_not_forced",
        [("quiz_attempt_answers",)],
        id="missing-table",
    ),
    pytest.param(
        "GRANT DELETE ON quiz_attempts TO dinsii_api",
        "learning_relations_writable_by_api",
        [("quiz_attempts", "DELETE", "table")],
        id="table-delete",
    ),
    pytest.param(
        "GRANT UPDATE (passed) ON quiz_attempts TO dinsii_api",
        "learning_relations_writable_by_api",
        [("quiz_attempts.passed", "UPDATE", "column")],
        id="column-update",
    ),
    pytest.param(
        "GRANT INSERT ON learner_concept_progress TO dinsii_api",
        "learning_relations_writable_by_api",
        [("learner_concept_progress", "INSERT", "table")],
        id="view-insert",
    ),
    pytest.param(
        "GRANT SELECT ON learner_concept_progress TO anon",
        "supabase_api_roles_hold_table_rights",
        [("learner_concept_progress", "anon", "SELECT")],
        id="view-anon-select",
    ),
    pytest.param(
        "GRANT SELECT ON learner_concept_progress TO PUBLIC",
        "supabase_api_roles_hold_table_rights",
        [("learner_concept_progress", "PUBLIC", "SELECT")],
        id="view-public-select",
    ),
    pytest.param(
        "GRANT UPDATE ON quiz_attempt_answers TO dinsii_system",
        "append_only_tables_writable",
        [("quiz_attempt_answers", "dinsii_system", "UPDATE")],
        id="system-update",
    ),
    pytest.param(
        "ALTER TABLE quiz_attempts DISABLE TRIGGER quiz_attempts_check_totals",
        "quiz_attempt_guards_missing",
        [("quiz_attempts", "quiz_attempts_check_totals")],
        id="totals-disabled",
    ),
    pytest.param(
        "ALTER TABLE quiz_attempt_answers DISABLE TRIGGER quiz_attempt_answers_check_totals",
        "quiz_attempt_guards_missing",
        [("quiz_attempt_answers", "quiz_attempt_answers_check_totals")],
        id="late-answer-check-disabled",
    ),
    pytest.param(
        "DROP TRIGGER quiz_attempt_answers_grade ON quiz_attempt_answers",
        "quiz_attempt_guards_missing",
        [("quiz_attempt_answers", "quiz_attempt_answers_grade")],
        id="grading-dropped",
    ),
    pytest.param(
        "ALTER TABLE quiz_attempt_answers ALTER CONSTRAINT quiz_attempt_answers_attempt_fkey "
        "NOT DEFERRABLE",
        "quiz_attempt_guards_missing",
        [("quiz_attempt_answers", "quiz_attempt_answers_attempt_fkey")],
        id="fk-not-deferred",
    ),
    pytest.param(
        "ALTER POLICY question_options_answer_key_grading ON question_options "
        "USING ((SELECT current_setting('app.grading', true)) = 'on')",
        "quiz_attempt_guards_missing",
        [("question_options", "question_options_answer_key_grading")],
        id="grading-policy-flag-not-bound",
    ),
    pytest.param(
        "CREATE OR REPLACE FUNCTION app.grade_answer() RETURNS trigger LANGUAGE plpgsql "
        "SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$ BEGIN "
        "IF current_setting('app.grading', true) IS DISTINCT FROM 'on' THEN "
        "RAISE EXCEPTION 'grading_not_enabled' USING ERRCODE = 'P0001'; END IF; "
        "RETURN NEW; END $$",
        "quiz_attempt_guards_missing",
        [("quiz_attempt_answers", "app.grade_answer()")],
        id="grading-trigger-flag-not-bound",
    ),
    pytest.param(
        "DROP POLICY question_options_answer_key_grading ON question_options",
        "quiz_attempt_guards_missing",
        [("question_options", "question_options_answer_key_grading")],
        id="grading-policy-dropped",
    ),
    pytest.param(
        "DROP TRIGGER quiz_attempts_no_truncate ON quiz_attempts",
        "append_only_triggers_missing",
        [("quiz_attempts", "quiz_attempts_no_truncate")],
        id="append-only-trigger",
    ),
    pytest.param(
        "DROP INDEX quiz_attempts_student_concept",
        "required_indexes_missing",
        [("quiz_attempts_student_concept",)],
        id="progress-index",
    ),
]


@pytest.mark.parametrize(("plant", "name", "expected"), LEARNING_FAULTS)
async def test_t14_learning_checks_find_a_planted_fault(
    migrated: DbHandle, plant: str, name: str, expected: list[tuple[object, ...]]
) -> None:
    async with admin_tx(migrated) as conn:
        await conn.execute(plant)
        rows = await _check_rows(conn, name)
    assert [tuple(str(value) for value in row) for row in rows] == expected
