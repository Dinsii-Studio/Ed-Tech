"""scripts/db_bootstrap.sql run the way Supabase requires: by a NON-superuser.

The harness bootstraps every database as ``supabase_postgres_emu``, a stand-in
for Supabase's ``postgres`` administrator (tests/bootstrap/00_supabase_stubs.sql).
These tests pin down that the emulation really is unprivileged, that the
bootstrap is atomic and idempotent there, that it refuses plaintext passwords,
and that every condition PostgreSQL would only WARN about becomes an error.
"""

from __future__ import annotations

import asyncio
import secrets
from collections.abc import Callable, Iterator

import asyncpg
import pytest
from alembic import command

from tests.integration.conftest import (
    PLATFORM_ADMIN,
    ROOT,
    DbHandle,
    Passwords,
    bootstrap_sql,
    connect,
    prepare_platform,
    run_bootstrap,
    scram,
)

pytestmark = pytest.mark.integration


def _run(coro: object) -> object:
    return asyncio.run(coro)  # type: ignore[arg-type]


async def _admin_fetchval(database: DbHandle, sql: str) -> object:
    async with connect(database.admin_url) as conn:
        return await conn.fetchval(sql)


async def _admin_execute(database: DbHandle, sql: str) -> None:
    async with connect(database.admin_url) as conn:
        await conn.execute(sql)


def _bare(fresh_database: Callable[..., DbHandle], passwords: Passwords) -> DbHandle:
    """A database with the Supabase-like platform but no bootstrap yet."""
    database = fresh_database(bootstrap=False)
    _run(prepare_platform(database.admin_url, passwords))
    return database


def _nothing_committed(database: DbHandle) -> bool:
    return (
        _run(
            _admin_fetchval(
                database,
                "SELECT to_regnamespace('app') IS NULL "
                "AND to_regnamespace('identity_anchor') IS NULL",
            )
        )
        is True
    )


def _bootstrap_error(database: DbHandle, migrator: str, api: str) -> asyncpg.PostgresError:
    with pytest.raises(asyncpg.PostgresError) as caught:
        _run(run_bootstrap(database.platform_admin_url, migrator, api))
    return caught.value


DINSII_ROLES = ("dinsii_migrator", "dinsii_api", "dinsii_system")
_DINSII_LIST = ", ".join(f"'{role}'" for role in DINSII_ROLES)

# Everything a failed run could have changed outside its database's schemas:
# memberships (either direction), role attributes and role settings.
_ROLE_STATE_SQL = {
    "memberships": f"""
        SELECT m.roleid::regrole::text, m.member::regrole::text, m.grantor::regrole::text,
               m.admin_option, m.inherit_option, m.set_option
        FROM pg_auth_members m
        WHERE m.roleid::regrole::text IN ({_DINSII_LIST})
           OR m.member::regrole::text IN ({_DINSII_LIST})
        ORDER BY 1, 2, 3""",
    "attributes": f"""
        SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin,
               rolreplication, rolbypassrls
        FROM pg_roles WHERE rolname IN ({_DINSII_LIST}) ORDER BY 1""",
    "settings": f"""
        SELECT s.setrole::regrole::text, s.setdatabase, s.setconfig
        FROM pg_db_role_setting s
        WHERE s.setrole::regrole::text IN ({_DINSII_LIST}) ORDER BY 1, 2""",
}


async def _role_state(database: DbHandle) -> dict[str, list[tuple[object, ...]]]:
    async with connect(database.admin_url) as conn:
        return {
            key: [tuple(row) for row in await conn.fetch(sql)]
            for key, sql in _ROLE_STATE_SQL.items()
        }


