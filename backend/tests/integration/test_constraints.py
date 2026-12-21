"""Keys, unique and check constraints, partitions, triggers, rollback.

These run as the superuser inside rolled-back transactions on purpose: they test
the constraints themselves, independent of RLS (covered in test_rls.py).
"""

from __future__ import annotations

import secrets
from collections.abc import Awaitable, Callable
from uuid import uuid4

import asyncpg
import pytest

from tests.integration.conftest import DbHandle, admin_tx, connect
from tests.integration.world import World

pytestmark = pytest.mark.integration

Violation = type[asyncpg.PostgresError]


async def _expect(
    migrated: DbHandle,
    error: Violation,
    action: Callable[[asyncpg.Connection], Awaitable[object]],
) -> None:
    async with admin_tx(migrated) as conn:
        with pytest.raises(error):
            await action(conn)


async def test_profile_requires_an_auth_user(migrated: DbHandle) -> None:
    await _expect(
        migrated,
        asyncpg.ForeignKeyViolationError,
        lambda c: c.execute("INSERT INTO profiles (id, full_name) VALUES ($1, 'x')", uuid4()),
    )


async def test_profile_requires_an_anchor_even_for_a_real_auth_user(migrated: DbHandle) -> None:
    async def add(conn: asyncpg.Connection) -> None:
        user = uuid4()
        await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", user)
        await conn.execute("INSERT INTO profiles (id, full_name) VALUES ($1, 'x')", user)

    await _expect(migrated, asyncpg.ForeignKeyViolationError, add)


async def test_anchor_requires_a_real_auth_user(migrated: DbHandle) -> None:
    await _expect(
        migrated,
        asyncpg.ForeignKeyViolationError,
        lambda c: c.execute("INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", uuid4()),
    )


@pytest.mark.parametrize(
    ("sql", "error"),
    [
        (
            "INSERT INTO organizations (name, slug, type) VALUES ('x', 'Bad Slug', 'institute')",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO organizations (name, slug, type) VALUES ('x', 'second-platform', "
            "'platform')",
            asyncpg.UniqueViolationError,
        ),
        (
            "INSERT INTO organizations (name, slug, type) VALUES ('x', 'dinsii', 'institute')",
            asyncpg.UniqueViolationError,
        ),
        (
            "INSERT INTO grades (number, label) VALUES (13, 'x')",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO grades (number, label) VALUES (8, 'duplicate')",
            asyncpg.UniqueViolationError,
        ),
        (
            "INSERT INTO boards (code, name_en, status) VALUES ('X', 'x', 'live')",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO config_epoch (id, epoch) VALUES (2, 0)",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO config_epoch (id, epoch) VALUES (1, 0)",
            asyncpg.UniqueViolationError,
        ),
        (
            "INSERT INTO concepts (code, difficulty, est_minutes) VALUES ('syn-bad', 6, 5)",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO concepts (code, difficulty, est_minutes) VALUES ('syn-bad', 1, 0)",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO concepts (code, difficulty, est_minutes) VALUES ('syn-concept-pub', 1, 5)",
            asyncpg.UniqueViolationError,
        ),
        (
            "INSERT INTO idempotency_keys (user_id, route, key, request_hash, status, expires_at) "
            "VALUES (gen_random_uuid(), 'r', gen_random_uuid(), '\\x00', 'bogus', now())",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO config_items (key, scope, value_type) VALUES ('k', 'organization', 't')",
            asyncpg.CheckViolationError,
        ),
        (
            "INSERT INTO config_items (key, scope, value_type) "
            "VALUES ('consent.approved_methods', 'global', 't')",
            asyncpg.UniqueViolationError,
        ),
        (
            "INSERT INTO activity_log (student_id, event_type, occurred_at) "
            "VALUES (gen_random_uuid(), 'x', '2026-12-20')",
            asyncpg.ForeignKeyViolationError,
        ),
    ],
)
async def test_standalone_constraints(migrated: DbHandle, sql: str, error: Violation) -> None:
    await _expect(migrated, error, lambda c: c.execute(sql))


async def test_profile_mobile_and_email_rules(migrated: DbHandle, world: World) -> None:
    async def add_profile(conn: asyncpg.Connection, mobile: str | None, email: str | None) -> None:
        user = uuid4()
        await conn.execute("INSERT INTO auth.users (id) VALUES ($1)", user)
        await conn.execute("INSERT INTO identity_anchor.auth_users (id) VALUES ($1)", user)
        await conn.execute(
            "INSERT INTO profiles (id, full_name, mobile, email) VALUES ($1, 'x', $2, $3)",
            user,
            mobile,
            email,
        )

    await _expect(
        migrated, asyncpg.CheckViolationError, lambda c: add_profile(c, "9876543210", None)
    )
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: add_profile(c, None, "PARENT_A@EXAMPLE.TEST"),
    )
    async with admin_tx(migrated) as conn:
        await add_profile(conn, "+919800000001", None)
        await add_profile(conn, None, None)  # both optional


