"""Exercise only the restricted application writes against disposable PostgreSQL."""

import asyncio
from uuid import uuid4

import pytest

from app.domain.consent import synthetic as demo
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
from tests.integration.test_people_admin import _with_database
from tests.integration.test_student_provisioning import binding, run

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def approve_demo(pending_demo, monkeypatch):
    db, _ = pending_demo

    async def tenant():
        async with connect(db.admin_url) as c:
            return await c.fetchval("SELECT id FROM organizations WHERE slug='demo-school'")

    monkeypatch.setenv("DINSII_ENVIRONMENT", "test")
    monkeypatch.setenv("DINSII_DATABASE_URL_API", db.api_url)
    monkeypatch.setenv("DINSII_SYNTHETIC_DEMO_ORG_ID", str(asyncio.run(tenant())))


def test_explicit_lifecycle_same_session(pending_demo):
    db, admin = pending_demo
    args = asyncio.run(binding(db, admin))
    user = args.pop("approved_auth_id")
    assert asyncio.run(run(db, dict(args, approved_auth_id=user)))
    asyncio.run(seed_content(db, user))

    def call(operation, **kwargs):
        return asyncio.run(_with_database(db, lambda database: operation(database, **kwargs)))

    doc = call(demo.publish_demo_document, actor_id=admin)
    args["document_id"] = doc
    client, tokens = _client(db.api_url)
    with client:
        headers = tokens.headers(user)

        def reads(active):
            for path, key in [
                (chapter(DATA["chapter"]["chapter"]["id"]), "chapter"),
                (lesson(DATA["lesson"]["id"]), "lesson"),
            ]:
                check(
                    client.get(path, headers=headers),
                    200 if active else 403,
                    DATA[key] if active else ERRORS["403"],
                )

        docs = client.get("/api/v1/consent-documents/current", headers=headers).json()["documents"]
        assert [(d["kind"], d["version"], d["body_ref"]) for d in docs] == [
            (demo.KIND, 1, demo.BODY)
        ]
        reads(False)
        with pytest.raises(demo.SyntheticConsentRefused):
            call(demo.activate_demo_student, **args, consent_id=uuid4())
        grant = call(demo.record_simulated_consent, **args, evidence=demo.SIMULATION)
        reads(False)
        args["consent_id"] = grant
        with pytest.raises(demo.SyntheticConsentRefused):
            call(demo.activate_demo_student, **(args | dict(actor_id=user)))
        call(demo.activate_demo_student, **args)
        reads(True)

        async def retire_document():
            async with connect(db.admin_url) as c:
                await c.execute(
                    """UPDATE consent_documents SET status='draft',
                    body_ref='retired', kind='retired',version=2,
                    effective_from=now()+interval '1 day' WHERE id=$1""",
                    doc,
                )

        asyncio.run(retire_document())
        reads(True)
        call(demo.withdraw_simulated_consent, **args)
        reads(False)
        for op in (demo.activate_demo_student, demo.withdraw_simulated_consent):
            with pytest.raises(demo.SyntheticConsentRefused):
                call(op, **args)
        with pytest.raises(demo.SyntheticConsentRefused):
            call(
                demo.record_simulated_consent,
                **{k: v for k, v in args.items() if k != "consent_id"},
                evidence=demo.SIMULATION,
            )

    async def history():
        async with connect(db.admin_url) as c:
            r = await c.fetchrow("SELECT * FROM consents WHERE id=$1", grant)
            assert r["given_by"] == admin and r["evidence_ref"] == demo.SIMULATION
            assert r["withdrawn_at"] and r["event_no"] > r["grant_event_no"]
            assert await c.fetchval("SELECT count(*) FROM consents") == 1
            rows = await c.fetch("""SELECT action,actor_id,organization_id,request_id
                FROM audit_log WHERE action LIKE 'synthetic.%' ORDER BY occurred_at""")
            assert {r["action"] for r in rows} == {
                "synthetic.document.publish",
                "synthetic.consent.record",
                "synthetic.student.activate",
                "synthetic.consent.withdraw",
            }
            assert len(rows) == len({r["request_id"] for r in rows}) == 4
            assert all(r["actor_id"] == admin and r["request_id"] for r in rows)
            assert all(
                r["organization_id"] == args["organization_id"]
                for r in rows
                if r["action"] != "synthetic.document.publish"
            )

    asyncio.run(history())