def _bare_with_existing_roles(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> DbHandle:
    """A bare database on a cluster where the (cluster-wide) Dinsii roles exist."""
    fresh_database()
    return _bare(fresh_database, passwords)


def _assert_refused(
    database: DbHandle,
    passwords: Passwords,
    expected: str,
    *,
    in_assertions: bool = True,
    url: str | None = None,
) -> None:
    """The run fails (in the assertion block unless stated) and rolls back entirely.

    Run as the Supabase-like administrator unless another ``url`` is given.
    """
    before = _run(_role_state(database))
    with pytest.raises(asyncpg.PostgresError) as caught:
        _run(
            run_bootstrap(
                url or database.platform_admin_url,
                passwords.migrator_verifier,
                passwords.api_verifier,
            )
        )
    error = caught.value
    if in_assertions:
        assert "bootstrap verification failed" in str(error)
        assert expected in (error.detail or ""), error.detail
    else:
        assert expected in f"{error}\n{error.detail or ''}", error
    assert _nothing_committed(database)
    # Nothing granted, revoked, re-optioned, altered or re-set: not repaired.
    assert _run(_role_state(database)) == before


@pytest.fixture
def intruder(admin_url: str) -> Iterator[str]:
    """A throwaway cluster role; dropping it removes all of its memberships."""
    name = f"intruder_{secrets.token_hex(4)}"
    yield name
    _run(_execute(admin_url, f"DROP ROLE IF EXISTS {name}"))


async def _execute(url: str, sql: str) -> None:
    async with connect(url) as conn:
        await conn.execute(sql)


# --- The emulation is faithful ------------------------------------------------


async def test_emulated_administrator_is_not_privileged(migrated: DbHandle) -> None:
    async with connect(migrated.platform_admin_url) as conn:
        row = await conn.fetchrow(
            "SELECT rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = $1",
            PLATFORM_ADMIN,
        )
        assert (row["rolsuper"], row["rolbypassrls"], row["rolcreaterole"]) == (
            False,
            False,
            True,
        )
        # The exact failure the old bootstrap hit on Supabase.
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="SUPERUSER"):
            await conn.execute("ALTER ROLE dinsii_api NOSUPERUSER")
        # It cannot reach into the migrator's objects either.
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute("SET ROLE dinsii_migrator")


async def test_administrator_keeps_no_membership_it_could_use(migrated: DbHandle) -> None:
    async with connect(migrated.platform_admin_url) as conn:
        for role in ("dinsii_migrator", "dinsii_api", "dinsii_system"):
            can_set = await conn.fetchval("SELECT pg_has_role(current_user, $1, 'SET')", role)
            can_use = await conn.fetchval("SELECT pg_has_role(current_user, $1, 'USAGE')", role)
            assert (role, can_set, can_use) == (role, False, False)


# --- Success paths ------------------------------------------------------------