async def test_user_roles_rules(migrated: DbHandle, world: World) -> None:
    insert = "INSERT INTO user_roles (user_id, role, organization_id) VALUES ($1, $2, $3)"
    await _expect(
        migrated,
        asyncpg.CheckViolationError,
        lambda c: c.execute(insert, world.stranger, "owner", world.platform_org),
    )
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: c.execute(insert, world.parent_a, "parent", world.platform_org),
    )


def _student_insert(world: World, username: str, **overrides: object) -> tuple[str, list[object]]:
    values: dict[str, object] = {
        "organization_id": world.platform_org,
        "username": username,
        "display_name": "Kid",
        "grade_id": world.grade_8,
        "board_id": world.board_cbse,
        "language_id": world.language_en,
        **overrides,
    }
    columns = ", ".join(values)
    placeholders = ", ".join(f"${i}" for i in range(1, len(values) + 1))
    return f"INSERT INTO students ({columns}) VALUES ({placeholders})", list(values.values())


@pytest.mark.parametrize(
    ("username", "overrides", "error"),
    [
        ("ab", {}, asyncpg.CheckViolationError),
        ("Has_Upper", {}, asyncpg.CheckViolationError),
        ("with space", {}, asyncpg.CheckViolationError),
        ("SYN_CHILD_A".lower(), {}, asyncpg.UniqueViolationError),
        ("syn_ok_1", {"display_name": ""}, asyncpg.CheckViolationError),
        ("syn_ok_2", {"xp_total": -1}, asyncpg.CheckViolationError),
        ("syn_ok_3", {"level": 0}, asyncpg.CheckViolationError),
        ("syn_ok_4", {"status": "unknown"}, asyncpg.CheckViolationError),
        ("syn_ok_5", {"avatar_config": "[]"}, asyncpg.CheckViolationError),
        (
            "syn_ok_6",
            # Hex is incompressible enough that the 2 KiB limit is really exceeded.
            {"avatar_config": '{"x": "' + secrets.token_hex(2000) + '"}'},
            asyncpg.CheckViolationError,
        ),
        ("syn_ok_7", {"grade_id": uuid4()}, asyncpg.ForeignKeyViolationError),
    ],
)
async def test_student_constraints(
    migrated: DbHandle,
    world: World,
    username: str,
    overrides: dict[str, object],
    error: Violation,
) -> None:
    # asyncpg sends jsonb parameters as text, so avatar_config is given as a JSON string.
    sql, args = _student_insert(world, username, **overrides)
    await _expect(migrated, error, lambda c: c.execute(sql, *args))


