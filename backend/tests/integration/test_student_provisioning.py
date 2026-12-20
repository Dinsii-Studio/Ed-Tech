"""Restricted synthetic binding through the real API connection and invoker trigger."""

import asyncio
from uuid import uuid4

import asyncpg
import pytest
from alembic import command

from app.domain.identity import staff_provisioning, student_provisioning
from app.domain.identity.staff_provisioning import ProvisionRefusedError, provision_staff
from app.domain.identity.student_provisioning import bind_demo_student
from tests.integration.conftest import connect
from tests.integration.test_demo_login import pending_demo as pending_demo
from tests.integration.test_learner_reads import (
    DATA,
    ERRORS,
    _client,
    chapter,
    check,
    lesson,
    seed_content,
)
from tests.integration.test_people_admin import _new_auth_user, _with_database

pytestmark = pytest.mark.integration


async def binding(db, actor, number=1):
    async with connect(db.admin_url) as c:
        row = await c.fetchrow(
            "SELECT id, organization_id FROM students WHERE username=$1",
            f"demo_student_{number:02d}",
        )
    return dict(
        actor_id=actor,
        student_id=row["id"],
        organization_id=row["organization_id"],
        approved_auth_id=await _new_auth_user(db),
    )


async def run(db, params):
    return await _with_database(db, lambda database: bind_demo_student(database, **params))


async def test_binding_concurrent_retries_and_audit(pending_demo):
    db, admin = pending_demo
    args = await binding(db, admin)
    assert sorted(await asyncio.gather(run(db, args), run(db, args))) == [False, True]
    assert not await run(db, args)
    user = args["approved_auth_id"]
    async with connect(db.admin_url) as c:
        assert (
            await c.fetchval(
                """SELECT count(*) FROM audit_log WHERE action='student.bind'
          AND actor_id=$1 AND actor_role='super_admin' AND entity_type='student'
          AND entity_id=$2 AND organization_id=$3 AND new_values->>'user_id'=$4
          AND request_id IS NOT NULL""",
                admin,
                str(args["student_id"]),
                args["organization_id"],
                str(user),
            )
            == 1
        )
        assert (
            await c.fetchval(
                """SELECT count(*) FROM students s
           JOIN user_roles r ON r.user_id=s.user_id AND r.organization_id=s.organization_id
           WHERE s.id=$1 AND s.user_id=$2 AND s.status='pending_consent' AND r.role='student'""",
                args["student_id"],
                user,
            )
            == 1
        )
        assert not await c.fetchval("SELECT count(*) FROM consents")
    other = await binding(db, admin, 2)
    for conflict in [
        dict(args, approved_auth_id=other["approved_auth_id"]),
        dict(other, approved_auth_id=user),
    ]:
        with pytest.raises(ProvisionRefusedError):
            await run(db, conflict)


async def test_refuse_wrong_actor_tenant_and_identity(pending_demo):
    db, admin = pending_demo
    args = await binding(db, admin)
    staff = await _new_auth_user(db)
    await _with_database(
        db,
        lambda database: provision_staff(
            database,
            user_id=staff,
            actor_id=admin,
            full_name="Synthetic Editor",
            role="content_editor",
            dry_run=False,
        ),
    )
    for override in [
        dict(actor_id=staff),
        dict(actor_id=uuid4()),
        dict(approved_auth_id=admin),
        dict(approved_auth_id=staff),
        dict(approved_auth_id=uuid4()),
        dict(organization_id=uuid4()),
    ]:
        with pytest.raises(ProvisionRefusedError):
            await run(db, args | override)
    async with connect(db.admin_url) as c:
        assert not await c.fetchval("SELECT count(*) FROM students WHERE user_id IS NOT NULL")
        assert not await c.fetchval("SELECT count(*) FROM audit_log WHERE action='student.bind'")
        await c.execute("UPDATE students SET referral_source=NULL WHERE id=$1", args["student_id"])
    with pytest.raises(ProvisionRefusedError):
        await run(db, args)


async def test_runtime_guard_and_no_rebinding(pending_demo):
    db, admin = pending_demo
    args = await binding(db, admin)
    student = args["student_id"]
    user = args["approved_auth_id"]
    sql = "UPDATE students SET user_id=$1 WHERE id=$2"
    async with connect(db.api_url) as c:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            await c.execute(sql, user, student)
        await c.execute("SET ROLE dinsii_system")
        assert not await c.fetchval("SELECT has_table_privilege('students','UPDATE')")
        with pytest.raises(asyncpg.CheckViolationError):
            await c.execute(sql, user, student)
        await c.execute("SELECT set_config('app.user_id',$1,false)", str(admin))
        with pytest.raises(asyncpg.CheckViolationError):
            await c.execute(
                "UPDATE students SET user_id=$1,status='active' WHERE id=$2", user, student
            )
        assert await run(db, args)
        for replacement in (None, uuid4()):
            with pytest.raises(asyncpg.CheckViolationError):
                await c.execute(sql, replacement, student)
        assert await c.fetchval("SELECT user_id FROM students WHERE id=$1", student) == user


