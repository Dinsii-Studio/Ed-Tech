"""Read-only staff and student lists for super admins (CMS "Staff" and "All Students").

Minimal fields only: no email, mobile, date of birth, username or guardian data.

* Staff: profiles holding at least one staff role, with those roles. Read through
  dinsii_system (its Manual 8.5a SELECT on profiles and user_roles), after the
  service has checked super_admin: a dinsii_api policy cannot do it without a
  recursive policy on user_roles (migration 006 docstring).
* Students: read as dinsii_api under RLS; migration 006's
  students_super_admin_select is what makes rows visible, so the database
  enforces the role as well. Every read writes one audit_log row (children's
  data), in the same transaction, so a list that is served is always audited.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import text

from app.db.roles import system_role
from app.db.session import RequestContext
from app.domain.errors import ForbiddenError, ProfileRequiredError
from app.domain.policies import STAFF_ROLES, can_view_people

MAX_STUDENT_PAGE = 100

# Staff roles as a SQL list, from the same constant the API uses.
_STAFF_ROLE_LIST = ", ".join(f"'{role}'" for role in sorted(STAFF_ROLES))

STAFF_SQL = text(
    f"""
    SELECT p.id, p.full_name, p.created_at,
           array_agg(DISTINCT r.role ORDER BY r.role) AS roles
    FROM profiles p
    JOIN user_roles r ON r.user_id = p.id AND r.role IN ({_STAFF_ROLE_LIST})
    WHERE p.status <> 'deleted'
    GROUP BY p.id, p.full_name, p.created_at
    ORDER BY p.created_at, p.id
    """
)

# Keyset on (created_at, id). The cursor is the last student id of the previous
# page; an id that is not visible (or does not exist) yields an empty page.
STUDENTS_SQL = text(
    """
    SELECT s.id, s.display_name, b.code AS board, g.number AS grade, s.status, s.created_at
    FROM students s
    LEFT JOIN boards b ON b.id = s.board_id
    LEFT JOIN grades g ON g.id = s.grade_id
    WHERE s.deleted_at IS NULL
      AND (CAST(:after AS uuid) IS NULL
           OR (s.created_at, s.id) > (SELECT c.created_at, c.id FROM students c
                                      WHERE c.id = CAST(:after AS uuid)))
    ORDER BY s.created_at, s.id
    LIMIT :limit
    """
)

INSERT_READ_AUDIT_SQL = text(
    """
    INSERT INTO audit_log (actor_id, actor_role, organization_id, action, entity_type,
                           entity_id, new_values, request_id)
    VALUES (:actor_id, 'super_admin', :organization_id, 'students.list', 'student', NULL,
            CAST(:new_values AS jsonb), :request_id)
    """
)


@dataclass(frozen=True)
class StaffMember:
    id: UUID
    full_name: str
    roles: tuple[str, ...]
    created_at: datetime


@dataclass(frozen=True)
class StudentSummary:
    id: UUID
    display_name: str
    board: str | None
    grade: int | None
    status: str
    created_at: datetime


@dataclass(frozen=True)
class StudentPage:
    items: tuple[StudentSummary, ...]
    next_cursor: UUID | None


def authorize_people(ctx: RequestContext) -> None:
    if not ctx.profile_exists:
        raise ProfileRequiredError("Complete sign-up first.")
    if not can_view_people(ctx.role_names):
        raise ForbiddenError("Only a super admin can view staff and students.")


def _super_admin_org(ctx: RequestContext) -> UUID | None:
    for grant in ctx.roles:
        if grant.role == "super_admin":
            return grant.organization_id
    return None


async def list_staff(ctx: RequestContext) -> tuple[StaffMember, ...]:
    authorize_people(ctx)
    async with system_role(ctx.session):
        rows = (await ctx.session.execute(STAFF_SQL)).mappings().all()
    return tuple(
        StaffMember(
            id=row["id"],
            full_name=row["full_name"],
            roles=tuple(row["roles"]),
            created_at=row["created_at"],
        )
        for row in rows
    )


async def list_students(
    ctx: RequestContext,
    *,
    after: UUID | None,
    limit: int,
    request_id: str | None,
) -> StudentPage:
    authorize_people(ctx)
    limit = max(1, min(limit, MAX_STUDENT_PAGE))
    rows = (
        (
            await ctx.session.execute(
                STUDENTS_SQL,
                {"after": str(after) if after else None, "limit": limit + 1},
            )
        )
        .mappings()
        .all()
    )
    has_more = len(rows) > limit
    items = tuple(StudentSummary(**row) for row in rows[:limit])
    # One row per read: who read how many students, from which cursor. No names.
    async with system_role(ctx.session):
        await ctx.session.execute(
            INSERT_READ_AUDIT_SQL,
            {
                "actor_id": ctx.user_id,
                "organization_id": _super_admin_org(ctx),
                "new_values": json.dumps(
                    {
                        "count": len(items),
                        "after": str(after) if after else None,
                        "limit": limit,
                    }
                ),
                "request_id": request_id,
            },
        )
    return StudentPage(
        items=items,
        next_cursor=items[-1].id if has_more and items else None,
    )
