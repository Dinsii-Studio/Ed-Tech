"""Row-level security, validated as the restricted roles (Blueprint §14.7).

Every query here runs as dinsii_api (or dinsii_system via SET LOCAL ROLE),
never as a superuser. All writes are rolled back.
"""

from __future__ import annotations

from uuid import UUID

import asyncpg
import pytest

from tests.integration.conftest import DbHandle, admin_tx, api_tx
from tests.integration.world import World

pytestmark = pytest.mark.integration

API_READABLE_TABLES = (
    "organizations", "profiles", "user_roles", "boards", "grades", "languages", "students",
    "parent_student_links", "invitations", "consent_documents", "consents", "audit_log",
    "activity_log", "config_items", "config_versions", "config_epoch", "subjects", "chapters",
    "concepts", "chapter_concepts", "concept_prerequisites",
)  # fmt: skip


async def _ids(conn: asyncpg.Connection, sql: str, *args: object) -> set[UUID]:
    return {row[0] for row in await conn.fetch(sql, *args)}


# --- Unauthenticated / no context ------------------------------------------


@pytest.mark.parametrize("table", API_READABLE_TABLES)
async def test_no_request_context_sees_nothing(migrated: DbHandle, table: str) -> None:
    async with api_tx(migrated, None) as conn:
        assert await conn.fetchval(f"SELECT count(*) FROM {table}") == 0


@pytest.mark.parametrize("table", ("idempotency_keys", "login_attempts"))
async def test_system_only_tables_are_not_readable_by_api(migrated: DbHandle, table: str) -> None:
    async with api_tx(migrated, None) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.fetch(f"SELECT * FROM {table}")


async def test_unknown_user_sees_no_identity_data(migrated: DbHandle) -> None:
    unknown = UUID("00000000-0000-4000-8000-000000000001")
    async with api_tx(migrated, unknown) as conn:
        for table in ("profiles", "user_roles", "students", "parent_student_links", "consents"):
            assert await conn.fetchval(f"SELECT count(*) FROM {table}") == 0, table


async def test_malformed_context_fails_closed(migrated: DbHandle) -> None:
    async with api_tx(migrated, None) as conn:
        await conn.execute("SELECT set_config('app.user_id', 'not-a-uuid', true)")
        with pytest.raises(asyncpg.InvalidTextRepresentationError):
            await conn.fetch("SELECT * FROM students")


# --- Parent and child isolation -------------------------------------------


