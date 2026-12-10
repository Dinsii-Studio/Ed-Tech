"""006 people administration: super_admin reads students; demo organization creation.

Revision ID: 006_people_admin
Revises: 005_lesson_content

Two narrow additions for the read-only staff and student lists in the CMS and
for scripts/seed_demo.py. No new tables or columns.

1. students_super_admin_select (dinsii_api, SELECT)
   A super_admin reads every student row, as the existing audit_log_select
   policy lets them read the audit trail. GET /api/v1/cms/students relies on it,
   so the database itself (not only the service) limits the platform-wide list
   to super admins. The service selects only id, display_name, board, grade,
   status and created_at, and writes an audit_log row for every read.
   The policy graph stays acyclic: app.has_role reads user_roles (own rows),
   and user_roles never reads students.

   Why not the same for profiles and user_roles (the staff list)?
   app.has_role is SECURITY INVOKER and reads user_roles, so a super_admin
   policy on user_roles would call itself (PostgreSQL refuses: infinite
   recursion in policy). And a super_admin policy on profiles would expose
   every parent's email and mobile to any dinsii_api query made by a super
   admin. The staff list therefore reads profiles and user_roles through
   dinsii_system, which already holds SELECT on both (Manual 8.5a
   "bootstrap"), after the service has checked the super_admin role, exactly
   as POST /me/bootstrap uses those grants. No grant is added for it.

2. organizations: dinsii_system INSERT (name, slug, type), institute only,
   super_admin only
   Until now no runtime role could create an organization; only migration 001
   seeds the platform organization. scripts/seed_demo.py needs one institute
   organization for synthetic demo students. The policy
   organizations_system_insert_institute accepts a row only when type is
   'institute' (the single 'platform' row stays the migration's) and the caller
   in app.user_id holds super_admin (read from user_roles directly: dinsii_system
   has no EXECUTE on app.has_role). Column-level: id, status and timestamps
   keep their defaults. No UPDATE or DELETE.

Both are listed under "Additions" in docs/db/schema-notes.md.

Downgrade: drops the two policies and revokes the grant. Rows created through
them (organizations) stay.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "006_people_admin"
down_revision: str | None = "005_lesson_content"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

API = "dinsii_api"
SYSTEM = "dinsii_system"
SUPER_ADMIN = "(SELECT app.has_role('super_admin'))"

# dinsii_system reads user_roles directly (Manual 8.5a "bootstrap" grant).
SYSTEM_CALLER_IS_SUPER_ADMIN = (
    "EXISTS (SELECT 1 FROM public.user_roles r "
    "WHERE r.user_id = (SELECT app.current_user_id()) AND r.role = 'super_admin')"
)

ORGANIZATION_SYSTEM_INSERT_COLUMNS = ("name", "slug", "type")

GRANTS: tuple[tuple[str, str, str], ...] = (
    ("organizations", SYSTEM, f"INSERT ({', '.join(ORGANIZATION_SYSTEM_INSERT_COLUMNS)})"),
)

POLICIES: tuple[tuple[str, str, str], ...] = (
    (
        "students_super_admin_select",
        "students",
        f"FOR SELECT TO {API} USING ({SUPER_ADMIN})",
    ),
    (
        "organizations_system_insert_institute",
        "organizations",
        f"FOR INSERT TO {SYSTEM} "
        f"WITH CHECK (type = 'institute' AND {SYSTEM_CALLER_IS_SUPER_ADMIN})",
    ),
)

# Migrations run only as dinsii_migrator (migrations/env.py checks this too; this
# copy also covers SQL rendered with --sql and run by hand).
REQUIRE_MIGRATOR_SQL = """
DO $require_migrator$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 006_people_admin must run as dinsii_migrator (current user %)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$require_migrator$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    for table, role, privileges in GRANTS:
        op.execute(f"GRANT {privileges} ON TABLE {table} TO {role}")
    for name, table, body in POLICIES:
        op.execute(f"CREATE POLICY {name} ON {table} {body}")


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    for name, table, _body in POLICIES:
        op.execute(f"DROP POLICY IF EXISTS {name} ON {table}")
    for table, role, privileges in GRANTS:
        op.execute(f"REVOKE {privileges} ON TABLE {table} FROM {role}")