async def test_scope_and_atomicity(pending_demo, monkeypatch):
    db, admin = pending_demo
    args = await binding(db, admin)
    assert await run(db, args)
    user = args.pop("approved_auth_id")
    other = await binding(db, admin, 2)

    async def exercise(database):
        with pytest.raises(demo.SyntheticConsentRefused):
            await demo.publish_demo_document(database, actor_id=user)
        doc = await demo.publish_demo_document(database, actor_id=admin)
        with pytest.raises(demo.SyntheticConsentRefused):
            await demo.publish_demo_document(database, actor_id=admin)
        params = dict(args, document_id=doc, evidence=demo.SIMULATION)
        for change in [
            dict(actor_id=user),
            dict(organization_id=uuid4()),
            dict(student_id=other["student_id"]),
            dict(document_id=uuid4()),
            dict(evidence="unapproved"),
        ]:
            with pytest.raises(demo.SyntheticConsentRefused):
                await demo.record_simulated_consent(database, **(params | change))

        async def fail(*a, **kw):
            raise RuntimeError("audit failure")

        with monkeypatch.context() as m:
            m.setattr(demo, "_audit", fail)
            with pytest.raises(RuntimeError, match="audit failure"):
                await demo.record_simulated_consent(database, **params)
        consent = await demo.record_simulated_consent(database, **params)
        grant = dict(args, document_id=doc, consent_id=consent)
        with monkeypatch.context() as m:
            m.setattr(demo, "_audit", fail)
            with pytest.raises(RuntimeError, match="audit failure"):
                await demo.activate_demo_student(database, **grant)
        await demo.activate_demo_student(database, **grant)
        with monkeypatch.context() as m:
            m.setattr(demo, "_audit", fail)
            with pytest.raises(RuntimeError, match="audit failure"):
                await demo.withdraw_simulated_consent(database, **grant)
        await demo.withdraw_simulated_consent(database, **grant)

    await _with_database(db, exercise)


async def test_serialized_activation_withdrawal_and_pinned_document(pending_demo, monkeypatch):
    db, admin = pending_demo
    args = await binding(db, admin)
    assert await run(db, args)
    args.pop("approved_auth_id")

    async def exercise(database):
        with monkeypatch.context() as m:
            m.setattr(demo, "BODY_SHA256", "0" * 64)
            with pytest.raises(demo.SyntheticConsentRefused):
                await demo.publish_demo_document(database, actor_id=admin)
        doc = await demo.publish_demo_document(database, actor_id=admin)
        params = dict(args, document_id=doc)
        consent = await demo.record_simulated_consent(database, **params, evidence=demo.SIMULATION)
        grant = dict(params, consent_id=consent)
        with pytest.raises(demo.SyntheticConsentRefused):
            await demo.activate_demo_student(database, **(grant | dict(consent_id=uuid4())))
        with monkeypatch.context() as m:
            m.setattr(demo, "BODY_SHA256", "0" * 64)
            with pytest.raises(demo.SyntheticConsentRefused):
                await demo.activate_demo_student(database, **grant)
        activated, withdrawn = await asyncio.gather(
            demo.activate_demo_student(database, **grant),
            demo.withdraw_simulated_consent(database, **grant),
            return_exceptions=True,
        )
        assert activated is None or isinstance(activated, demo.SyntheticConsentRefused)
        assert withdrawn is None

    await _with_database(db, exercise)
    async with connect(db.admin_url) as c:
        assert (
            await c.fetchval("SELECT status FROM students WHERE id=$1", args["student_id"])
            == "pending_consent"
        )
        assert await c.fetchval("SELECT count(*) FROM consents WHERE withdrawn_at IS NOT NULL") == 1


