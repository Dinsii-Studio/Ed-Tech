"""Give an existing Supabase Auth user a staff profile and role (scripts/provision_staff.py).

The user account itself is created by a person in the Supabase dashboard; this
only links it to Dinsii. One transaction, run as dinsii_api with the writes made
through dinsii_system, exactly like POST /me/bootstrap:

1. Authorize. With ``actor_id``, the actor must be an active super_admin. Without
   it, the run may only create the very first super_admin (no super_admin exists
   yet); that is how a new environment gets its first administrator.
2. Refuse a role outside PROVISIONABLE_STAFF_ROLES, a deleted or suspended
   profile, and any student role or student link, even if the two disagree.
3. Anchor the id (identity_anchor.auth_users). The anchor's policy lets an account
   anchor only its own id (app.user_id), so for that one statement the context is
   set to the new user's id and then restored. This adds no privilege: whoever can
   run this script holds the dinsii_api password, which can set any context. The
   foreign key to auth.users is what proves the Supabase user exists.
4. Create the profile (email NULL, as bootstrap) or update its full_name.
5. Add the role in the platform organization if missing. Roles are never removed
   here (dinsii_system has no DELETE on user_roles).
6. Write one audit_log row describing what changed (also when nothing did).
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.roles import system_role
from app.db.session import SET_CONTEXT_SQL, Database
from app.domain.policies import PROVISIONABLE_STAFF_ROLES

MAX_NAME = 120

PLATFORM_ORG_SQL = text("SELECT id FROM organizations WHERE type = 'platform' AND status='active'")
ANY_SUPER_ADMIN_SQL = text("SELECT EXISTS (SELECT 1 FROM user_roles WHERE role = 'super_admin')")
TARGET_SQL = text(
    """
    SELECT p.status, p.full_name,
           EXISTS (SELECT FROM students WHERE user_id=p.id) AS linked_student,
           coalesce((SELECT array_agg(r.role ORDER BY r.role) FROM user_roles r
                     WHERE r.user_id = p.id), '{}'::text[]) AS roles
    FROM profiles p WHERE p.id = :id FOR NO KEY UPDATE OF p
    """
)
INSERT_ANCHOR_SQL = text(
    "INSERT INTO identity_anchor.auth_users (id) VALUES (:id) ON CONFLICT DO NOTHING"
)
INSERT_PROFILE_SQL = text(
    "INSERT INTO profiles (id, full_name, email) VALUES (:id, :full_name, NULL) "
    "ON CONFLICT (id) DO NOTHING RETURNING id"
)
UPDATE_NAME_SQL = text("UPDATE profiles SET full_name = :full_name WHERE id = :id RETURNING id")
INSERT_ROLE_SQL = text(
    """
    INSERT INTO user_roles (user_id, role, organization_id)
    VALUES (:user_id, :role, :organization_id)
    ON CONFLICT (user_id, role, organization_id) DO NOTHING
    RETURNING id
    """
)
INSERT_AUDIT_SQL = text(
    """
    INSERT INTO audit_log (actor_id, actor_role, organization_id, action, entity_type,
                           entity_id, old_values, new_values, reason, request_id)
    VALUES (:actor_id, :actor_role, :organization_id, 'staff.provision', 'profile',
            :entity_id, CAST(:old_values AS jsonb), CAST(:new_values AS jsonb),
            'scripts/provision_staff.py', :request_id)
    """
)


class ProvisionRefusedError(Exception):
    """Nothing was written."""


class _DryRunRollback(Exception):
    pass


@dataclass
class ProvisionResult:
    user_id: UUID
    role: str
    profile_created: bool = False
    name_updated: bool = False
    role_added: bool = False
    first_super_admin: bool = False
    roles_before: list[str] = field(default_factory=list)
    dry_run: bool = False
    request_id: str = ""

    @property
    def changed(self) -> bool:
        return self.profile_created or self.name_updated or self.role_added


def validate_request(full_name: str, role: str) -> str:
    """Return the cleaned name, or raise ProvisionRefusedError."""
    if role not in PROVISIONABLE_STAFF_ROLES:
        allowed = ", ".join(sorted(PROVISIONABLE_STAFF_ROLES))
        raise ProvisionRefusedError(f"role {role!r} is not allowed; use one of: {allowed}")
    name = " ".join(full_name.split())
    if not 1 <= len(name) <= MAX_NAME:
        raise ProvisionRefusedError(f"the display name must be 1 to {MAX_NAME} characters")
    return name


async def provision_staff(
    database: Database,
    *,
    user_id: UUID,
    full_name: str,
    role: str,
    actor_id: UUID | None,
    dry_run: bool,
) -> ProvisionResult:
    name = validate_request(full_name, role)
    result = ProvisionResult(
        user_id=user_id, role=role, dry_run=dry_run, request_id=f"provision:{uuid4()}"
    )
    try:
        async with database.request(actor_id or user_id) as ctx:
            session = ctx.session
            if actor_id is not None and not (ctx.profile_exists and ctx.has_role("super_admin")):
                raise ProvisionRefusedError("the --actor user must be an active super_admin")
            async with system_role(session):
                if actor_id is None:
                    if (await session.execute(ANY_SUPER_ADMIN_SQL)).scalar_one():
                        raise ProvisionRefusedError(
                            "a super_admin already exists: pass --actor <super_admin profile id>"
                        )
                    if role != "super_admin":
                        raise ProvisionRefusedError(
                            "without --actor only the first super_admin can be provisioned"
                        )
                    result.first_super_admin = True
                org_id = (await session.execute(PLATFORM_ORG_SQL)).scalar_one_or_none()
                if org_id is None or (
                    actor_id is not None
                    and not any(
                        grant.role == "super_admin" and grant.organization_id == org_id
                        for grant in ctx.roles
                    )
                ):
                    raise ProvisionRefusedError("An active platform administrator is required.")

                target = (await session.execute(TARGET_SQL, {"id": user_id})).mappings().first()
                if target is not None:
                    result.roles_before = list(target["roles"])
                    if target["status"] != "active":
                        raise ProvisionRefusedError(
                            f"the profile is {target['status']}; it cannot be provisioned"
                        )
                    if target["linked_student"] or "student" in result.roles_before:
                        raise ProvisionRefusedError(
                            "a student account cannot be given a staff role"
                        )
                    if target["full_name"] != name:
                        await session.execute(UPDATE_NAME_SQL, {"id": user_id, "full_name": name})
                        result.name_updated = True
                else:
                    await _anchor(session, user_id, context_user=ctx.user_id)
                    # The target lookup cannot lock an absent row. Only this
                    # transaction's own successful insert permits a new grant.
                    created = (
                        await session.execute(
                            INSERT_PROFILE_SQL, {"id": user_id, "full_name": name}
                        )
                    ).scalar_one_or_none()
                    if created != user_id:
                        raise ProvisionRefusedError(
                            "Profile creation conflicted. Recheck eligibility before retrying."
                        )
                    result.profile_created = True

                added = (
                    await session.execute(
                        INSERT_ROLE_SQL,
                        {"user_id": user_id, "role": role, "organization_id": org_id},
                    )
                ).scalar_one_or_none()
                result.role_added = added is not None

                await session.execute(
                    INSERT_AUDIT_SQL,
                    {
                        "actor_id": actor_id or user_id,
                        "actor_role": "super_admin" if actor_id else "first_super_admin",
                        "organization_id": org_id,
                        "entity_id": str(user_id),
                        "old_values": json.dumps({"roles": result.roles_before}),
                        "new_values": json.dumps(
                            {
                                "role": role,
                                "profile_created": result.profile_created,
                                "name_updated": result.name_updated,
                                "role_added": result.role_added,
                            }
                        ),
                        "request_id": result.request_id,
                    },
                )
            if dry_run:
                raise _DryRunRollback
    except _DryRunRollback:
        pass
    return result


async def _anchor(session: AsyncSession, user_id: UUID, *, context_user: UUID) -> None:
    """Insert the identity anchor for ``user_id`` (see step 3 of the module docstring)."""
    switch = user_id != context_user
    if switch:
        await session.execute(SET_CONTEXT_SQL, {"user_id": str(user_id)})
    try:
        await session.execute(INSERT_ANCHOR_SQL, {"id": user_id})
    except IntegrityError as error:
        raise ProvisionRefusedError(
            f"no Supabase Auth user has the id {user_id}; create the user in the Supabase "
            "dashboard first"
        ) from error
    if switch:
        await session.execute(SET_CONTEXT_SQL, {"user_id": str(context_user)})


def format_result(result: ProvisionResult) -> str:
    head = "DRY RUN (rolled back, nothing written)" if result.dry_run else "PROVISIONED (committed)"
    lines = [
        head,
        f"User: {result.user_id}",
        f"Role: {result.role} ({'added' if result.role_added else 'already held'})",
        "Profile: "
        + (
            "created"
            if result.profile_created
            else ("name updated" if result.name_updated else "unchanged")
        ),
        f"Roles before: {', '.join(result.roles_before) or 'none'}",
    ]
    if result.first_super_admin:
        lines.append("This is the first super_admin of this database.")
    lines.append(f"Audit request_id: {result.request_id}")
    return "\n".join(lines)
