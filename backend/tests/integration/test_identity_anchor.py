"""Identity anchor and the account-deletion lifecycle (docs/db/identity-anchor.md).

Every runtime assertion connects as the real ``dinsii_api`` role, switching to
``dinsii_system`` with SET LOCAL ROLE exactly as the API does. The superuser is
used only to create synthetic auth users, and to act as Supabase Auth's own
``supabase_auth_admin`` when simulating a dashboard hard delete.

What is proven:
* An account can anchor only its own id; it cannot anchor, read, change or
  delete anyone's anchor, its own included.
* No runtime role can delete a profile or reach auth.users.
* Soft deletion is one-way and self-only: only the account itself can mark its
  profile deleted, and a deleted profile is frozen for every runtime role, its
  owner included, so nobody can undelete it.
* dinsii_system can UPDATE only status, full_name, email, mobile and
  whatsapp_opt_in; never id or created_at. updated_at is kept by the trigger.
  dinsii_api cannot UPDATE profiles at all.
* A hard delete of an anchored auth user is blocked (ON DELETE RESTRICT), and
  even the anchor's owner cannot remove an anchor while a profile uses it.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

import asyncpg
import pytest

from tests.integration.conftest import DbHandle, admin_tx, api_tx, connect
from tests.integration.world import World

pytestmark = pytest.mark.integration

DENIED = asyncpg.InsufficientPrivilegeError  # SQLSTATE 42501, also for RLS WITH CHECK


@asynccontextmanager
async def auth_user(database: DbHandle) -> AsyncIterator[UUID]:
    """A committed synthetic auth user with no Dinsii identity, removed afterwards."""
    user = uuid4()
    async with connect(database.admin_url) as conn:
        await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", user)
    try:
        yield user
    finally:
        async with connect(database.admin_url) as conn:
            await conn.execute("DELETE FROM auth.users WHERE id = $1", user)


async def _denied(conn: asyncpg.Connection, sql: str, *args: object) -> None:
    with pytest.raises(DENIED):
        async with conn.transaction():  # savepoint: the outer transaction stays usable
            await conn.execute(sql, *args)


# --- Creating an anchor ---------------------------------------------------------


async def test_an_account_may_anchor_its_own_id(migrated: DbHandle) -> None:
    async with auth_user(migrated) as newcomer:
        async with api_tx(migrated, newcomer, system=True) as conn:
            await conn.execute("INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", newcomer)
            # Idempotent, as POST /me/bootstrap uses it, without any SELECT right.
            status = await conn.execute(
                "INSERT INTO identity_anchor.auth_users (id) VALUES ($1) ON CONFLICT DO NOTHING",
                newcomer,
            )
            assert status == "INSERT 0 0"


async def test_an_account_cannot_anchor_another_accounts_id(
    migrated: DbHandle, world: World
) -> None:
    async with auth_user(migrated) as victim:
        async with api_tx(migrated, world.parent_a, system=True) as conn:
            await _denied(conn, "INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", victim)
        async with api_tx(migrated, None, system=True) as conn:  # no request context
            await _denied(conn, "INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", victim)


async def test_the_api_role_itself_has_no_access_to_the_anchor(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        await _denied(conn, "SELECT 1 FROM identity_anchor.auth_users")
        await _denied(
            conn, "INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", world.parent_a
        )


# --- Nobody at runtime can delete, change or read an identity -------------------


@pytest.mark.parametrize("target", ["own", "other"])
async def test_no_runtime_role_can_delete_or_change_an_anchor(
    migrated: DbHandle, world: World, target: str
) -> None:
    victim = world.parent_a if target == "own" else world.parent_b
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        await _denied(conn, "DELETE FROM identity_anchor.auth_users WHERE id = $1", victim)
        await _denied(
            conn,
            "UPDATE identity_anchor.auth_users SET id = gen_random_uuid() WHERE id = $1",
            victim,
        )
        await _denied(conn, "SELECT id FROM identity_anchor.auth_users WHERE id = $1", victim)
        await _denied(conn, "TRUNCATE identity_anchor.auth_users")


@pytest.mark.parametrize("system", [False, True])
@pytest.mark.parametrize("target", ["own", "other"])
async def test_no_runtime_role_can_delete_a_profile(
    migrated: DbHandle, world: World, system: bool, target: str
) -> None:
    victim = world.parent_a if target == "own" else world.parent_b
    async with api_tx(migrated, world.parent_a, system=system) as conn:
        await _denied(conn, "DELETE FROM profiles WHERE id = $1", victim)
        await _denied(conn, "TRUNCATE profiles")


@pytest.mark.parametrize("system", [False, True])
async def test_no_runtime_role_can_reach_auth_users(
    migrated: DbHandle, world: World, system: bool
) -> None:
    async with api_tx(migrated, world.parent_a, system=system) as conn:
        await _denied(conn, "SELECT id FROM auth.users")
        await _denied(conn, "DELETE FROM auth.users WHERE id = $1", world.parent_b)


# --- Soft deletion: the only deletion a runtime role performs ----------------------
#
# Policy profiles_system_deletion_own_only (RESTRICTIVE, FOR UPDATE, dinsii_system):
#   USING (status <> 'deleted')                     -> a deleted profile is frozen
#   WITH CHECK (status <> 'deleted' OR id = caller)  -> only self-deletion
# Grant: UPDATE (status, full_name, email, mobile, whatsapp_opt_in) only.

SOFT_DELETE_SQL = (
    "UPDATE profiles SET status = 'deleted', full_name = 'Deleted account', email = NULL, "
    "mobile = NULL, whatsapp_opt_in = false WHERE id = $1"
)
GRANTED_COLUMNS = {"status", "full_name", "email", "mobile", "whatsapp_opt_in"}
# A valid new value for each granted column (constraints must still pass).
GRANTED_VALUES = {
    "status": "'suspended'",
    "full_name": "'Renamed'",
    "email": "NULL",
    "mobile": "'+919876543210'",
    "whatsapp_opt_in": "true",
}


async def _status(conn: asyncpg.Connection, user: UUID) -> str:
    return str(await conn.fetchval("SELECT status FROM profiles WHERE id = $1", user))


async def test_self_deactivation_still_works(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        assert await conn.execute(SOFT_DELETE_SQL, world.parent_a) == "UPDATE 1"
        row = await conn.fetchrow(
            "SELECT status, full_name, email, mobile, whatsapp_opt_in FROM profiles WHERE id = $1",
            world.parent_a,
        )
        assert tuple(row) == ("deleted", "Deleted account", None, None, False)
        # The anchor (and so the link to auth.users) stays.
    async with connect(migrated.admin_url) as admin:
        assert await admin.fetchval(
            "SELECT count(*) FROM identity_anchor.auth_users WHERE id = $1", world.parent_a
        )


async def test_an_account_cannot_delete_another_accounts_profile(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        await _denied(conn, SOFT_DELETE_SQL, world.parent_b)  # WITH CHECK fails: 42501
        await _denied(conn, "DELETE FROM profiles WHERE id = $1", world.parent_b)  # no grant
        assert await _status(conn, world.parent_b) == "active"


async def test_without_a_request_context_nothing_can_be_deleted(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, None, system=True) as conn:
        await _denied(conn, SOFT_DELETE_SQL, world.parent_a)
        assert await _status(conn, world.parent_a) == "active"


async def test_an_account_cannot_undelete_its_own_deleted_profile(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        assert await conn.execute(SOFT_DELETE_SQL, world.parent_a) == "UPDATE 1"
        # USING filters the deleted row out: no error, nothing updated.
        for column, value in GRANTED_VALUES.items():
            status = await conn.execute(
                f"UPDATE profiles SET {column} = {value} WHERE id = $1", world.parent_a
            )
            assert (column, status) == (column, "UPDATE 0")
        assert (
            await conn.execute(
                "UPDATE profiles SET status = 'active' WHERE id = $1", world.parent_a
            )
            == "UPDATE 0"
        )
        assert await _status(conn, world.parent_a) == "deleted"


async def test_another_account_cannot_undelete_a_deleted_profile(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        assert await conn.execute(SOFT_DELETE_SQL, world.parent_a) == "UPDATE 1"
        # Same transaction, now acting for parent_b.
        await conn.execute("SELECT set_config('app.user_id', $1, true)", str(world.parent_b))
        status = await conn.execute(
            "UPDATE profiles SET status = 'active', full_name = 'Hijacked' WHERE id = $1",
            world.parent_a,
        )
        assert status == "UPDATE 0"
        assert await _status(conn, world.parent_a) == "deleted"


@pytest.mark.parametrize("system", [False, True])
@pytest.mark.parametrize("target", ["own", "other"])
@pytest.mark.parametrize(
    ("column", "value"), [("id", "gen_random_uuid()"), ("created_at", "now()")]
)
async def test_runtime_roles_cannot_modify_id_or_created_at(
    migrated: DbHandle, world: World, system: bool, target: str, column: str, value: str
) -> None:
    victim = world.parent_a if target == "own" else world.parent_b
    async with api_tx(migrated, world.parent_a, system=system) as conn:
        await _denied(conn, f"UPDATE profiles SET {column} = {value} WHERE id = $1", victim)


async def test_system_can_update_only_the_granted_columns(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        columns = {
            row["attname"]
            for row in await conn.fetch(
                "SELECT attname FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass "
                "AND attnum > 0 AND NOT attisdropped"
            )
        }
        assert GRANTED_COLUMNS < columns
        for column in sorted(GRANTED_COLUMNS):
            status = await conn.execute(
                f"UPDATE profiles SET {column} = {GRANTED_VALUES[column]} WHERE id = $1",
                world.parent_a,
            )
            assert (column, status) == (column, "UPDATE 1")
        for column in sorted(columns - GRANTED_COLUMNS):
            # id, created_at, updated_at, last_login_at: column privilege denied.
            await _denied(
                conn, f"UPDATE profiles SET {column} = {column} WHERE id = $1", world.parent_a
            )


async def test_updated_at_is_maintained_by_the_trigger(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        before = await conn.fetchval(
            "SELECT updated_at FROM profiles WHERE id = $1", world.parent_a
        )
        assert (
            await conn.execute(
                "UPDATE profiles SET full_name = 'Renamed' WHERE id = $1", world.parent_a
            )
            == "UPDATE 1"
        )
        row = await conn.fetchrow(
            "SELECT updated_at, now() AS tx_now FROM profiles WHERE id = $1", world.parent_a
        )
        # Set by the BEFORE UPDATE trigger, without any privilege on the column.
        assert row["updated_at"] == row["tx_now"] and row["updated_at"] > before
        # The runtime role cannot set it itself.
        await _denied(conn, "UPDATE profiles SET updated_at = now() WHERE id = $1", world.parent_a)


@pytest.mark.parametrize("column", sorted(GRANTED_VALUES))
@pytest.mark.parametrize("target", ["own", "other"])
async def test_the_api_role_still_cannot_update_profiles(
    migrated: DbHandle, world: World, column: str, target: str
) -> None:
    victim = world.parent_a if target == "own" else world.parent_b
    async with api_tx(migrated, world.parent_a) as conn:
        await _denied(
            conn, f"UPDATE profiles SET {column} = {GRANTED_VALUES[column]} WHERE id = $1", victim
        )


# --- Referential integrity outside the API -----------------------------------------


async def test_supabase_cannot_hard_delete_an_anchored_auth_user(
    migrated: DbHandle, world: World
) -> None:
    """A dashboard hard delete runs as supabase_auth_admin; RESTRICT stops it."""
    async with admin_tx(migrated) as conn:
        await conn.execute("SET LOCAL ROLE supabase_auth_admin")
        with pytest.raises(asyncpg.ForeignKeyViolationError, match="auth_users"):
            await conn.execute("DELETE FROM auth.users WHERE id = $1", world.parent_a)


async def test_an_auth_user_without_a_dinsii_identity_can_still_be_deleted(
    migrated: DbHandle,
) -> None:
    user = uuid4()
    async with admin_tx(migrated) as conn:
        await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", user)
        await conn.execute("SET LOCAL ROLE supabase_auth_admin")
        assert await conn.execute("DELETE FROM auth.users WHERE id = $1", user) == "DELETE 1"


async def test_even_the_anchor_owner_cannot_orphan_a_profile(
    migrated: DbHandle, world: World
) -> None:
    """The administrator owns the anchor, but RESTRICT protects profiles from it too."""
    async with connect(migrated.platform_admin_url) as conn:
        transaction = conn.transaction()
        await transaction.start()
        try:
            with pytest.raises(asyncpg.ForeignKeyViolationError, match="profiles"):
                await conn.execute(
                    "DELETE FROM identity_anchor.auth_users WHERE id = $1", world.parent_a
                )
        finally:
            await transaction.rollback()