async def test_audit_failure_rolls_back_then_retry(pending_demo):
    db, admin = pending_demo
    args = await binding(db, admin)
    user = args["approved_auth_id"]
    async with connect(db.admin_url) as c:
        await c.execute("""ALTER TABLE audit_log ADD CONSTRAINT simulated_failure
            CHECK(action <> 'student.bind')""")
        with pytest.raises(ProvisionRefusedError):
            await run(db, args)
        assert await c.fetchval("SELECT count(*) FROM auth.users WHERE id=$1", user) == 1
        for table in ("identity_anchor.auth_users", "profiles"):
            assert not await c.fetchval(f"SELECT count(*) FROM {table} WHERE id=$1", user)
        for table in ("students", "user_roles"):
            assert not await c.fetchval(f"SELECT count(*) FROM {table} WHERE user_id=$1", user)
        await c.execute("ALTER TABLE audit_log DROP CONSTRAINT simulated_failure")
    assert await run(db, args)


def test_009_downgrade_keeps_binding(pending_demo):
    db, admin = pending_demo
    cfg = db.alembic_config()
    args = asyncio.run(binding(db, admin))
    assert asyncio.run(run(db, args))

    async def verify(enabled):
        async with connect(db.admin_url) as c:
            assert (
                await c.fetchval(
                    "SELECT has_column_privilege('dinsii_system','students','user_id','UPDATE')"
                )
                == enabled
            )
            assert (
                await c.fetchval("SELECT user_id FROM students WHERE id=$1", args["student_id"])
                == args["approved_auth_id"]
            )
            assert (
                await c.fetchval("SELECT count(*) FROM audit_log WHERE action='student.bind'") == 1
            )

    command.downgrade(cfg, "008_consent_revocation")
    asyncio.run(verify(False))
    command.upgrade(cfg, "head")
    asyncio.run(verify(True))
    assert not asyncio.run(run(db, args))


def test_pending_then_separately_activated_reads(pending_demo):
    db, admin = pending_demo
    args = asyncio.run(binding(db, admin))
    assert asyncio.run(run(db, args))
    user = args["approved_auth_id"]
    asyncio.run(seed_content(db, user))

    async def consent(activate=False):
        async with connect(db.admin_url) as c:
            if activate:
                await c.execute("UPDATE students SET status='active' WHERE user_id=$1", user)
                return
            await c.execute(
                """WITH doc AS (INSERT INTO consent_documents
               (kind,version,language,body_ref,effective_from,status)
               VALUES ('synthetic-test',1,'en','fixture-only',now(),'published') RETURNING id)
               INSERT INTO consents(student_id,consent_document_id,given_by,verification_method)
               SELECT $1,id,$2,'staff_verified' FROM doc""",
                args["student_id"],
                admin,
            )

    client, tokens = _client(db.api_url)
    with client:
        headers = tokens.headers(user)
        routes = [
            (chapter(DATA["chapter"]["chapter"]["id"]), "chapter"),
            (lesson(DATA["lesson"]["id"]), "lesson"),
        ]
        for stage in ("bound", "consented", "activated"):
            if stage != "bound":
                asyncio.run(consent(stage == "activated"))
            assert not asyncio.run(run(db, args))
            for path, key in routes:
                response = client.get(path, headers=headers)
                if stage == "activated":
                    check(response, 200, DATA[key])
                else:
                    check(response, 403, ERRORS["403"])


async def test_only_platform_authority_and_seed_tenant(pending_demo):
    db, admin = pending_demo
    args = await binding(db, admin)
    async with connect(db.admin_url) as c:
        other = await c.fetchval("""INSERT INTO organizations(name,slug,type)
                    VALUES ('Synthetic Other','synthetic-other','institute') RETURNING id""")
        await c.execute(
            "UPDATE students SET organization_id=$1 WHERE id=$2", other, args["student_id"]
        )
        with pytest.raises(ProvisionRefusedError):
            await run(db, dict(args, organization_id=other))
        await c.execute(
            "UPDATE students SET organization_id=$1 WHERE id=$2",
            args["organization_id"],
            args["student_id"],
        )
        await c.execute("UPDATE user_roles SET organization_id=$1 WHERE user_id=$2", other, admin)
        with pytest.raises(ProvisionRefusedError):
            await staff(db, args)
        with pytest.raises(ProvisionRefusedError):
            await run(db, args)
    async with connect(db.api_url) as c:
        await c.execute("SELECT set_config('app.user_id',$1,false)", str(admin))
        await c.execute("SET ROLE dinsii_system")
        with pytest.raises(asyncpg.CheckViolationError, match="administrator required"):
            await c.execute(
                "UPDATE students SET user_id=$1 WHERE id=$2",
                args["approved_auth_id"],
                args["student_id"],
            )


