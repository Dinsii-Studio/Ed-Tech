"""Identity: who am I, parent bootstrap, a parent's linked children.

Transaction boundaries are owned here (Manual §6.2). Every query runs as
dinsii_api under RLS with the caller's context set first; the explicit
filters below repeat what RLS enforces (defence in depth, Blueprint §14.1).
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.roles import system_role
from app.db.session import Database, RequestContext, RoleGrant
from app.domain.errors import ConflictError, ForbiddenError, ProfileRequiredError
from app.domain.policies import can_list_own_children


@dataclass(frozen=True)
class ChildSummary:
    student_id: UUID
    display_name: str
    username: str
    status: str
    grade: int | None
    board: str | None
    relation: str
    is_primary: bool


@dataclass(frozen=True)
class MeResult:
    user_id: UUID
    profile_exists: bool
    full_name: str | None
    roles: tuple[RoleGrant, ...]
    children: tuple[ChildSummary, ...]


@dataclass(frozen=True)
class BootstrapResult:
    user_id: UUID
    created: bool
    roles: tuple[RoleGrant, ...]


# LEFT JOINs: a lookup row that is not published must not hide a child from
# their own parent. Only active links count (Blueprint §14.7 test 5: a revoked
# link shows nothing immediately).
LINKED_CHILDREN_SQL = text(
    """
    SELECT s.id AS student_id, s.display_name, s.username, s.status,
           g.number AS grade, b.code AS board, l.relation, l.is_primary
    FROM parent_student_links l
    JOIN students s ON s.id = l.student_id
    LEFT JOIN grades g ON g.id = s.grade_id
    LEFT JOIN boards b ON b.id = s.board_id
    WHERE l.parent_user_id = :parent_id
      AND l.status = 'active'
      AND s.deleted_at IS NULL
    ORDER BY s.created_at, s.id
    """
)

PLATFORM_ORG_SQL = text("SELECT id FROM organizations WHERE type = 'platform'")

# identity_anchor.auth_users is the only link to auth.users (docs/db/identity-anchor.md).
# dinsii_system may insert the caller's own id only (RLS), never another's, and
# can neither read, change nor delete anchors. ON CONFLICT DO NOTHING keeps a
# concurrent bootstrap of the same user idempotent here (the profile insert
# decides the race). It names no conflict target: inferring one needs SELECT,
# which dinsii_system deliberately lacks; the primary key is the only unique key.
INSERT_ANCHOR_SQL = text(
    "INSERT INTO identity_anchor.auth_users (id) VALUES (:id) ON CONFLICT DO NOTHING"
)

INSERT_PROFILE_SQL = text(
    """
    INSERT INTO profiles (id, full_name, email)
    VALUES (:id, :full_name, NULL)
    ON CONFLICT (id) DO NOTHING
    RETURNING id
    """
)

INSERT_PARENT_ROLE_SQL = text(
    """
    INSERT INTO user_roles (user_id, role, organization_id)
    VALUES (:user_id, 'parent', :organization_id)
    ON CONFLICT (user_id, role, organization_id) DO NOTHING
    """
)

INSERT_AUDIT_SQL = text(
    """
    INSERT INTO audit_log (actor_id, actor_role, organization_id, action,
                           entity_type, entity_id, new_values, request_id)
    VALUES (:actor_id, :actor_role, :organization_id, :action,
            :entity_type, :entity_id, CAST(:new_values AS jsonb), :request_id)
    """
)


async def _linked_children(session: AsyncSession, parent_id: UUID) -> tuple[ChildSummary, ...]:
    rows = (await session.execute(LINKED_CHILDREN_SQL, {"parent_id": parent_id})).mappings()
    return tuple(ChildSummary(**row) for row in rows)


class IdentityService:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def get_me(self, user_id: UUID) -> MeResult:
        async with self._database.request(user_id) as ctx:
            children: tuple[ChildSummary, ...] = ()
            if ctx.profile_exists and can_list_own_children(ctx.role_names):
                children = await _linked_children(ctx.session, ctx.user_id)
            return MeResult(
                user_id=ctx.user_id,
                profile_exists=ctx.profile_exists,
                full_name=ctx.full_name,
                roles=ctx.roles,
                children=children,
            )

    async def list_children(self, user_id: UUID) -> tuple[ChildSummary, ...]:
        async with self._database.request(user_id) as ctx:
            _require_profile(ctx)
            if not can_list_own_children(ctx.role_names):
                raise ForbiddenError("Only a parent can list children.")
            return await _linked_children(ctx.session, ctx.user_id)

    async def bootstrap_parent(
        self,
        user_id: UUID,
        *,
        full_name: str,
        request_id: str | None = None,
    ) -> BootstrapResult:
        """Create the caller's profile and parent role on first sign-in.

        The profile's email is always NULL. Access tokens carry no trustworthy
        email-confirmation claim, so there is deliberately no email input here.

        Manual §12.1 POST /me/bootstrap: idempotent; 409 if the existing
        profile holds roles but not parent. Writes go through dinsii_system
        (Manual §8.5a: profiles, user_roles "bootstrap"), in one transaction
        with the audit row.
        """
        async with self._database.request(user_id) as ctx:
            if ctx.profile_exists:
                if ctx.has_role("parent"):
                    return BootstrapResult(user_id=ctx.user_id, created=False, roles=ctx.roles)
                raise ConflictError("This account already exists with a different role.")

            try:
                async with system_role(ctx.session):
                    org_id = (await ctx.session.execute(PLATFORM_ORG_SQL)).scalar_one()
                    await ctx.session.execute(INSERT_ANCHOR_SQL, {"id": ctx.user_id})
                    inserted = (
                        await ctx.session.execute(
                            INSERT_PROFILE_SQL,
                            {"id": ctx.user_id, "full_name": full_name},
                        )
                    ).scalar_one_or_none()
                    if inserted is None:
                        # A concurrent bootstrap for the same user won the race.
                        raise ConflictError("Bootstrap is already in progress or complete.")
                    await ctx.session.execute(
                        INSERT_PARENT_ROLE_SQL,
                        {"user_id": ctx.user_id, "organization_id": org_id},
                    )
                    await ctx.session.execute(
                        INSERT_AUDIT_SQL,
                        {
                            "actor_id": ctx.user_id,
                            "actor_role": "parent",
                            "organization_id": org_id,
                            "action": "profile.bootstrap",
                            "entity_type": "profile",
                            "entity_id": str(ctx.user_id),
                            "new_values": '{"role": "parent"}',
                            "request_id": request_id,
                        },
                    )
            except IntegrityError as exc:
                # For example a concurrent insert of the same identity.
                raise ConflictError("The profile conflicts with an existing account.") from exc

            return BootstrapResult(
                user_id=ctx.user_id,
                created=True,
                roles=(RoleGrant(role="parent", organization_id=org_id),),
            )


def _require_profile(ctx: RequestContext) -> None:
    if not ctx.profile_exists:
        raise ProfileRequiredError("Complete sign-up (POST /me/bootstrap) first.")