def test_bootstrap_is_idempotent_and_keeps_existing_passwords(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    database = fresh_database()
    other = scram.scram_sha256_verifier(secrets.token_hex(24))
    other_api = scram.scram_sha256_verifier(secrets.token_hex(24))
    _run(run_bootstrap(database.platform_admin_url, other, other_api))
    _run(run_bootstrap(database.platform_admin_url, other, other_api))

    async def still_logs_in() -> None:
        async with connect(database.migrator_url) as conn:
            assert await conn.fetchval("SELECT current_user") == "dinsii_migrator"
        async with connect(database.api_url) as conn:
            assert await conn.fetchval("SELECT current_user") == "dinsii_api"

    _run(still_logs_in())
    command.upgrade(database.alembic_config(), "head")


def test_bootstrap_also_works_as_a_superuser_on_plain_postgresql(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    database = _bare(fresh_database, passwords)
    _run(run_bootstrap(database.admin_url, passwords.migrator_verifier, passwords.api_verifier))
    command.upgrade(database.alembic_config(), "head")
    owner = _run(
        _admin_fetchval(
            database,
            "SELECT pg_get_userbyid(relowner) FROM pg_class "
            "WHERE oid = 'identity_anchor.auth_users'::regclass",
        )
    )
    assert owner != PLATFORM_ADMIN and not str(owner).startswith("dinsii_")


# --- Refusals: each leaves nothing committed -----------------------------------


@pytest.mark.parametrize("which", ["migrator", "api"])
def test_plaintext_passwords_are_refused(
    fresh_database: Callable[..., DbHandle], passwords: Passwords, which: str
) -> None:
    database = _bare(fresh_database, passwords)
    plaintext = secrets.token_hex(24)
    migrator = plaintext if which == "migrator" else passwords.migrator_verifier
    api = plaintext if which == "api" else passwords.api_verifier
    error = _bootstrap_error(database, migrator, api)
    assert "SCRAM-SHA-256 verifiers" in str(error)
    assert plaintext not in str(error) and plaintext not in str(error.detail or "")
    assert _nothing_committed(database)


def test_identical_verifiers_are_refused(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    database = _bare(fresh_database, passwords)
    same = passwords.migrator_verifier
    error = _bootstrap_error(database, same, same)
    assert "must differ" in str(error)
    assert _nothing_committed(database)


def test_weak_iteration_count_is_refused(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    database = _bare(fresh_database, passwords)
    weak = scram.scram_sha256_verifier(secrets.token_hex(24), iterations=1000)
    error = _bootstrap_error(database, weak, passwords.api_verifier)
    assert "4096" in str(error)
    assert _nothing_committed(database)


def test_missing_grant_option_on_public_fails_loudly(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    """Without the grant option, GRANT is only a WARNING; the assertion block stops it."""
    database = _bare(fresh_database, passwords)
    _run(
        _admin_execute(
            database,
            f"REVOKE GRANT OPTION FOR USAGE, CREATE ON SCHEMA public FROM {PLATFORM_ADMIN}",
        )
    )
    error = _bootstrap_error(database, passwords.migrator_verifier, passwords.api_verifier)
    assert "bootstrap verification failed" in str(error)
    assert "schema public" in (error.detail or "")
    assert _nothing_committed(database)


def test_an_app_schema_with_the_wrong_owner_is_refused(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    database = _bare(fresh_database, passwords)
    _run(_admin_execute(database, "CREATE SCHEMA app"))  # owned by the superuser
    error = _bootstrap_error(database, passwords.migrator_verifier, passwords.api_verifier)
    assert "schema app is not owned by dinsii_migrator" in (error.detail or "")
    assert (
        _run(_admin_fetchval(database, "SELECT to_regnamespace('identity_anchor') IS NULL")) is True
    )


@pytest.mark.parametrize(
    ("role", "unsafe", "safe", "expected"),
    [
        ("dinsii_migrator", "INHERIT", "NOINHERIT", "has an unsafe attribute: INHERIT"),
        ("dinsii_api", "INHERIT", "NOINHERIT", "has an unsafe attribute: INHERIT"),
        ("dinsii_system", "INHERIT", "NOINHERIT", "has an unsafe attribute: INHERIT"),
        ("dinsii_api", "CREATEDB", "NOCREATEDB", "has an unsafe attribute: CREATEDB"),
        ("dinsii_system", "CREATEROLE", "NOCREATEROLE", "has an unsafe attribute: CREATEROLE"),
        ("dinsii_api", "REPLICATION", "NOREPLICATION", "has an unsafe attribute: REPLICATION"),
        ("dinsii_system", "BYPASSRLS", "NOBYPASSRLS", "has an unsafe attribute: BYPASSRLS"),
        ("dinsii_system", "LOGIN", "NOLOGIN", "must be NOLOGIN"),
        ("dinsii_api", "NOLOGIN", "LOGIN", "must be LOGIN"),
        ("dinsii_migrator", "NOLOGIN", "LOGIN", "must be LOGIN"),
    ],
)
def test_an_unsafe_existing_role_is_refused_not_silently_repaired(
    fresh_database: Callable[..., DbHandle],
    passwords: Passwords,
    role: str,
    unsafe: str,
    safe: str,
    expected: str,
) -> None:
    database = _bare_with_existing_roles(fresh_database, passwords)
    _run(_admin_execute(database, f"ALTER ROLE {role} {unsafe}"))
    try:
        _assert_refused(database, passwords, f"role {role} {expected}")
    finally:
        _run(_admin_execute(database, f"ALTER ROLE {role} {safe}"))


@pytest.mark.parametrize("role", DINSII_ROLES)
@pytest.mark.parametrize("as_superuser", [False, True], ids=["supabase-admin", "superuser"])
def test_a_superuser_dinsii_role_is_refused(
    fresh_database: Callable[..., DbHandle], passwords: Passwords, role: str, as_superuser: bool
) -> None:
    """Run by the Supabase-like administrator, PostgreSQL itself stops the run
    earlier (it may neither ALTER ROLE ... SET on a SUPERUSER role nor grant
    one). Run by a superuser on plain PostgreSQL, the assertion block does."""
    database = _bare_with_existing_roles(fresh_database, passwords)
    _run(_admin_execute(database, f"ALTER ROLE {role} SUPERUSER"))
    try:
        if as_superuser:
            _assert_refused(
                database,
                passwords,
                f"role {role} has an unsafe attribute: SUPERUSER",
                url=database.admin_url,
            )
        else:
            _assert_refused(
                database,
                passwords,
                "Only roles with the SUPERUSER attribute may",
                in_assertions=False,
            )
    finally:
        _run(_admin_execute(database, f"ALTER ROLE {role} NOSUPERUSER"))


# --- Role memberships -----------------------------------------------------------


async def test_bootstrap_leaves_exactly_the_intended_memberships(migrated: DbHandle) -> None:
    state = await _role_state(migrated)
    pair = [row for row in state["memberships"] if row[:2] == ("dinsii_system", "dinsii_api")]
    others = [row for row in state["memberships"] if row not in pair]
    # dinsii_api -> dinsii_system: SET, no INHERIT, no ADMIN.
    assert pair and all(row[3:] == (False, False, True) for row in pair)
    # Everything else is an administrator's ADMIN OPTION alone (PostgreSQL 16+
    # records a role's creator that way), never held by a Dinsii role.
    assert others
    for granted, holder, _grantor, *options in others:
        assert granted in DINSII_ROLES and holder not in DINSII_ROLES
        assert options == [True, False, False]
    assert all(row[2] is False for row in state["attributes"])  # rolinherit

    # The transitive closure: no non-superuser can use or become a Dinsii role,
    # except dinsii_api becoming dinsii_system.
    async with connect(migrated.admin_url) as conn:
        for role in DINSII_ROLES:
            for mode in ("USAGE", "SET"):
                holders = await conn.fetch(
                    "SELECT rolname FROM pg_roles "
                    "WHERE NOT rolsuper AND rolname <> $1 AND pg_has_role(oid, $1::text, $2)",
                    role,
                    mode,
                )
                expected = ["dinsii_api"] if (role, mode) == ("dinsii_system", "SET") else []
                assert (role, mode, [r["rolname"] for r in holders]) == (role, mode, expected)


def test_a_second_role_administrator_with_admin_option_only_is_permitted(
    fresh_database: Callable[..., DbHandle], passwords: Passwords, intruder: str
) -> None:
    """The documented exception: ADMIN OPTION alone, held by a CREATEROLE role."""
    database = _bare_with_existing_roles(fresh_database, passwords)
    _run(
        _admin_execute(
            database,
            f"CREATE ROLE {intruder} NOLOGIN CREATEROLE; "
            f"GRANT dinsii_migrator, dinsii_api, dinsii_system TO {intruder} "
            "WITH ADMIN TRUE, INHERIT FALSE, SET FALSE",
        )
    )
    _run(
        run_bootstrap(
            database.platform_admin_url, passwords.migrator_verifier, passwords.api_verifier
        )
    )
    assert not _nothing_committed(database)


@pytest.mark.parametrize(
    ("user_attributes", "path", "refused"),
    [
        # user -> group (INHERIT): the user can use the group's ADMIN OPTION.
        pytest.param("NOCREATEROLE", ["INHERIT TRUE, SET FALSE"], True, id="inherits-group"),
        # user -> group (SET): SET ROLE group, then use it.
        pytest.param("NOCREATEROLE", ["INHERIT FALSE, SET TRUE"], True, id="can-set-group"),
        # user -SET-> mid -INHERIT-> group: SET ROLE mid, which inherits the group.
        pytest.param(
            "NOCREATEROLE",
            ["INHERIT FALSE, SET TRUE", "INHERIT TRUE, SET FALSE"],
            True,
            id="sets-a-role-that-inherits-group",
        ),
        # A membership with neither option carries no way to use the ADMIN OPTION.
        pytest.param("NOCREATEROLE", ["INHERIT FALSE, SET FALSE"], False, id="inert"),
        # Another administrator may use it.
        pytest.param("CREATEROLE", ["INHERIT TRUE, SET TRUE"], False, id="administrator"),
    ],
)
def test_admin_option_usable_by_a_non_administrator_is_refused(
    fresh_database: Callable[..., DbHandle],
    passwords: Passwords,
    intruder: str,
    user_attributes: str,
    path: list[str],
    refused: bool,
) -> None:
    """A CREATEROLE group holds ADMIN alone on dinsii_api; who can use it through
    the group decides. PostgreSQL 16+ lets a role use an ADMIN OPTION it inherits,
    or holds after SET ROLE, to grant itself SET on the Dinsii role."""
    database = _bare_with_existing_roles(fresh_database, passwords)
    group, user = f"{intruder}_group", f"{intruder}_user"
    chain = [user, *(f"{intruder}_mid{i}" for i in range(len(path) - 1)), group]
    statements = [
        f"CREATE ROLE {group} NOLOGIN CREATEROLE",
        f"CREATE ROLE {user} LOGIN {user_attributes}",
        *(f"CREATE ROLE {mid} NOLOGIN" for mid in chain[1:-1]),
        "GRANT dinsii_api TO " + group + " WITH ADMIN TRUE, INHERIT FALSE, SET FALSE",
        *(f"GRANT {chain[i + 1]} TO {chain[i]} WITH {options}" for i, options in enumerate(path)),
    ]
    try:
        _run(_admin_execute(database, "; ".join(statements)))
        if refused:
            _assert_refused(
                database,
                passwords,
                f"unexpected membership: {user} can use the ADMIN OPTION that {group} "
                "holds on dinsii_api",
            )

            # Negative control: the refused arrangement really lets the user do it.
            async def user_grants_itself_set() -> None:
                async with connect(database.admin_url) as conn:
                    async with conn.transaction():
                        await conn.execute(f"SET LOCAL ROLE {user}")
                        if path[0].endswith("SET TRUE"):
                            await conn.execute(f"SET LOCAL ROLE {chain[1]}")
                        await conn.execute(f"GRANT dinsii_api TO {user} WITH SET TRUE")
                        raise _Rollback

            with pytest.raises(_Rollback):
                _run(user_grants_itself_set())
        else:
            _run(
                run_bootstrap(
                    database.platform_admin_url,
                    passwords.migrator_verifier,
                    passwords.api_verifier,
                )
            )
            assert not _nothing_committed(database)
    finally:
        _run(_admin_execute(database, "; ".join(f"DROP ROLE IF EXISTS {r}" for r in chain)))


class _Rollback(Exception):
    """Raised to roll back a probe transaction after it succeeded."""


@pytest.mark.parametrize("role", DINSII_ROLES)
@pytest.mark.parametrize(
    ("attributes", "options", "expected"),
    [
        pytest.param(
            "CREATEROLE", "INHERIT TRUE, SET FALSE", "holds {role} with INHERIT;", id="inherit"
        ),
        pytest.param("CREATEROLE", "INHERIT FALSE, SET TRUE", "holds {role} with SET;", id="set"),
        pytest.param(
            "CREATEROLE",
            "ADMIN TRUE, INHERIT FALSE, SET TRUE",
            "holds {role} with SET;",
            id="administrator-keeping-set",
        ),
        pytest.param(
            "CREATEROLE",
            "ADMIN TRUE, INHERIT TRUE, SET TRUE",
            "holds {role} with INHERIT and SET;",
            id="administrator-keeping-inherit-and-set",
        ),
        pytest.param(
            "NOCREATEROLE",
            "ADMIN TRUE, INHERIT FALSE, SET FALSE",
            "is a member of {role}; only a CREATEROLE or SUPERUSER administrator",
            id="admin-option-without-createrole",
        ),
        pytest.param(
            "CREATEROLE",
            "ADMIN FALSE, INHERIT FALSE, SET FALSE",
            "is a member of {role}; only a CREATEROLE or SUPERUSER administrator",
            id="membership-without-options",
        ),
    ],
)
def test_an_unexpected_member_of_a_dinsii_role_is_refused(
    fresh_database: Callable[..., DbHandle],
    passwords: Passwords,
    intruder: str,
    role: str,
    attributes: str,
    options: str,
    expected: str,
) -> None:
    database = _bare_with_existing_roles(fresh_database, passwords)
    _run(
        _admin_execute(
            database,
            f"CREATE ROLE {intruder} NOLOGIN {attributes}; "
            f"GRANT {role} TO {intruder} WITH {options}",
        )
    )
    _assert_refused(
        database, passwords, f"unexpected membership: {intruder} {expected.format(role=role)}"
    )


@pytest.mark.parametrize(
    ("granted", "holder", "options"),
    [
        ("pg_read_all_data", "dinsii_api", "INHERIT TRUE, SET TRUE"),
        ("pg_write_all_data", "dinsii_system", "INHERIT FALSE, SET TRUE"),
        ("pg_signal_backend", "dinsii_migrator", "INHERIT TRUE, SET FALSE"),
        # Between Dinsii roles: only dinsii_api -> dinsii_system is allowed.
        ("dinsii_migrator", "dinsii_api", "INHERIT FALSE, SET TRUE"),
        ("dinsii_migrator", "dinsii_system", "INHERIT TRUE, SET FALSE"),
        ("dinsii_system", "dinsii_migrator", "INHERIT FALSE, SET FALSE"),
        ("dinsii_api", "dinsii_migrator", "ADMIN TRUE, INHERIT FALSE, SET FALSE"),
    ],
)
def test_a_dinsii_role_that_is_a_member_of_another_role_is_refused(
    fresh_database: Callable[..., DbHandle],
    passwords: Passwords,
    granted: str,
    holder: str,
    options: str,
) -> None:
    database = _bare_with_existing_roles(fresh_database, passwords)
    _run(_admin_execute(database, f"GRANT {granted} TO {holder} WITH {options}"))
    try:
        _assert_refused(
            database, passwords, f"unexpected membership: {holder} is a member of {granted}"
        )
    finally:
        _run(_admin_execute(database, f"REVOKE {granted} FROM {holder}"))


@pytest.mark.parametrize(
    "options",
    [
        pytest.param("INHERIT TRUE, SET TRUE", id="inherit"),
        pytest.param("INHERIT FALSE, SET FALSE", id="no-set"),
        pytest.param("ADMIN TRUE, INHERIT FALSE, SET TRUE", id="admin"),
    ],
)
def test_an_unsafe_api_system_membership_is_refused_not_regranted(
    fresh_database: Callable[..., DbHandle], passwords: Passwords, options: str
) -> None:
    """Granted by the administrator itself: the grant a blind re-GRANT would rewrite."""
    database = _bare_with_existing_roles(fresh_database, passwords)
    grant = f"GRANT dinsii_system TO dinsii_api WITH {{}} GRANTED BY {PLATFORM_ADMIN}"
    _run(_admin_execute(database, grant.format(options)))
    try:
        _assert_refused(database, passwords, "dinsii_api must hold dinsii_system with SET only")
    finally:
        _run(_admin_execute(database, grant.format("ADMIN FALSE, INHERIT FALSE, SET TRUE")))


# --- Name resolution: objects planted in public never run -----------------------

_PLANTED_OPERATOR = """
CREATE FUNCTION public.dinsii_planted(oid, regrole) RETURNS boolean LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'planted code ran as %', current_user; END $$;
CREATE OPERATOR public.= (LEFTARG = oid, RIGHTARG = regrole, FUNCTION = public.dinsii_planted);
"""
_PLANTED_FUNCTION = """
CREATE FUNCTION public.to_regrole(text) RETURNS regrole LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'planted code ran as %', current_user; END $$;
"""


@pytest.mark.parametrize(
    ("planted", "session_setup", "probe"),
    [
        # Default search_path: pg_catalog first, yet an exact-type operator in public wins.
        pytest.param(
            _PLANTED_OPERATOR,
            "SELECT 1",
            "SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'dinsii_system'::regrole",
            id="operator-default-search-path",
        ),
        # An administrator whose session lists public before pg_catalog.
        pytest.param(
            _PLANTED_FUNCTION,
            "SET search_path = public, pg_catalog",
            "SELECT to_regrole('dinsii_api')",
            id="function-public-first",
        ),
    ],
)
def test_a_rerun_never_executes_objects_the_migrator_planted_in_public(
    fresh_database: Callable[..., DbHandle],
    passwords: Passwords,
    planted: str,
    session_setup: str,
    probe: str,
) -> None:
    database = fresh_database()
    _run(_execute(database.migrator_url, planted))  # dinsii_migrator has CREATE on public

    async def as_administrator(sql: str) -> None:
        async with connect(database.platform_admin_url) as conn:
            await conn.execute(session_setup)
            await conn.execute(sql)

    # Positive control: unpinned, the administrator's session really runs it.
    with pytest.raises(asyncpg.PostgresError, match=f"planted code ran as {PLATFORM_ADMIN}"):
        _run(as_administrator(probe))
    _run(as_administrator(bootstrap_sql(passwords.migrator_verifier, passwords.api_verifier)))


def test_a_dinsii_role_with_auth_access_is_refused(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    """A Dinsii role must never hold USAGE on auth (the grant here is the superuser's)."""
    database = _bare(fresh_database, passwords)
    _run(_admin_execute(database, "GRANT USAGE ON SCHEMA auth TO dinsii_api"))
    error = _bootstrap_error(database, passwords.migrator_verifier, passwords.api_verifier)
    assert "USAGE on schema auth" in (error.detail or "")
    assert _nothing_committed(database)


# --- The read-only Supabase preflight ---------------------------------------------


PREFLIGHT_SQL = (ROOT / "scripts" / "supabase_preflight_readonly.sql").read_text(encoding="utf-8")


async def _preflight_read_only(url: str) -> dict[str, str]:
    """Run the preflight inside a READ ONLY transaction and prove the mode held."""
    async with connect(url) as conn:
        async with conn.transaction(readonly=True):
            assert await conn.fetchval("SELECT current_setting('transaction_read_only')") == "on"
            rows = await conn.fetch(PREFLIGHT_SQL)
            assert await conn.fetchval("SELECT current_setting('transaction_read_only')") == "on"
        # Negative control: the same mode really refuses a write.
        with pytest.raises(asyncpg.ReadOnlySQLTransactionError):
            async with conn.transaction(readonly=True):
                await conn.execute("CREATE TEMP TABLE preflight_write_probe (id int)")
    values = {row["item"].split(" ", 1)[0]: row["value"] for row in rows}
    assert len(values) == len(rows) == 30
    return values


async def test_preflight_runs_in_a_read_only_transaction(migrated: DbHandle) -> None:
    """Any write would fail under READ ONLY; it runs as the unprivileged administrator."""
    values = await _preflight_read_only(migrated.platform_admin_url)
    assert values["02"] == PLATFORM_ADMIN
    assert values["04"].startswith("superuser=f createrole=t")
    assert values["16"] == "true"  # REFERENCES on auth.users: the anchor can be created
    assert "dinsii_migrator" in values["19"]
    assert values["20"] == f"app(owner=dinsii_migrator), identity_anchor(owner={PLATFORM_ADMIN})"
    assert values["23"] == "none"  # nothing in public references auth.users directly
    # The anchor's foreign key puts internal RI triggers on auth.users; row 25
    # lists only non-internal ones. Dinsii defines no function in public.
    assert values["25"] == "none"
    assert values["26"] == "none"
    # Nobody without CREATEROLE/SUPERUSER can use the administrator's rights, so
    # the bootstrap's ADMIN OPTION rule is satisfied; nobody is a member of it.
    assert values["27"] == "none"
    assert values["28"] == "none"
    # After the bootstrap: the required SET-only membership, plus the ADMIN OPTION
    # that PostgreSQL 16+ records for the creator of each Dinsii role.
    assert "dinsii_api in dinsii_system(admin=f" in values["29"]
    for role in ("dinsii_api", "dinsii_migrator", "dinsii_system"):
        assert f"{PLATFORM_ADMIN} in {role}(admin=t" in values["29"]
    assert values["30"]  # informational; never empty
    async with connect(migrated.admin_url) as conn:
        internal = await conn.fetchval(
            "SELECT count(*) FROM pg_trigger "
            "WHERE tgrelid = 'auth.users'::regclass AND tgisinternal"
        )
    assert internal > 0


def test_preflight_reports_auth_users_triggers_and_public_functions(
    fresh_database: Callable[..., DbHandle],
) -> None:
    """What a Supabase project with a legacy sign-up trigger would show in rows 25-26."""
    database = fresh_database()
    _run(
        _admin_execute(
            database,
            """
        CREATE FUNCTION public.legacy_handle_new_user() RETURNS trigger
            LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN NEW; END $$;
        CREATE FUNCTION public.legacy_helper(integer) RETURNS integer
            LANGUAGE sql AS 'SELECT $1';
        CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
            FOR EACH ROW EXECUTE FUNCTION public.legacy_handle_new_user();
        CREATE TRIGGER on_auth_user_audit AFTER UPDATE ON auth.users
            FOR EACH ROW EXECUTE FUNCTION public.legacy_handle_new_user();
        ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_audit;
        """,
        )
    )
    superuser = _run(_admin_fetchval(database, "SELECT current_user"))
    values: dict[str, str] = _run(_preflight_read_only(database.platform_admin_url))  # type: ignore[assignment]
    function = "legacy_handle_new_user()"
    assert values["25"] == (
        f"on_auth_user_audit(enabled=D function={function} secdef=t owner={superuser}), "
        f"on_auth_user_created(enabled=O function={function} secdef=t owner={superuser})"
    )
    assert values["26"] == (
        f"legacy_handle_new_user()(kind=f owner={superuser} secdef=t extension=none), "
        f"legacy_helper(integer)(kind=f owner={superuser} secdef=f extension=none)"
    )


def test_preflight_reports_roles_that_could_use_the_administrators_admin_option(
    fresh_database: Callable[..., DbHandle], passwords: Passwords
) -> None:
    """Rows 27-28 predict the bootstrap's refusal before anything is created.

    A login role without CREATEROLE that inherits the administrator's rights is
    exactly what makes the bootstrap stop with "can use the ADMIN OPTION". The
    preflight must name it (row 27) and list the direct membership (row 28).
    Roles are cluster-wide, so the role is always dropped again.
    """
    database = _bare(fresh_database, passwords)
    reader = "preflight_probe_reader"
    try:
        _run(
            _admin_execute(
                database,
                f"CREATE ROLE {reader} LOGIN INHERIT; "
                f"GRANT {PLATFORM_ADMIN} TO {reader} WITH INHERIT TRUE, SET FALSE",
            )
        )
        values: dict[str, str] = _run(_preflight_read_only(database.platform_admin_url))  # type: ignore[assignment]
        assert values["27"] == reader
        assert values["28"].startswith(f"{reader}(admin=f createrole=f superuser=f grantor=")
    finally:
        _run(_admin_execute(database, f"DROP ROLE IF EXISTS {reader}"))


def test_preflight_reports_missing_auth_instead_of_failing(
    fresh_database: Callable[..., DbHandle],
) -> None:
    """A database without schema auth: rows 13-17 and 25 say MISSING, nothing errors."""
    database = fresh_database(bootstrap=False)  # no Supabase-like stubs at all
    values: dict[str, str] = _run(_preflight_read_only(database.admin_url))  # type: ignore[assignment]
    assert [values[n] for n in ("13", "14", "15", "16", "17", "25")] == ["MISSING"] * 6
    assert values["26"] == "none"
    assert values["23"] == "none"