async def test_student_defaults(migrated: DbHandle, world: World) -> None:
    sql, args = _student_insert(world, "syn_defaults")
    async with admin_tx(migrated) as conn:
        await conn.execute(sql, *args)
        row = await conn.fetchrow(
            "SELECT status, xp_total, level, avatar_config::text AS avatar, user_id "
            "FROM students WHERE username = 'syn_defaults'"
        )
    assert row["status"] == "pending_consent"
    assert row["xp_total"] == 0 and row["level"] == 1
    assert row["avatar"] == "{}" and row["user_id"] is None


async def test_deleted_username_can_be_reused(migrated: DbHandle, world: World) -> None:
    async with admin_tx(migrated) as conn:
        sql, args = _student_insert(world, "syn_reuse")
        await conn.execute(sql, *args)
        await conn.execute("UPDATE students SET deleted_at = now() WHERE username = 'syn_reuse'")
        await conn.execute(sql, *args)


async def test_one_login_maps_to_one_student(migrated: DbHandle, world: World) -> None:
    sql, args = _student_insert(world, "syn_second", user_id=world.child_a_user)
    await _expect(migrated, asyncpg.UniqueViolationError, lambda c: c.execute(sql, *args))


async def test_guardian_link_rules(migrated: DbHandle, world: World) -> None:
    insert = (
        "INSERT INTO parent_student_links (parent_user_id, student_id, relation, is_primary, "
        "status) VALUES ($1, $2, $3, $4, $5)"
    )
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: c.execute(insert, world.parent_a, world.student_a, "mother", False, "pending"),
    )
    # Exactly one active primary guardian per child.
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: c.execute(insert, world.stranger, world.student_a, "father", True, "active"),
    )
    await _expect(
        migrated,
        asyncpg.CheckViolationError,
        lambda c: c.execute(insert, world.stranger, world.student_a, "uncle", False, "pending"),
    )
    async with admin_tx(migrated) as conn:
        await conn.execute(insert, world.stranger, world.student_a, "father", False, "active")


async def test_invitation_attempts_cannot_exceed_maximum(migrated: DbHandle, world: World) -> None:
    await _expect(
        migrated,
        asyncpg.CheckViolationError,
        lambda c: c.execute(
            "INSERT INTO invitations (type, student_id, inviter_id, code_hash, expires_at, "
            "attempts, max_attempts) VALUES ('student_claim', $1, $2, '\\x01', now(), 6, 5)",
            world.student_a,
            world.parent_a,
        ),
    )


async def test_consent_rules(migrated: DbHandle, world: World) -> None:
    insert = (
        "INSERT INTO consents (student_id, consent_document_id, given_by, verification_method) "
        "VALUES ($1, $2, $3, $4)"
    )
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: c.execute(
            insert, world.student_a, world.terms_v1, world.parent_a, "staff_verified"
        ),
    )
    await _expect(
        migrated,
        asyncpg.CheckViolationError,
        lambda c: c.execute(insert, world.student_a, world.privacy_v1, world.parent_a, "email"),
    )
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: c.execute(
            "INSERT INTO consent_documents (kind, version, language, body_ref, effective_from) "
            "VALUES ('terms', 1, 'en', 'x', now())"
        ),
    )


async def test_config_version_rules(migrated: DbHandle, world: World) -> None:
    item_sql = "SELECT id FROM config_items WHERE key = 'consent.approved_methods'"
    insert = (
        "INSERT INTO config_versions (config_item_id, version_no, value, status, change_reason, "
        "is_emergency, created_by, approved_by) VALUES ($1, $2, '[]', $3, 'a reason', $4, $5, $6)"
    )

    async def second_active(conn: asyncpg.Connection) -> None:
        item = await conn.fetchval(item_sql)
        await conn.execute(insert, item, 3, "active", False, world.publisher, None)

    async def self_approval(conn: asyncpg.Connection) -> None:
        item = await conn.fetchval(item_sql)
        await conn.execute(insert, item, 3, "approved", False, world.editor, world.editor)

    async def duplicate_version(conn: asyncpg.Connection) -> None:
        item = await conn.fetchval(item_sql)
        await conn.execute(insert, item, 1, "draft", False, world.editor, None)

    await _expect(migrated, asyncpg.UniqueViolationError, second_active)
    await _expect(migrated, asyncpg.CheckViolationError, self_approval)
    await _expect(migrated, asyncpg.UniqueViolationError, duplicate_version)
    async with admin_tx(migrated) as conn:  # emergency self-approval is allowed and flagged
        item = await conn.fetchval(item_sql)
        await conn.execute(insert, item, 3, "approved", True, world.editor, world.editor)


