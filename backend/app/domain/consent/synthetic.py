"""Internal synthetic MVP only. Trusted local callers authenticate actor_id first."""

import json
import os
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from hashlib import sha256
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.db.roles import system_role
from app.db.session import Database
from app.domain.platform.demo_seed import DEMO_ORG_SLUG, REASON

KIND = "synthetic-demo-guardian"
BODY = "docs/db/synthetic-demonstration-consent-v1.md"
BODY_SHA256 = "7e6b91eb5b6cae7c07bc2b107546928eb478be9f7eec8b4fa701de54ba555ae2"
SIMULATION = "simulated-guardian-authorization-v1"


class SyntheticConsentRefused(Exception):
    """No eligible operator, document, learner or transition."""


def _verify_document() -> None:
    # Normalize checkout line endings. Editing this artifact requires a new version.
    body = (Path(__file__).resolve().parents[3] / BODY).read_text(encoding="utf-8")
    if sha256(body.encode()).hexdigest() != BODY_SHA256:
        raise SyntheticConsentRefused


def _approved_tenant(database: Database) -> UUID:
    """Process-only opt-in. Never infer approval from defaults or from the target."""
    env = os.environ.get("DINSII_ENVIRONMENT")
    if env not in ("development", "test") or not os.environ.get("DINSII_DATABASE_URL_API"):
        raise SyntheticConsentRefused
    try:
        tenant = UUID(os.environ["DINSII_SYNTHETIC_DEMO_ORG_ID"])
        settings = Settings(_env_file=None)
        url = settings.api_database_target().url
    except (KeyError, ValueError):
        raise SyntheticConsentRefused from None
    if (
        settings.environment != env
        or url != database.engine.url
        or url.host != "127.0.0.1"
        or url.query
        or not url.port
    ):
        raise SyntheticConsentRefused
    if env == "test":
        if not re.fullmatch(r"dinsii_test_[0-9a-f]{12}", url.database or "") or any(
            (settings.supabase_url, settings.supabase_jwt_issuer, settings.supabase_jwks_url)
        ):
            raise SyntheticConsentRefused
    else:
        local = "http://127.0.0.1:58321"
        if (
            url.port != 58322
            or url.database != "postgres"
            or settings.supabase_url != local
            or settings.resolved_jwt_issuer != local + "/auth/v1"
            or settings.resolved_jwks_url != local + "/auth/v1/.well-known/jwks.json"
        ):
            raise SyntheticConsentRefused
    return tenant


@asynccontextmanager
async def _operator(
    database: Database, actor_id: UUID, organization_id: UUID | None = None
) -> AsyncIterator[tuple[AsyncSession, UUID]]:
    tenant = _approved_tenant(database)
    if organization_id is not None and organization_id != tenant:
        raise SyntheticConsentRefused
    async with database.request(actor_id) as ctx:
        if not ctx.profile_exists or not ctx.has_role("super_admin"):
            raise SyntheticConsentRefused
        # Verify a previously approved, independently pinned seed on the live connection.
        seeded = await ctx.session.scalar(
            text("""
            SELECT EXISTS (SELECT FROM audit_log WHERE action='organization.create'
              AND entity_type='organization' AND entity_id=:tenant AND reason=:reason
              AND actor_role='super_admin' AND new_values->>'slug'=:slug
              AND new_values->>'type'='institute' AND new_values->>'synthetic'='true')
              AND current_database()=:dbname AND current_user='dinsii_api'
        """),
            dict(
                tenant=str(tenant),
                reason=REASON,
                slug=DEMO_ORG_SLUG,
                dbname=database.engine.url.database,
            ),
        )
        if not seeded:
            raise SyntheticConsentRefused
        yield ctx.session, tenant


async def _audit(
    session: AsyncSession,
    action: str,
    tenant: UUID,
    entity: UUID,
    document: UUID,
    consent: UUID | None = None,
) -> None:
    await session.execute(
        text("""
        INSERT INTO audit_log(actor_id,actor_role,organization_id,action,entity_type,
                              entity_id,new_values,reason,request_id)
        VALUES(app.current_user_id(),'super_admin',:org,:action,:kind,:entity,
               CAST(:details AS jsonb),'Synthetic demonstration only',:request)
    """),
        dict(
            org=tenant,
            action=action,
            kind="student" if consent else "consent_document",
            entity=str(entity),
            details=json.dumps(
                dict(
                    document=str(document),
                    version=1,
                    body_sha256=BODY_SHA256,
                    consent=str(consent) if consent else None,
                    synthetic=True,
                )
            ),
            request=f"synthetic-consent:{uuid4()}",
        ),
    )


