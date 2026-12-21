"""Staff and student lists, staff provisioning and the demo seed against real PostgreSQL.

Read tests share the session database; anything that writes gets a fresh
database at head with the synthetic world. Real dinsii_api, RLS, migration 006's
policies, the system-role audit inserts and the identity-anchor foreign key.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Iterator
from typing import Any
from uuid import UUID, uuid4

import asyncpg
import pytest
from alembic import command
from fastapi.testclient import TestClient

from app.db.session import Database
from app.domain.identity.staff_provisioning import ProvisionRefusedError, provision_staff
from app.domain.platform.demo_seed import run_seed
from tests.integration.conftest import DbHandle, api_tx, connect
from tests.integration.test_api_integration import API, TokenFactory, _client, _settings
from tests.integration.world import World, seed_world

pytestmark = pytest.mark.integration


@pytest.fixture
def api(migrated: DbHandle) -> Iterator[tuple[TestClient, TokenFactory]]:
    client, tokens = _client(migrated.api_url)
    with client:
        yield client, tokens


@pytest.fixture
def writable(
    fresh_database: Callable[..., DbHandle],
) -> Iterator[tuple[DbHandle, World, TestClient, TokenFactory]]:
    handle = fresh_database()
    command.upgrade(handle.alembic_config(), "head")
    world = asyncio.run(seed_world(handle.admin_url))
    client, tokens = _client(handle.api_url)
    with client:
        yield handle, world, client, tokens


def _get(api: tuple[TestClient, TokenFactory], path: str, user: UUID) -> Any:
    client, tokens = api
    return client.get(f"{API}{path}", headers=tokens.headers(user))


async def _fetch(url: str, sql: str, *args: Any) -> list[Any]:
    async with connect(url) as conn:
        return list(await conn.fetch(sql, *args))


def _run(coro: Any) -> Any:
    return asyncio.run(coro)


async def _with_database(handle: DbHandle, fn: Callable[[Database], Any]) -> Any:
    database = Database.from_settings(_settings(handle.api_url))
    try:
        return await fn(database)
    finally:
        await database.dispose()


# --- RLS (migration 006) -------------------------------------------------------------


async def test_only_a_super_admin_reads_every_student(migrated: DbHandle, world: World) -> None:
    sql = "SELECT id FROM students"
    async with api_tx(migrated, world.super_admin) as conn:
        everyone = {row["id"] for row in await conn.fetch(sql)}
    assert {world.student_a, world.student_a2, world.student_b, world.student_p} <= everyone
    for user in (world.publisher, world.editor, world.stranger):
        async with api_tx(migrated, user) as conn:
            assert await conn.fetch(sql) == [], user


async def test_super_admin_policy_does_not_open_profiles_or_roles(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.super_admin) as conn:
        profiles = {row["id"] for row in await conn.fetch("SELECT id FROM profiles")}
        roles = {row["user_id"] for row in await conn.fetch("SELECT user_id FROM user_roles")}
    assert profiles == {world.super_admin}
    assert roles == {world.super_admin}


async def test_system_may_insert_only_institute_orgs_for_a_super_admin(
    migrated: DbHandle, world: World
) -> None:
    insert = "INSERT INTO organizations (name, slug, type) VALUES ($1, $2, $3) RETURNING id"
    async with api_tx(migrated, world.super_admin, system=True) as conn:
        assert await conn.fetchval(insert, "Synthetic School", "syn-school", "institute")
    async with api_tx(migrated, world.super_admin, system=True) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.fetchval(insert, "Second platform", "syn-platform", "platform")
    for user in (world.publisher, world.editor, None):
        async with api_tx(migrated, user, system=True) as conn:
            with pytest.raises(asyncpg.InsufficientPrivilegeError):
                await conn.fetchval(insert, "Synthetic School", "syn-school-2", "institute")
    async with api_tx(migrated, world.super_admin, system=True) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):  # column grant: no status
            await conn.execute(
                "INSERT INTO organizations (name, slug, type, status) "
                "VALUES ('S', 'syn-s', 'institute', 'suspended')"
            )
    async with api_tx(migrated, world.super_admin) as conn:  # dinsii_api itself: no INSERT
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.fetchval(insert, "Synthetic School", "syn-school-3", "institute")


# --- GET /cms/staff --------------------------------------------------------------------


def test_super_admin_lists_staff_with_roles_and_no_contacts(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    response = _get(api, "/cms/staff", world.super_admin)
    assert response.status_code == 200
    items = {UUID(item["id"]): item for item in response.json()["items"]}
    assert {world.editor, world.publisher, world.super_admin} <= set(items)
    assert items[world.editor]["roles"] == ["content_editor"]
    assert items[world.publisher]["roles"] == ["content_publisher"]
    for parent_or_child in (world.parent_a, world.child_a_user):
        assert parent_or_child not in items
    for item in items.values():
        assert set(item) == {"id", "full_name", "roles", "created_at"}
        assert not {"parent", "student"} & set(item["roles"])


@pytest.mark.parametrize("path", ["/cms/staff", "/cms/students"])
@pytest.mark.parametrize("who", ["publisher", "editor", "parent_a", "child_a_user"])
def test_people_lists_are_403_for_everyone_else(
    api: tuple[TestClient, TokenFactory], world: World, path: str, who: str
) -> None:
    response = _get(api, path, getattr(world, who))
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden"


def test_people_lists_need_a_profile(api: tuple[TestClient, TokenFactory]) -> None:
    for path in ("/cms/staff", "/cms/students"):
        assert _get(api, path, uuid4()).status_code == 403


# --- GET /cms/students ------------------------------------------------------------------


def test_students_are_paged_with_minimal_fields_and_every_read_is_audited(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    seen: list[str] = []
    after: str | None = None
    calls = 0
    for _ in range(10):
        calls += 1
        query = "?limit=2" + (f"&after={after}" if after else "")
        response = client.get(
            f"{API}/cms/students{query}",
            headers={**tokens.headers(world.super_admin), "X-Request-ID": "people-test"},
        )
        assert response.status_code == 200
        body = response.json()
        assert len(body["items"]) <= 2
        for item in body["items"]:
            assert set(item) == {"id", "display_name", "board", "grade", "status", "created_at"}
        seen += [item["id"] for item in body["items"]]
        after = body["next_cursor"]
        if after is None:
            break
    assert len(seen) == len(set(seen))
    assert {str(world.student_a), str(world.student_b), str(world.student_p)} <= set(seen)

    rows = _run(
        _fetch(
            handle.admin_url,
            "SELECT actor_id, actor_role, action, entity_type, new_values::text AS v "
            "FROM audit_log WHERE action = 'students.list' AND request_id = 'people-test'",
        )
    )
    assert len(rows) == calls  # one audit row per read, empty pages included
    assert {r["actor_id"] for r in rows} == {world.super_admin}
    assert {r["actor_role"] for r in rows} == {"super_admin"}
    assert all("Kid" not in r["v"] for r in rows)  # counts and cursors, never names


def test_students_rejects_a_bad_cursor(api: tuple[TestClient, TokenFactory], world: World) -> None:
    assert _get(api, "/cms/students?after=not-a-uuid", world.super_admin).status_code == 422
    assert _get(api, "/cms/students?limit=101", world.super_admin).status_code == 422
    unknown = _get(api, f"/cms/students?after={uuid4()}", world.super_admin).json()
    assert unknown == {"items": [], "next_cursor": None}


def test_a_forbidden_student_read_writes_no_audit_row(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    assert (
        client.get(f"{API}/cms/students", headers=tokens.headers(world.publisher)).status_code
        == 403
    )
    rows = _run(_fetch(handle.admin_url, "SELECT 1 FROM audit_log WHERE action = 'students.list'"))
    assert rows == []


# --- staff provisioning -----------------------------------------------------------------


async def _new_auth_user(handle: DbHandle) -> UUID:
    user = uuid4()
    async with connect(handle.admin_url) as conn:
        await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", user)
    return user


def test_provisioning_creates_profile_role_and_audit_then_is_idempotent(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    user = _run(_new_auth_user(handle))

    async def provision(database: Database) -> Any:
        return await provision_staff(
            database,
            user_id=user,
            full_name="Synthetic New Editor",
            role="content_editor",
            actor_id=world.super_admin,
            dry_run=False,
        )

    first = _run(_with_database(handle, provision))
    assert first.profile_created and first.role_added
    again = _run(_with_database(handle, provision))
    assert not again.changed

    me = client.get(f"{API}/me", headers=tokens.headers(user)).json()
    assert [r["role"] for r in me["roles"]] == ["content_editor"]
    assert client.get(f"{API}/cms/concepts", headers=tokens.headers(user)).status_code == 200
    rows = _run(
        _fetch(
            handle.admin_url,
            "SELECT actor_id FROM audit_log WHERE action = 'staff.provision' AND entity_id = $1",
            str(user),
        )
    )
    assert [r["actor_id"] for r in rows] == [world.super_admin, world.super_admin]
    email = _run(_fetch(handle.admin_url, "SELECT email FROM profiles WHERE id = $1", user))
    assert email[0]["email"] is None


def test_provisioning_refuses_an_unknown_auth_user_and_writes_nothing(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, _client_, _tokens = writable
    user = uuid4()  # not in auth.users

    async def provision(database: Database) -> Any:
        return await provision_staff(
            database,
            user_id=user,
            full_name="Nobody",
            role="content_editor",
            actor_id=world.super_admin,
            dry_run=False,
        )

    with pytest.raises(ProvisionRefusedError, match="Supabase dashboard"):
        _run(_with_database(handle, provision))
    assert _run(_fetch(handle.admin_url, "SELECT 1 FROM profiles WHERE id = $1", user)) == []


def test_first_super_admin_is_refused_when_one_exists(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, _world, _client_, _tokens = writable
    user = _run(_new_auth_user(handle))

    async def provision(database: Database) -> Any:
        return await provision_staff(
            database,
            user_id=user,
            full_name="Synthetic Admin",
            role="super_admin",
            actor_id=None,
            dry_run=False,
        )

    with pytest.raises(ProvisionRefusedError, match="already exists"):
        _run(_with_database(handle, provision))


def test_first_super_admin_on_an_empty_database(fresh_database: Callable[..., DbHandle]) -> None:
    handle = fresh_database()
    command.upgrade(handle.alembic_config(), "head")
    user = _run(_new_auth_user(handle))

    async def provision(database: Database) -> Any:
        return await provision_staff(
            database,
            user_id=user,
            full_name="Synthetic First Admin",
            role="super_admin",
            actor_id=None,
            dry_run=False,
        )

    result = _run(_with_database(handle, provision))
    assert result.first_super_admin and result.profile_created and result.role_added
    rows = _run(_fetch(handle.admin_url, "SELECT role FROM user_roles WHERE user_id = $1", user))
    assert [r["role"] for r in rows] == ["super_admin"]


# --- demo seed ---------------------------------------------------------------------------


def test_seed_on_an_empty_database_then_import_and_reseed(
    fresh_database: Callable[..., DbHandle],
) -> None:
    handle = fresh_database()
    command.upgrade(handle.alembic_config(), "head")
    admin = _run(_new_auth_user(handle))

    async def first_admin(database: Database) -> Any:
        return await provision_staff(
            database,
            user_id=admin,
            full_name="Synthetic Admin",
            role="super_admin",
            actor_id=None,
            dry_run=False,
        )

    _run(_with_database(handle, first_admin))

    dry = _run(_with_database(handle, lambda db: run_seed(db, admin, dry_run=True)))
    assert dry.students_created == 12
    assert _run(_fetch(handle.admin_url, "SELECT 1 FROM students")) == []

    seeded = _run(_with_database(handle, lambda db: run_seed(db, admin, dry_run=False)))
    assert seeded.students_created == 12 and seeded.audit_rows == 13 + 1 + 12
    again = _run(_with_database(handle, lambda db: run_seed(db, admin, dry_run=False)))
    assert again.students_created == 0 and again.students_existing == 12 and again.audit_rows == 0

    students = _run(
        _fetch(
            handle.admin_url,
            "SELECT s.display_name, s.user_id, s.date_of_birth, s.status, o.type, o.slug "
            "FROM students s JOIN organizations o ON o.id = s.organization_id",
        )
    )
    assert len(students) == 12
    for row in students:
        assert row["display_name"].startswith("Demo Student ")
        assert row["user_id"] is None and row["date_of_birth"] is None
        assert row["status"] == "pending_consent"
        assert (row["type"], row["slug"]) == ("institute", "demo-school")
    published = _run(
        _fetch(
            handle.admin_url,
            "SELECT (SELECT status FROM boards WHERE code = 'CBSE') AS b, "
            "(SELECT status FROM grades WHERE number = 8) AS g, "
            "(SELECT status FROM subjects WHERE code = 'english') AS s, "
            "(SELECT status FROM languages WHERE code = 'en') AS l",
        )
    )[0]
    assert set(published.values()) == {"published"}


SEED_TABLES = (
    "boards",
    "grades",
    "languages",
    "subjects",
    "organizations",
    "students",
    "audit_log",
)
# Identity, guardian and consent tables: the seed must leave every one untouched.
UNTOUCHED_TABLES = (
    "auth.users",
    "identity_anchor.auth_users",
    "profiles",
    "user_roles",
    "parent_student_links",
    "consents",
)
THREE = ["demo_student_01", "demo_student_02", "demo_student_03"]


async def _counts(url: str) -> dict[str, int]:
    async with connect(url) as conn:
        return {
            table: await conn.fetchval(f"SELECT count(*) FROM {table}")  # constants above
            for table in (*SEED_TABLES, *UNTOUCHED_TABLES)
        }


def _empty_database_with_a_super_admin(
    fresh_database: Callable[..., DbHandle],
) -> tuple[DbHandle, UUID]:
    handle = fresh_database()
    command.upgrade(handle.alembic_config(), "head")
    admin = _run(_new_auth_user(handle))

    async def first_admin(database: Database) -> Any:
        return await provision_staff(
            database,
            user_id=admin,
            full_name="Synthetic Admin",
            role="super_admin",
            actor_id=None,
            dry_run=False,
        )

    _run(_with_database(handle, first_admin))
    return handle, admin


def test_seed_dry_run_of_three_rolls_back_every_table(
    fresh_database: Callable[..., DbHandle],
) -> None:
    handle, admin = _empty_database_with_a_super_admin(fresh_database)
    before = _run(_counts(handle.admin_url))

    dry = _run(_with_database(handle, lambda db: run_seed(db, admin, students=3, dry_run=True)))

    assert dry.dry_run
    assert (dry.students_created, dry.audit_rows) == (3, 13 + 1 + 3)
    assert [outcome for *_, outcome in dry.reference] == ["created (published)"] * 13
    assert _run(_counts(handle.admin_url)) == before
    leftovers = _run(
        _fetch(handle.admin_url, "SELECT 1 FROM audit_log WHERE request_id = $1", dry.request_id)
    )
    assert leftovers == []


def test_seed_of_three_creates_login_free_students_audits_them_and_reruns_cleanly(
    fresh_database: Callable[..., DbHandle],
) -> None:
    handle, admin = _empty_database_with_a_super_admin(fresh_database)
    before = _run(_counts(handle.admin_url))

    seeded = _run(_with_database(handle, lambda db: run_seed(db, admin, students=3, dry_run=False)))
    assert (seeded.students_created, seeded.students_existing, seeded.audit_rows) == (3, 0, 17)

    after = _run(_counts(handle.admin_url))
    assert {t: after[t] - before[t] for t in SEED_TABLES} == {
        "boards": 1,
        "grades": 10,
        "languages": 1,
        "subjects": 1,
        "organizations": 1,
        "students": 3,
        "audit_log": 17,
    }
    assert {t: after[t] for t in UNTOUCHED_TABLES} == {t: before[t] for t in UNTOUCHED_TABLES}

    students = _run(
        _fetch(
            handle.admin_url,
            "SELECT s.id, s.username, s.display_name, s.user_id, s.date_of_birth, s.status, "
            "s.referral_source, s.organization_id, o.slug, o.type, g.number AS grade, "
            "b.code AS board, l.code AS language "
            "FROM students s JOIN organizations o ON o.id = s.organization_id "
            "JOIN grades g ON g.id = s.grade_id JOIN boards b ON b.id = s.board_id "
            "JOIN languages l ON l.id = s.language_id ORDER BY s.username",
        )
    )
    assert [row["username"] for row in students] == THREE
    assert [row["display_name"] for row in students] == [
        "Demo Student 01",
        "Demo Student 02",
        "Demo Student 03",
    ]
    for row in students:
        assert row["user_id"] is None and row["date_of_birth"] is None
        assert row["status"] == "pending_consent"
        assert row["referral_source"] == "synthetic-demo"
        assert (row["slug"], row["type"]) == ("demo-school", "institute")
        assert (row["grade"], row["board"], row["language"]) == (8, "CBSE", "en")
    no_links = _run(
        _fetch(
            handle.admin_url,
            "SELECT 1 FROM parent_student_links WHERE student_id = ANY($1::uuid[]) "
            "UNION ALL SELECT 1 FROM consents WHERE student_id = ANY($1::uuid[])",
            [row["id"] for row in students],
        )
    )
    assert no_links == []

    audit = _run(
        _fetch(
            handle.admin_url,
            "SELECT actor_id, actor_role, organization_id, action, entity_type, entity_id, "
            "new_values::text AS v, reason FROM audit_log WHERE request_id = $1",
            seeded.request_id,
        )
    )
    assert seeded.request_id.startswith("seed:")
    assert sorted(row["action"] for row in audit) == sorted(
        ["board.create", "language.create", "subject.create"]
        + ["grade.create"] * 10
        + ["organization.create"]
        + ["student.create"] * 3
    )
    assert {(row["actor_id"], row["actor_role"]) for row in audit} == {(admin, "super_admin")}
    assert {row["reason"] for row in audit} == {"synthetic demo seed (scripts/seed_demo.py)"}
    student_audit = [row for row in audit if row["action"] == "student.create"]
    assert {row["entity_id"] for row in student_audit} == {str(row["id"]) for row in students}
    assert {row["organization_id"] for row in student_audit} == {students[0]["organization_id"]}
    assert all('"synthetic": true' in row["v"] for row in student_audit)

    again = _run(_with_database(handle, lambda db: run_seed(db, admin, students=3, dry_run=False)))
    assert (again.students_created, again.students_existing, again.audit_rows) == (0, 3, 0)
    assert _run(_counts(handle.admin_url)) == after
    rerun_audit = _run(
        _fetch(handle.admin_url, "SELECT 1 FROM audit_log WHERE request_id = $1", again.request_id)
    )
    assert rerun_audit == []


def test_seed_failing_mid_transaction_rolls_back_everything(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    """A live demo_student_02 in another organization makes the second student insert
    violate students_username_uq, after the organization and student 01 were written.
    """
    from sqlalchemy.exc import IntegrityError

    handle, world, _client_, _tokens = writable

    async def occupy_username() -> None:
        async with connect(handle.admin_url) as conn:
            await conn.execute(
                "INSERT INTO students (organization_id, username, display_name, grade_id, "
                "board_id, language_id) VALUES ($1, 'demo_student_02', 'Synthetic Other', "
                "$2, $3, $4)",
                world.org_b,
                world.grade_8,
                world.board_cbse,
                world.language_en,
            )

    _run(occupy_username())
    before = _run(_counts(handle.admin_url))

    with pytest.raises(IntegrityError, match="students_username_uq"):
        _run(
            _with_database(
                handle, lambda db: run_seed(db, world.super_admin, students=3, dry_run=False)
            )
        )

    assert _run(_counts(handle.admin_url)) == before
    assert (
        _run(_fetch(handle.admin_url, "SELECT 1 FROM organizations WHERE slug = 'demo-school'"))
        == []
    )
    assert (
        _run(_fetch(handle.admin_url, "SELECT 1 FROM audit_log WHERE request_id LIKE 'seed:%'"))
        == []
    )


def test_seed_refuses_a_non_super_admin(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    from app.domain.platform.demo_seed import SeedRefusedError

    handle, world, _client_, _tokens = writable
    with pytest.raises(SeedRefusedError):
        _run(_with_database(handle, lambda db: run_seed(db, world.publisher, dry_run=False)))
