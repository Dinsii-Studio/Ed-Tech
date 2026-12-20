"""Internal operation for an explicitly approved local Auth UUID, never credentials."""

from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.db_connection import is_loopback_host
from app.db.roles import system_role
from app.db.session import Database
from app.domain.identity.staff_provisioning import ProvisionRefusedError, _anchor
from app.domain.platform.demo_seed import DEMO_ORG_SLUG

_LOCK = text("""
    SELECT s.user_id, s.status FROM students s
    JOIN organizations o ON o.id=s.organization_id
    WHERE s.id=:student AND o.id=:tenant AND o.slug=:slug AND o.type='institute'
      AND o.status='active' AND s.deleted_at IS NULL AND s.referral_source='synthetic-demo'
      AND EXISTS (
        SELECT FROM user_roles r JOIN organizations a ON a.id=r.organization_id
        WHERE r.user_id=app.current_user_id() AND r.role='super_admin'
          AND a.type='platform' AND a.status='active'
      )
    FOR NO KEY UPDATE OF s
""")
_MATCH = text("""
    SELECT count(*)=1 AND bool_and(r.role='student' AND r.organization_id=:tenant
                                    AND p.status='active')
    FROM profiles p JOIN user_roles r ON r.user_id=p.id WHERE p.id=:target
""")
_BIND = text("""
    UPDATE students SET user_id=:target WHERE id=:student AND organization_id=:tenant
        AND user_id IS NULL AND status='pending_consent' RETURNING id
""")
_REFUSED = "Synthetic binding refused."


async def bind_demo_student(
    database: Database,
    *,
    actor_id: UUID,
    organization_id: UUID,
    student_id: UUID,
    approved_auth_id: UUID,
) -> bool:
    """Return True on creation and False on an exact retry.

    Only call from trusted local administration with an authenticated operator
    and a separately approved synthetic Auth identity. Never accept client claims
    about tenancy or staff roles. The external Auth account must already exist.
    """
    if not is_loopback_host(database.engine.url.host) or actor_id == approved_auth_id:
        raise ProvisionRefusedError(_REFUSED)
    params = {
        "student": student_id,
        "tenant": organization_id,
        "target": approved_auth_id,
        "slug": DEMO_ORG_SLUG,
    }
    try:
        async with database.request(actor_id) as ctx:
            if not ctx.profile_exists or not ctx.has_role("super_admin"):
                raise ProvisionRefusedError(_REFUSED)
            async with system_role(ctx.session):
                row = (await ctx.session.execute(_LOCK, params)).mappings().one_or_none()
                if row is None or row["status"] not in ("pending_consent", "active"):
                    raise ProvisionRefusedError(_REFUSED)
                if row["user_id"] is not None:
                    if (
                        row["user_id"] != approved_auth_id
                        or not (await ctx.session.execute(_MATCH, params)).scalar_one()
                    ):
                        raise ProvisionRefusedError(_REFUSED)
                    return False
                if row["status"] != "pending_consent":
                    raise ProvisionRefusedError(_REFUSED)
                await _anchor(ctx.session, approved_auth_id, context_user=actor_id)
                if (await ctx.session.execute(_BIND, params)).scalar_one_or_none() != student_id:
                    raise ProvisionRefusedError(_REFUSED)
                return True
    except (IntegrityError, ProvisionRefusedError):
        raise ProvisionRefusedError(_REFUSED) from None