async def test_curriculum_link_rules(migrated: DbHandle, world: World) -> None:
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: c.execute(
            "INSERT INTO chapter_concepts (chapter_id, concept_id, order_no) VALUES ($1, $2, 1)",
            world.ch_pub,
            world.k_orgb,
        ),
    )
    await _expect(
        migrated,
        asyncpg.CheckViolationError,
        lambda c: c.execute(
            "INSERT INTO concept_prerequisites (concept_id, requires_concept_id) VALUES ($1, $1)",
            world.k_pub,
        ),
    )
    await _expect(
        migrated,
        asyncpg.UniqueViolationError,
        lambda c: c.execute(
            "INSERT INTO chapters (board_id, grade_id, subject_id, order_no) "
            "VALUES ($1, $2, $3, 1)",
            world.board_cbse,
            world.grade_8,
            world.subject_english,
        ),
    )


async def test_activity_log_partition_routing(migrated: DbHandle, world: World) -> None:
    async with admin_tx(migrated) as conn:
        partition = await conn.fetchval(
            "INSERT INTO activity_log (student_id, event_type, occurred_at) "
            "VALUES ($1, 'x', TIMESTAMPTZ '2027-03-31 23:59:59+00') RETURNING tableoid::regclass",
            world.student_a,
        )
        assert str(partition) == "activity_log_2027_03"
    # No partition for 2028 yet: fails loudly (the partition job is a January task).
    await _expect(
        migrated,
        asyncpg.CheckViolationError,
        lambda c: c.execute(
            "INSERT INTO activity_log (student_id, event_type, occurred_at) "
            "VALUES ($1, 'x', TIMESTAMPTZ '2028-01-01 00:00:00+00')",
            world.student_a,
        ),
    )
    await _expect(
        migrated,
        asyncpg.CheckViolationError,
        lambda c: c.execute(
            "INSERT INTO activity_log (student_id, event_type, occurred_at, payload) "
            "VALUES ($1, 'x', '2026-12-20', jsonb_build_object('x', "
            "(SELECT string_agg(md5(i::text), '') "
            "FROM generate_series(1, 200) i)))",
            world.student_a,
        ),
    )


async def test_updated_at_trigger(migrated: DbHandle, world: World) -> None:
    async with admin_tx(migrated) as conn:
        before = await conn.fetchval(
            "SELECT updated_at FROM students WHERE id = $1", world.student_a
        )
        # now() is fixed per transaction; compare against the transaction start.
        await conn.execute("UPDATE students SET streak_days = 1 WHERE id = $1", world.student_a)
        after = await conn.fetchval(
            "SELECT updated_at FROM students WHERE id = $1", world.student_a
        )
        started = await conn.fetchval("SELECT now()")
    assert after == started
    assert after >= before


async def test_rollback_leaves_no_trace(migrated: DbHandle, world: World) -> None:
    sql, args = _student_insert(world, "syn_rollback")
    async with admin_tx(migrated) as conn:
        await conn.execute(sql, *args)
        assert await conn.fetchval("SELECT count(*) FROM students WHERE username = 'syn_rollback'")
    async with connect(migrated.admin_url) as conn:
        assert (
            await conn.fetchval("SELECT count(*) FROM students WHERE username = 'syn_rollback'")
            == 0
        )