_AUTHORITY = text("""
    SELECT o.id FROM organizations o JOIN user_roles r ON r.organization_id=o.id
    WHERE r.user_id=app.current_user_id() AND r.role='super_admin'
      AND o.type='platform' AND o.status='active'
""")


async def publish_demo_document(database: Database, *, actor_id: UUID) -> UUID:
    """Publish the fixed v1 artifact once. Never edit or replace a published version."""
    async with _operator(database, actor_id) as (session, tenant):
        platform = (await session.execute(_AUTHORITY)).scalar_one_or_none()
        if platform is None:
            raise SyntheticConsentRefused
        _verify_document()
        created = (
            await session.execute(
                text("""
            INSERT INTO consent_documents(kind,version,language,body_ref,effective_from,
                                          status,created_by,updated_by)
            VALUES(:kind,1,'en',:body,clock_timestamp(),'published',
                   app.current_user_id(),app.current_user_id())
            ON CONFLICT (kind,version,language) DO NOTHING RETURNING id
        """),
                dict(kind=KIND, body=BODY),
            )
        ).scalar_one_or_none()
        if created is None:
            raise SyntheticConsentRefused
        async with system_role(session):
            # A missing or inactive seed rolls the entire publication back.
            if not await session.scalar(
                text("""
                SELECT EXISTS (SELECT FROM organizations WHERE id=:tenant
                 AND slug=:slug AND type='institute' AND status='active')
            """),
                dict(tenant=tenant, slug=DEMO_ORG_SLUG),
            ):
                raise SyntheticConsentRefused
            await _audit(session, "synthetic.document.publish", platform, created, created)
        return UUID(str(created))


_STUDENT = text("""
    SELECT s.status, s.user_id, (o.status='active' AND s.deleted_at IS NULL
      AND p.status='active' AND (SELECT count(*)=1
        AND bool_and(r.role='student' AND r.organization_id=o.id)
        FROM user_roles r WHERE r.user_id=p.id)) AS eligible
    FROM students s JOIN organizations o ON o.id=s.organization_id
    JOIN profiles p ON p.id=s.user_id
    WHERE o.slug=:slug AND o.type='institute'
      AND o.id=:tenant AND s.id=:student AND s.referral_source='synthetic-demo'
      AND p.id<>app.current_user_id()
    FOR NO KEY UPDATE OF s
""")


@asynccontextmanager
async def _learner(
    database: Database,
    actor_id: UUID,
    organization_id: UUID,
    student_id: UUID,
    document_id: UUID,
    *,
    withdrawal: UUID | None = None,
) -> AsyncIterator[tuple[AsyncSession, str]]:
    async with _operator(database, actor_id, organization_id) as (session, _):
        # Audit SELECT belongs to the API role. Match the locked identity below.
        bound = await session.scalar(
            text("""
            SELECT new_values->>'user_id' FROM audit_log WHERE action='student.bind'
              AND entity_type='student' AND entity_id=:student AND organization_id=:tenant
              AND reason='synthetic-demo' AND actor_role='super_admin'
        """),
            dict(student=str(student_id), tenant=organization_id),
        )
        if withdrawal is None:
            doc = await session.scalar(
                text("""
                SELECT id FROM consent_documents WHERE id=:doc AND kind=:kind
                  AND version=1 AND language='en' AND body_ref=:body
                  AND status='published' AND effective_from<=clock_timestamp()
                FOR SHARE
            """),
                dict(doc=document_id, kind=KIND, body=BODY),
            )
            if doc is None:
                raise SyntheticConsentRefused
        else:
            # A historical grant remains revocable after retirement or suspension.
            recorded = await session.scalar(
                text("""
                SELECT EXISTS (SELECT FROM audit_log WHERE action='synthetic.consent.record'
                  AND entity_type='student' AND entity_id=:student AND organization_id=:tenant
                  AND actor_role='super_admin' AND new_values->>'document'=:doc
                  AND new_values->>'consent'=:consent AND new_values->>'synthetic'='true')
            """),
                dict(
                    student=str(student_id),
                    tenant=organization_id,
                    doc=str(document_id),
                    consent=str(withdrawal),
                ),
            )
            if not recorded:
                raise SyntheticConsentRefused
        async with system_role(session):
            if (await session.execute(_AUTHORITY)).scalar_one_or_none() is None:
                raise SyntheticConsentRefused
            row = (
                (
                    await session.execute(
                        _STUDENT,
                        dict(tenant=organization_id, student=student_id, slug=DEMO_ORG_SLUG),
                    )
                )
                .mappings()
                .one_or_none()
            )
            if row is None or str(row["user_id"]) != bound:
                raise SyntheticConsentRefused
            if withdrawal is None and not row["eligible"]:
                raise SyntheticConsentRefused
            yield session, row["status"]