async def test_all_operations_require_pinned_environment(pending_demo, monkeypatch):
    db, admin = pending_demo
    args = await binding(db, admin)
    assert await run(db, args)
    user = args.pop("approved_auth_id")

    async def exercise(database):
        for name, value in [
            ("DINSII_ENVIRONMENT", None),
            ("DINSII_ENVIRONMENT", "production"),
            ("DINSII_ENVIRONMENT", "staging"),
            ("DINSII_ENVIRONMENT", "development"),
            ("DINSII_DATABASE_URL_API", None),
            ("DINSII_DATABASE_URL_API", db.api_url + "/other"),
            ("DINSII_SYNTHETIC_DEMO_ORG_ID", None),
            ("DINSII_SYNTHETIC_DEMO_ORG_ID", "bad"),
            ("DINSII_SYNTHETIC_DEMO_ORG_ID", str(uuid4())),
            ("DINSII_SUPABASE_URL", "http://127.0.0.1:58321"),
        ]:
            with monkeypatch.context() as m:
                if value is None:
                    m.delenv(name)
                else:
                    m.setenv(name, value)
                with pytest.raises(demo.SyntheticConsentRefused):
                    await demo.publish_demo_document(database, actor_id=admin)
        doc = await demo.publish_demo_document(database, actor_id=admin)
        params = dict(args, document_id=doc, evidence=demo.SIMULATION)
        with monkeypatch.context() as m:
            m.delenv("DINSII_SYNTHETIC_DEMO_ORG_ID")
            with pytest.raises(demo.SyntheticConsentRefused):
                await demo.record_simulated_consent(database, **params)
        consent = await demo.record_simulated_consent(database, **params)
        grant = dict(args, document_id=doc, consent_id=consent)
        with monkeypatch.context() as m:
            m.setenv("DINSII_ENVIRONMENT", "production")
            for op in [demo.activate_demo_student, demo.withdraw_simulated_consent]:
                with pytest.raises(demo.SyntheticConsentRefused):
                    await op(database, **grant)
        for change in [
            dict(actor_id=user),
            dict(organization_id=uuid4()),
            dict(student_id=uuid4()),
            dict(document_id=uuid4()),
            dict(consent_id=uuid4()),
        ]:
            with pytest.raises(demo.SyntheticConsentRefused):
                await demo.withdraw_simulated_consent(database, **(grant | change))
        await demo.activate_demo_student(database, **grant)
        await demo.withdraw_simulated_consent(database, **grant)

    await _with_database(db, exercise)


@pytest.mark.parametrize("state", ["suspended", "deleted", "role_removed", "profile_suspended"])
async def test_withdraw_after_eligibility_change(pending_demo, state):
    db, admin = pending_demo
    args = await binding(db, admin)
    assert await run(db, args)
    user = args.pop("approved_auth_id")

    async def exercise(database):
        doc = await demo.publish_demo_document(database, actor_id=admin)
        params = dict(args, document_id=doc)
        grant = await demo.record_simulated_consent(database, **params, evidence=demo.SIMULATION)
        args2 = dict(params, consent_id=grant)
        await demo.activate_demo_student(database, **args2)
        async with connect(db.admin_url) as c:
            if state == "role_removed":
                await c.execute("DELETE FROM user_roles WHERE user_id=$1", user)
            elif state == "profile_suspended":
                await c.execute("UPDATE profiles SET status='suspended' WHERE id=$1", user)
            else:
                await c.execute(
                    """UPDATE students SET status=$1,
                    deleted_at=CASE WHEN $1='deleted' THEN now() END WHERE user_id=$2""",
                    state,
                    user,
                )
        await demo.withdraw_simulated_consent(database, **args2)
        with pytest.raises(demo.SyntheticConsentRefused):
            await demo.activate_demo_student(database, **args2)
        async with connect(db.admin_url) as c:
            expected = state if state in ("suspended", "deleted") else "pending_consent"
            assert (
                await c.fetchval("SELECT status FROM students WHERE user_id=$1", user) == expected
            )
            assert await c.fetchval("SELECT withdrawn_at FROM consents WHERE id=$1", grant)

    await _with_database(db, exercise)


async def test_development_target_configuration_without_connecting(pending_demo, monkeypatch):
    from sqlalchemy.engine import make_url

    db, _ = pending_demo
    url = make_url(db.api_url).set(port=58322, database="postgres")
    monkeypatch.setenv("DINSII_DATABASE_URL_API", url.render_as_string(hide_password=False))
    monkeypatch.setenv("DINSII_ENVIRONMENT", "development")
    monkeypatch.setenv("DINSII_SUPABASE_URL", "http://127.0.0.1:58321")
    # Construct a lazy engine only. No requests to the persistent stack.
    database = demo.Database.from_settings(demo.Settings(_env_file=None))
    try:
        assert demo._approved_tenant(database)
        for name, value in [
            ("DINSII_SUPABASE_URL", "http://127.0.0.1:58320"),
            ("DINSII_SUPABASE_JWT_ISSUER", "http://127.0.0.1:58320/auth/v1"),
            ("DINSII_SUPABASE_JWKS_URL", "http://127.0.0.1:58320/auth/v1/.well-known/jwks.json"),
        ]:
            with monkeypatch.context() as m:
                m.setenv(name, value)
                with pytest.raises(demo.SyntheticConsentRefused):
                    demo._approved_tenant(database)
    finally:
        await database.dispose()