async def test_one_identity_competing_students(pending_demo):
    db, admin = pending_demo
    first = await binding(db, admin)
    second = dict(await binding(db, admin, 2), approved_auth_id=first["approved_auth_id"])
    outcomes = await asyncio.gather(run(db, first), run(db, second), return_exceptions=True)
    assert outcomes.count(True) == 1
    assert sum(isinstance(v, ProvisionRefusedError) for v in outcomes) == 1
    async with connect(db.admin_url) as c:
        assert await c.fetchval("SELECT count(*) FROM students WHERE user_id IS NOT NULL") == 1
        assert await c.fetchval("SELECT count(*) FROM audit_log WHERE action='student.bind'") == 1


async def test_preexisting_anchor_and_withdrawal_preserved(pending_demo):
    db, admin = pending_demo
    args = await binding(db, admin)
    async with connect(db.admin_url) as c:
        await c.execute(
            "INSERT INTO identity_anchor.auth_users(id) VALUES ($1)", args["approved_auth_id"]
        )
        history = await c.fetchrow(
            """WITH doc AS (INSERT INTO consent_documents
             (kind,version,language,body_ref,effective_from,status)
             VALUES ('synthetic-test',1,'en','fixture-only',now(),'published') RETURNING id)
             INSERT INTO consents(student_id,consent_document_id,given_by,
             verification_method,withdrawn_at)
             SELECT $1,id,$2,'staff_verified',now() FROM doc RETURNING *""",
            args["student_id"],
            admin,
        )
        assert await run(db, args)
        assert await c.fetchrow("SELECT * FROM consents WHERE id=$1", history["id"]) == history
        assert (
            await c.fetchval("SELECT status FROM students WHERE id=$1", args["student_id"])
            == "pending_consent"
        )
        with pytest.raises(asyncpg.CheckViolationError):
            await c.execute("UPDATE students SET status='active' WHERE id=$1", args["student_id"])


async def staff(db, args):
    return await _with_database(
        db,
        lambda database: provision_staff(
            database,
            user_id=args["approved_auth_id"],
            actor_id=args["actor_id"],
            full_name="Synthetic Staff",
            role="content_editor",
            dry_run=False,
        ),
    )


@pytest.mark.parametrize("student_first", [True, False])
async def test_concurrent_staff_and_student_are_exclusive(pending_demo, monkeypatch, student_first):
    """Pause only scheduling. Both service transactions execute their real SQL."""
    db, admin = pending_demo
    args = await binding(db, admin)
    user = args["approved_auth_id"]
    paused = staff_provisioning if student_first else student_provisioning
    winner, loser = (run, staff) if student_first else (staff, run)
    original = paused._anchor
    ready, release = asyncio.Event(), asyncio.Event()

    async def barrier(*a, **kwargs):
        ready.set()
        await release.wait()
        await original(*a, **kwargs)

    monkeypatch.setattr(paused, "_anchor", barrier)
    async with asyncio.timeout(12):
        task = asyncio.create_task(loser(db, args))
        try:
            await ready.wait()
            assert await winner(db, args)
        finally:
            release.set()
        with pytest.raises(ProvisionRefusedError):
            await task
    with pytest.raises(ProvisionRefusedError):
        await loser(db, args)
    async with connect(db.admin_url) as c:
        roles = await c.fetch("SELECT role,organization_id FROM user_roles WHERE user_id=$1", user)
        assert len(roles) == 1
        assert roles[0]["role"] == ("student" if student_first else "content_editor")
        assert (roles[0]["organization_id"] == args["organization_id"]) == student_first
        row = await c.fetchrow(
            "SELECT user_id,status,display_name FROM students WHERE id=$1", args["student_id"]
        )
        assert row["user_id"] == (user if student_first else None)
        assert row["status"] == "pending_consent"
        assert await c.fetchval("SELECT full_name FROM profiles WHERE id=$1", user) == (
            row["display_name"] if student_first else "Synthetic Staff"
        )
        actions = await c.fetch(
            """SELECT action FROM audit_log WHERE actor_id=$1 AND
           ((action='staff.provision' AND entity_id=$2) OR
            (action='student.bind' AND entity_id=$3))""",
            admin,
            str(user),
            str(args["student_id"]),
        )
        assert [a["action"] for a in actions] == [
            ("student.bind" if student_first else "staff.provision")
        ]
        assert not await c.fetchval("SELECT count(*) FROM consents")


async def test_staff_refuses_link_even_if_student_role_missing(pending_demo):
    db, admin = pending_demo
    args = await binding(db, admin)
    assert await run(db, args)
    user = args["approved_auth_id"]
    async with connect(db.admin_url) as c:
        await c.execute("DELETE FROM user_roles WHERE user_id=$1", user)
        with pytest.raises(ProvisionRefusedError):
            await staff(db, args)
        assert not await c.fetchval("SELECT count(*) FROM user_roles WHERE user_id=$1", user)
        assert not await c.fetchval(
            """SELECT count(*) FROM audit_log
            WHERE action='staff.provision' AND entity_id=$1""",
            str(user),
        )