async def record_simulated_consent(
    database: Database,
    *,
    actor_id: UUID,
    organization_id: UUID,
    student_id: UUID,
    document_id: UUID,
    evidence: str,
) -> UUID:
    """Operator attests to the fixed simulation. No guardian details or free text."""
    if evidence != SIMULATION:
        raise SyntheticConsentRefused
    async with _learner(database, actor_id, organization_id, student_id, document_id) as (
        session,
        status,
    ):
        _verify_document()
        if status != "pending_consent":
            raise SyntheticConsentRefused
        consent = (
            await session.execute(
                text("""
            INSERT INTO consents(student_id,consent_document_id,given_by,
                                 verification_method,evidence_ref)
            VALUES(:student,:doc,app.current_user_id(),'staff_verified',:evidence)
            ON CONFLICT(student_id,consent_document_id) DO NOTHING RETURNING id
        """),
                dict(student=student_id, doc=document_id, evidence=evidence),
            )
        ).scalar_one_or_none()
        if consent is None:
            raise SyntheticConsentRefused
        await _audit(
            session, "synthetic.consent.record", organization_id, student_id, document_id, consent
        )
        return UUID(str(consent))


async def activate_demo_student(
    database: Database,
    *,
    actor_id: UUID,
    organization_id: UUID,
    student_id: UUID,
    document_id: UUID,
    consent_id: UUID,
) -> None:
    async with _learner(database, actor_id, organization_id, student_id, document_id) as (
        session,
        status,
    ):
        _verify_document()
        if status != "pending_consent":
            raise SyntheticConsentRefused
        changed = (
            await session.execute(
                text("""
            UPDATE students s SET status='active'
            WHERE s.id=:student AND s.status='pending_consent'
              AND app.consent_eligible(s.id)
              AND EXISTS (SELECT FROM consents c WHERE c.student_id=s.id AND c.id=:consent
                AND c.consent_document_id=:doc AND c.withdrawn_at IS NULL
                AND c.verification_method='staff_verified' AND c.evidence_ref=:evidence)
            RETURNING s.id
        """),
                dict(student=student_id, doc=document_id, consent=consent_id, evidence=SIMULATION),
            )
        ).scalar_one_or_none()
        if changed is None:
            raise SyntheticConsentRefused
        await _audit(
            session,
            "synthetic.student.activate",
            organization_id,
            student_id,
            document_id,
            consent_id,
        )


async def withdraw_simulated_consent(
    database: Database,
    *,
    actor_id: UUID,
    organization_id: UUID,
    student_id: UUID,
    document_id: UUID,
    consent_id: UUID,
) -> None:
    """Migration 008 demotes an active student in this same transaction."""
    async with _learner(
        database, actor_id, organization_id, student_id, document_id, withdrawal=consent_id
    ) as (
        session,
        _,
    ):
        changed = (
            await session.execute(
                text("""
            UPDATE consents SET withdrawn_at=clock_timestamp()
            WHERE student_id=:student AND consent_document_id=:doc AND id=:consent
              AND verification_method='staff_verified' AND evidence_ref=:evidence
              AND withdrawn_at IS NULL RETURNING id
        """),
                dict(student=student_id, doc=document_id, consent=consent_id, evidence=SIMULATION),
            )
        ).scalar_one_or_none()
        if changed is None:
            raise SyntheticConsentRefused
        await _audit(
            session,
            "synthetic.consent.withdraw",
            organization_id,
            student_id,
            document_id,
            consent_id,
        )