async def test_parent_sees_only_linked_children(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        seen = await _ids(conn, "SELECT id FROM students")
    assert seen == {world.student_a, world.student_a2}


async def test_revoked_link_grants_nothing(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_b) as conn:
        seen = await _ids(conn, "SELECT id FROM students")
        assert world.student_a not in seen
        assert seen == {world.student_b, world.student_p}
        assert (
            await conn.fetchval(
                "SELECT count(*) FROM consents WHERE student_id = $1", world.student_a
            )
            == 0
        )


async def test_parent_cannot_read_another_familys_child_by_id(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        assert await conn.fetch("SELECT * FROM students WHERE id = $1", world.student_b) == []
        assert (
            await conn.fetch("SELECT * FROM activity_log WHERE student_id = $1", world.student_b)
            == []
        )


async def test_child_sees_only_their_own_record(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.child_a_user) as conn:
        assert await _ids(conn, "SELECT id FROM students") == {world.student_a}
        assert await conn.fetch("SELECT * FROM students WHERE id = $1", world.student_b) == []
        # A child does not see guardian links, consents or other profiles.
        assert await conn.fetchval("SELECT count(*) FROM parent_student_links") == 0
        assert await conn.fetchval("SELECT count(*) FROM consents") == 0
        assert await _ids(conn, "SELECT id FROM profiles") == {world.child_a_user}


async def test_profiles_and_roles_are_self_only(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        assert await _ids(conn, "SELECT id FROM profiles") == {world.parent_a}
        assert {r["user_id"] for r in await conn.fetch("SELECT user_id FROM user_roles")} == {
            world.parent_a
        }
        assert await _ids(conn, "SELECT id FROM organizations") == {world.platform_org}


async def test_parent_reads_own_childs_consents_and_activity(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        assert await _ids(conn, "SELECT id FROM consents") == {world.consent_a}
        rows = await conn.fetch("SELECT student_id FROM activity_log")
        assert {row["student_id"] for row in rows} == {world.student_a}


@pytest.mark.parametrize(
    "statement",
    [
        "INSERT INTO students (organization_id, username, display_name, grade_id, board_id, "
        "language_id) SELECT organization_id, 'syn_intruder', 'x', grade_id, board_id, "
        "language_id FROM students LIMIT 1",
        "UPDATE students SET display_name = 'changed'",
        "DELETE FROM students",
        "INSERT INTO parent_student_links (parent_user_id, student_id, relation) "
        "VALUES (app.current_user_id(), gen_random_uuid(), 'other')",
        "UPDATE parent_student_links SET status = 'active'",
        "INSERT INTO consents (student_id, consent_document_id, given_by, verification_method) "
        "VALUES (gen_random_uuid(), gen_random_uuid(), app.current_user_id(), 'staff_verified')",
        "UPDATE profiles SET full_name = 'changed'",
        "INSERT INTO user_roles (user_id, role, organization_id) "
        "VALUES (app.current_user_id(), 'super_admin', gen_random_uuid())",
        "INSERT INTO audit_log (action, entity_type) VALUES ('x', 'y')",
        "UPDATE config_epoch SET epoch = epoch + 1",
    ],
)
async def test_api_role_cannot_write_identity_or_platform_tables(
    migrated: DbHandle, world: World, statement: str
) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute(statement)


async def test_cross_family_link_cannot_be_forged_even_as_system_without_rights(
    migrated: DbHandle, world: World
) -> None:
    """dinsii_system can write links (service code gates it), but not delete them."""
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        # Each denial aborts its savepoint only, so both are checked.
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute("DELETE FROM parent_student_links")
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute(
                    "UPDATE students SET display_name = 'x' WHERE id = $1", world.student_b
                )


async def test_system_role_writes_only_the_granted_columns(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        await conn.execute("UPDATE students SET status = 'active' WHERE id = $1", world.student_a2)
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute(
                "UPDATE consents SET student_id = $1 WHERE id = $2",
                world.student_b,
                world.consent_a,
            )


async def test_student_row_lock_convention_works_for_system(
    migrated: DbHandle, world: World
) -> None:
    """Manual §8.6 / T3: FOR NO KEY UPDATE needs only the column UPDATE grant."""
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        locked = await conn.fetchval(
            "SELECT id FROM students WHERE id = $1 FOR NO KEY UPDATE", world.student_a
        )
        assert locked == world.student_a


# --- Curriculum -------------------------------------------------------------


async def test_learner_sees_only_published_curriculum(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.child_a_user) as conn:
        assert await _ids(conn, "SELECT id FROM subjects") == {world.subject_maths}
        assert await _ids(conn, "SELECT id FROM chapters") == {world.ch_pub, world.ch_state}
        assert await _ids(conn, "SELECT id FROM concepts") == {world.k_pub, world.k_pub2}
        links = await conn.fetch("SELECT chapter_id, concept_id FROM chapter_concepts")
        assert {(r["chapter_id"], r["concept_id"]) for r in links} == {
            (world.ch_pub, world.k_pub),
            (world.ch_pub, world.k_pub2),
        }
        prereqs = await conn.fetch(
            "SELECT concept_id, requires_concept_id FROM concept_prerequisites"
        )
        assert {(r["concept_id"], r["requires_concept_id"]) for r in prereqs} == {
            (world.k_pub2, world.k_pub)
        }
        assert await _ids(conn, "SELECT id FROM boards") == {world.board_cbse}
        assert await _ids(conn, "SELECT id FROM grades") == {world.grade_8}


async def test_unpublished_content_is_invisible_by_id(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        assert await conn.fetch("SELECT * FROM subjects WHERE id = $1", world.subject_science) == []
        assert await conn.fetch("SELECT * FROM chapters WHERE id = $1", world.ch_draft) == []
        assert await conn.fetch("SELECT * FROM concepts WHERE id = $1", world.k_draft) == []


async def test_tenant_content_is_visible_only_to_its_organization(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        assert await conn.fetch("SELECT * FROM chapters WHERE id = $1", world.ch_orgb) == []
        assert await conn.fetch("SELECT * FROM concepts WHERE id = $1", world.k_orgb) == []
    async with api_tx(migrated, world.member_b) as conn:
        assert await _ids(conn, "SELECT id FROM chapters WHERE id = $1", world.ch_orgb) == {
            world.ch_orgb
        }


async def test_content_staff_see_drafts(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.editor) as conn:
        assert world.k_draft in await _ids(conn, "SELECT id FROM concepts")
        assert world.subject_science in await _ids(conn, "SELECT id FROM subjects")


async def test_editor_cannot_publish_but_publisher_can(migrated: DbHandle, world: World) -> None:
    insert = (
        "INSERT INTO concepts (code, difficulty, est_minutes, status) "
        "VALUES ($1, 1, 5, $2) RETURNING id"
    )
    async with api_tx(migrated, world.editor) as conn:
        draft_id = await conn.fetchval(insert, "syn-editor-draft", "draft")
        assert draft_id is not None
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute("UPDATE concepts SET status = 'published' WHERE id = $1", draft_id)
    async with api_tx(migrated, world.editor) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.fetchval(insert, "syn-editor-pub", "published")
    async with api_tx(migrated, world.publisher) as conn:
        assert await conn.fetchval(insert, "syn-publisher-pub", "published") is not None


@pytest.mark.parametrize("person", ["parent_a", "child_a_user", "stranger"])
async def test_non_staff_cannot_write_content(
    migrated: DbHandle, world: World, person: str
) -> None:
    async with api_tx(migrated, getattr(world, person)) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():  # savepoint: the denial must not end the test
                await conn.execute(
                    "INSERT INTO concepts (code, difficulty, est_minutes) VALUES ('syn-x', 1, 5)"
                )
        updated = await conn.execute(
            "UPDATE subjects SET name_en = 'changed' WHERE id = $1", world.subject_maths
        )
        assert updated == "UPDATE 0"


async def test_consent_documents_published_only_except_super_admin(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.stranger) as conn:
        seen = await _ids(conn, "SELECT id FROM consent_documents")
        assert seen == {world.terms_v1, world.privacy_v1, world.privacy_v2_future}
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute(
                "INSERT INTO consent_documents (kind, version, language, body_ref, "
                "effective_from) VALUES ('terms', 9, 'en', 'x', now())"
            )
    async with api_tx(migrated, world.super_admin) as conn:
        assert world.terms_v2_draft in await _ids(conn, "SELECT id FROM consent_documents")


async def test_config_only_active_versions_for_signed_in_users(
    migrated: DbHandle, world: World
) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        statuses = [r["status"] for r in await conn.fetch("SELECT status FROM config_versions")]
        assert statuses == ["active"]
        assert await conn.fetchval("SELECT epoch FROM config_epoch") == 0


async def test_audit_log_is_readable_by_super_admin_only(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a) as conn:
        assert await conn.fetchval("SELECT count(*) FROM audit_log") == 0
    async with api_tx(migrated, world.super_admin) as conn:
        assert await conn.fetchval("SELECT count(*) FROM audit_log") >= 1


# --- Append-only ------------------------------------------------------------


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE audit_log SET action = 'tampered'",
        "DELETE FROM audit_log",
        "TRUNCATE audit_log",
        "UPDATE activity_log SET event_type = 'tampered'",
        "DELETE FROM activity_log",
        "UPDATE activity_log_2026_12 SET event_type = 'tampered'",
        "DELETE FROM activity_log_2026_12",
    ],
)
async def test_append_only_tables_reject_changes_even_for_a_superuser(
    migrated: DbHandle, statement: str
) -> None:
    async with admin_tx(migrated) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError, match="append-only"):
            await conn.execute(statement)


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE audit_log SET action = 'tampered'",
        "DELETE FROM audit_log",
        "UPDATE activity_log SET event_type = 'tampered'",
        "DELETE FROM activity_log",
    ],
)
async def test_append_only_tables_reject_changes_from_the_system_role(
    migrated: DbHandle, world: World, statement: str
) -> None:
    async with api_tx(migrated, world.super_admin, system=True) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await conn.execute(statement)


async def test_system_role_can_append_audit_and_activity(migrated: DbHandle, world: World) -> None:
    async with api_tx(migrated, world.parent_a, system=True) as conn:
        await conn.execute(
            "INSERT INTO audit_log (actor_id, action, entity_type) VALUES ($1, 'test', 'test')",
            world.parent_a,
        )
        await conn.execute(
            "INSERT INTO activity_log (student_id, event_type, occurred_at) "
            "VALUES ($1, 'test', TIMESTAMPTZ '2027-01-02 00:00:00+00')",
            world.student_a,
        )
