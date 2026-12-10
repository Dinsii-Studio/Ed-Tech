"""003 RLS and permissions for the identity and platform tables.

Revision ID: 003_rls
Revises: 002_platform

Sources: Manual §8.3 (helper functions, SECURITY INVOKER), §8.4 (append-only
triggers), §8.5 (RLS authoring rules), §8.5a (tables dinsii_system writes),
T8; Blueprint §10.5 read/write columns, §14.3.

Rules applied
-------------
1. ENABLE and FORCE RLS on every table, partitions included. Revoke all rights
   from PUBLIC, anon, authenticated and service_role.
2. One permissive SELECT policy per table per role, written with the helper
   functions, every call wrapped as (SELECT app.fn()).
3. Acyclic policy graph: students reads parent_student_links (through
   app.is_guardian_of); parent_student_links never reads students.
4. dinsii_system gets FOR ALL ... USING (true) WITH CHECK (true) only on the
   tables in §8.5a, with table grants that narrow it further (for example
   INSERT only on audit_log and activity_log).
5. Consents, cached totals and links are written by dinsii_system only;
   dinsii_api has SELECT.

Additions beyond §8.5a, each documented in docs/db/schema-notes.md:
* dinsii_system SELECT on organizations: POST /me/bootstrap must find the
  platform organization for a parent who belongs to no organization yet.
* Staff INSERT/UPDATE policies on boards, grades, languages ("CMS" writers,
  Blueprint §10.5), using the §8.5 concepts_staff_update pattern;
  super_admin INSERT/UPDATE on consent_documents ("CMS(super_admin)").

* profiles: dinsii_system UPDATE is column-level (status, full_name, email,
  mobile, whatsapp_opt_in) and a RESTRICTIVE policy makes deletion one-way and
  self-only (profiles_system_deletion_own_only).

Not granted to anyone: DELETE on any table except idempotency_keys and
login_attempts (system purge). TRUNCATE is never granted. UPDATE on
profiles.id or profiles.created_at is never granted.

Downgrade: fully reversible (drops policies, triggers, helpers; disables RLS;
revokes grants). It does not restore rights to anon/authenticated/PUBLIC,
which never held any on these tables.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "003_rls"
down_revision: str | None = "002_platform"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

API = "dinsii_api"
SYSTEM = "dinsii_system"

SIGNED_IN = "(SELECT app.current_user_id()) IS NOT NULL"
CONTENT_STAFF = "(SELECT app.is_content_staff())"
PUBLISHER = "(SELECT app.is_publisher())"
SUPER_ADMIN = "(SELECT app.has_role('super_admin'))"
STAFF_WRITE_CHECK = f"{CONTENT_STAFF} AND (status <> 'published' OR {PUBLISHER})"

TABLES = (
    "organizations",
    "profiles",
    "user_roles",
    "boards",
    "grades",
    "languages",
    "students",
    "parent_student_links",
    "invitations",
    "consent_documents",
    "consents",
    "audit_log",
    "idempotency_keys",
    "config_items",
    "config_versions",
    "config_epoch",
    "activity_log",
    "login_attempts",
)

LOOKUP_TABLES = ("boards", "grades", "languages")

# Helper functions (Manual §8.3). SECURITY INVOKER on purpose: they read
# user_roles and parent_student_links, whose own policies allow only the
# caller's rows, so there is no policy cycle.
HELPERS: tuple[tuple[str, str], ...] = (
    (
        "app.current_org_ids()",
        """
        CREATE FUNCTION app.current_org_ids() RETURNS uuid[]
        LANGUAGE sql STABLE SECURITY INVOKER
        AS $$ SELECT coalesce(array_agg(organization_id), '{}'::uuid[])
              FROM public.user_roles WHERE user_id = app.current_user_id() $$
        """,
    ),
    (
        "app.has_role(text)",
        """
        CREATE FUNCTION app.has_role(r text) RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER
        AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles
                             WHERE user_id = app.current_user_id() AND role = r) $$
        """,
    ),
    (
        "app.is_content_staff()",
        """
        CREATE FUNCTION app.is_content_staff() RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER
        AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles
                             WHERE user_id = app.current_user_id()
                               AND role IN ('content_editor','content_publisher',
                                            'super_admin')) $$
        """,
    ),
    (
        "app.is_publisher()",
        """
        CREATE FUNCTION app.is_publisher() RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER
        AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles
                             WHERE user_id = app.current_user_id()
                               AND role IN ('content_publisher','super_admin')) $$
        """,
    ),
    (
        "app.is_guardian_of(uuid)",
        """
        CREATE FUNCTION app.is_guardian_of(sid uuid) RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER
        AS $$ SELECT EXISTS (SELECT 1 FROM public.parent_student_links l
                             WHERE l.student_id = sid
                               AND l.parent_user_id = app.current_user_id()
                               AND l.status = 'active') $$
        """,
    ),
    (
        # mentor_assignments is not built at L1; replaced in January (Manual §8.3).
        "app.is_mentor_of(uuid)",
        """
        CREATE FUNCTION app.is_mentor_of(sid uuid) RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER
        AS $$ SELECT false $$
        """,
    ),
)

# The only profile columns dinsii_system may UPDATE (self-deactivation).
PROFILES_SYSTEM_UPDATE_COLUMNS = ("status", "full_name", "email", "mobile", "whatsapp_opt_in")

# (table, role, grant list)
GRANTS: tuple[tuple[str, str, str], ...] = (
    ("organizations", API, "SELECT"),
    ("organizations", SYSTEM, "SELECT"),
    ("profiles", API, "SELECT"),
    ("profiles", SYSTEM, "SELECT, INSERT"),
    # Column-level only. Each column has a current use: self-deactivation sets
    # status and clears the personal fields (docs/db/identity-anchor.md). Not
    # granted: id, created_at (identity and history), updated_at (set by the
    # trigger, which needs no column privilege), last_login_at (nothing writes it
    # yet). Guardian and staff profile editing are not implemented and get nothing.
    ("profiles", SYSTEM, f"UPDATE ({', '.join(PROFILES_SYSTEM_UPDATE_COLUMNS)})"),
    ("user_roles", API, "SELECT"),
    ("user_roles", SYSTEM, "SELECT, INSERT"),
    ("boards", API, "SELECT, INSERT, UPDATE"),
    ("grades", API, "SELECT, INSERT, UPDATE"),
    ("languages", API, "SELECT, INSERT, UPDATE"),
    ("students", API, "SELECT"),
    ("students", SYSTEM, "SELECT, INSERT"),
    (
        "students",
        SYSTEM,
        "UPDATE (status, xp_total, diamonds, level, streak_days, last_active_date)",
    ),
    ("parent_student_links", API, "SELECT"),
    ("parent_student_links", SYSTEM, "SELECT, INSERT, UPDATE"),
    ("invitations", API, "SELECT"),
    ("consent_documents", API, "SELECT, INSERT, UPDATE"),
    ("consents", API, "SELECT"),
    ("consents", SYSTEM, "SELECT, INSERT"),
    ("consents", SYSTEM, "UPDATE (withdrawn_at)"),
    ("audit_log", API, "SELECT"),
    ("audit_log", SYSTEM, "INSERT"),
    ("activity_log", API, "SELECT"),
    ("activity_log", SYSTEM, "INSERT"),
    ("idempotency_keys", SYSTEM, "SELECT, INSERT, UPDATE, DELETE"),
    ("login_attempts", SYSTEM, "SELECT, INSERT, UPDATE, DELETE"),
    ("config_items", API, "SELECT"),
    ("config_versions", API, "SELECT"),
    ("config_versions", SYSTEM, "SELECT, UPDATE"),
    ("config_epoch", API, "SELECT"),
    ("config_epoch", SYSTEM, "SELECT, UPDATE"),
)


def _system_all(table: str) -> tuple[str, str, str]:
    return (
        f"{table}_system",
        table,
        f"FOR ALL TO {SYSTEM} USING (true) WITH CHECK (true)",
    )


# (policy name, table, body after "ON <table>")
POLICIES: list[tuple[str, str, str]] = [
    (
        "organizations_select",
        "organizations",
        # "= ANY ((SELECT f()))" would be ANY(subquery) and compare uuid with uuid[].
        # The cast makes it a scalar subquery of type uuid[] (one InitPlan per
        # statement), which ANY then expands as an array.
        f"FOR SELECT TO {API} USING (id = ANY ((SELECT app.current_org_ids())::uuid[]))",
    ),
    ("organizations_system_select", "organizations", f"FOR SELECT TO {SYSTEM} USING (true)"),
    (
        "profiles_select",
        "profiles",
        f"FOR SELECT TO {API} USING (id = (SELECT app.current_user_id()))",
    ),
    _system_all("profiles"),
    (
        # Account deletion is a one-way soft delete (docs/db/identity-anchor.md).
        # Whatever the permissive policy allows:
        #   USING:      a profile already 'deleted' is frozen for every runtime
        #               role, its owner included, so nobody can reactivate it.
        #   WITH CHECK: only the account itself may move its profile to 'deleted'.
        # Reactivation is a separately authorized administrative procedure.
        "profiles_system_deletion_own_only",
        "profiles",
        f"AS RESTRICTIVE FOR UPDATE TO {SYSTEM} "
        "USING (status <> 'deleted') "
        "WITH CHECK (status <> 'deleted' OR id = (SELECT app.current_user_id()))",
    ),
    (
        "user_roles_select",
        "user_roles",
        f"FOR SELECT TO {API} USING (user_id = (SELECT app.current_user_id()))",
    ),
    _system_all("user_roles"),
    (
        "students_select",
        "students",
        f"FOR SELECT TO {API} USING ("
        "user_id = (SELECT app.current_user_id()) "
        "OR (SELECT app.is_guardian_of(id)) "
        "OR (SELECT app.is_mentor_of(id)))",
    ),
    _system_all("students"),
    (
        "parent_student_links_select",
        "parent_student_links",
        f"FOR SELECT TO {API} USING (parent_user_id = (SELECT app.current_user_id()))",
    ),
    _system_all("parent_student_links"),
    (
        "invitations_select",
        "invitations",
        f"FOR SELECT TO {API} USING (inviter_id = (SELECT app.current_user_id()))",
    ),
    (
        "consent_documents_select",
        "consent_documents",
        f"FOR SELECT TO {API} USING ((status = 'published' AND {SIGNED_IN}) OR {SUPER_ADMIN})",
    ),
    (
        "consent_documents_admin_insert",
        "consent_documents",
        f"FOR INSERT TO {API} WITH CHECK ({SUPER_ADMIN})",
    ),
    (
        "consent_documents_admin_update",
        "consent_documents",
        f"FOR UPDATE TO {API} USING ({SUPER_ADMIN}) WITH CHECK ({SUPER_ADMIN})",
    ),
    (
        "consents_select",
        "consents",
        f"FOR SELECT TO {API} USING ((SELECT app.is_guardian_of(student_id)))",
    ),
    _system_all("consents"),
    ("audit_log_select", "audit_log", f"FOR SELECT TO {API} USING ({SUPER_ADMIN})"),
    _system_all("audit_log"),
    (
        "activity_log_select",
        "activity_log",
        f"FOR SELECT TO {API} USING ((SELECT app.is_guardian_of(student_id)))",
    ),
    _system_all("activity_log"),
    _system_all("idempotency_keys"),
    _system_all("login_attempts"),
    ("config_items_select", "config_items", f"FOR SELECT TO {API} USING ({SIGNED_IN})"),
    (
        "config_versions_select",
        "config_versions",
        f"FOR SELECT TO {API} USING ((status = 'active' AND {SIGNED_IN}) OR {SUPER_ADMIN})",
    ),
    _system_all("config_versions"),
    ("config_epoch_select", "config_epoch", f"FOR SELECT TO {API} USING ({SIGNED_IN})"),
    _system_all("config_epoch"),
]

for _lookup in LOOKUP_TABLES:
    POLICIES.extend(
        [
            (
                f"{_lookup}_select",
                _lookup,
                f"FOR SELECT TO {API} USING ((status = 'published' AND {SIGNED_IN}) "
                f"OR {CONTENT_STAFF})",
            ),
            (
                f"{_lookup}_staff_insert",
                _lookup,
                f"FOR INSERT TO {API} WITH CHECK ({STAFF_WRITE_CHECK})",
            ),
            (
                f"{_lookup}_staff_update",
                _lookup,
                f"FOR UPDATE TO {API} USING ({CONTENT_STAFF}) WITH CHECK ({STAFF_WRITE_CHECK})",
            ),
        ]
    )

HELPER_SIGNATURES_FOR_API = (
    "app.current_user_id()",
    "app.current_org_ids()",
    "app.has_role(text)",
    "app.is_content_staff()",
    "app.is_publisher()",
    "app.is_guardian_of(uuid)",
    "app.is_mentor_of(uuid)",
)

REVOKE_FROM_EVERYONE_SQL = """
DO $$
DECLARE
  rel regclass;
  grantee text;
BEGIN
  FOR rel IN
    SELECT c.oid::regclass
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      AND (c.relname = ANY (%(tables)s)
           OR c.oid IN (SELECT inhrelid FROM pg_inherits
                        WHERE inhparent = 'public.activity_log'::regclass))
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE %%s FROM PUBLIC', rel);
    FOREACH grantee IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = grantee) THEN
        EXECUTE format('REVOKE ALL ON TABLE %%s FROM %%I', rel, grantee);
      END IF;
    END LOOP;
  END LOOP;
END
$$
"""


def _sql_text_array(values: Sequence[str]) -> str:
    return "ARRAY[" + ", ".join(f"'{value}'" for value in values) + "]::text[]"


# Migrations run only as dinsii_migrator, which owns schema app and every object
# created here (migrations/env.py checks this too; this copy also covers SQL
# rendered with --sql and run by hand).
REQUIRE_MIGRATOR_SQL = """
DO $require_migrator$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 003_rls must run as dinsii_migrator (current user %)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$require_migrator$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    for _signature, ddl in HELPERS:
        op.execute(ddl)
    for signature in HELPER_SIGNATURES_FOR_API:
        op.execute(f"REVOKE ALL ON FUNCTION {signature} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION {signature} TO {API}")
    op.execute(f"GRANT EXECUTE ON FUNCTION app.current_user_id() TO {SYSTEM}")
    op.execute(f"GRANT USAGE ON SCHEMA app TO {API}, {SYSTEM}")

    # Append-only (Manual §8.4). A REVOKE does not stop the table owner; the
    # trigger does. Retention of activity_log is by dropping whole partitions
    # as the migrator, never by DELETE.
    op.execute(
        """
        CREATE FUNCTION app.forbid_change() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER
        AS $$ BEGIN
          RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
        END $$
        """
    )
    op.execute("REVOKE ALL ON FUNCTION app.forbid_change() FROM PUBLIC")
    op.execute(
        "CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log "
        "FOR EACH ROW EXECUTE FUNCTION app.forbid_change()"
    )
    op.execute(
        "CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log "
        "FOR EACH STATEMENT EXECUTE FUNCTION app.forbid_change()"
    )
    # Row triggers on a partitioned table are cloned to every partition.
    op.execute(
        "CREATE TRIGGER activity_log_append_only BEFORE UPDATE OR DELETE ON activity_log "
        "FOR EACH ROW EXECUTE FUNCTION app.forbid_change()"
    )

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")

    op.execute(REVOKE_FROM_EVERYONE_SQL % {"tables": _sql_text_array(TABLES)})

    for table, role, privileges in GRANTS:
        op.execute(f"GRANT {privileges} ON TABLE {table} TO {role}")

    for name, table, body in POLICIES:
        op.execute(f"CREATE POLICY {name} ON {table} {body}")


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    for name, table, _body in reversed(POLICIES):
        op.execute(f"DROP POLICY IF EXISTS {name} ON {table}")

    for table, role, _privileges in GRANTS:
        op.execute(f"REVOKE ALL ON TABLE {table} FROM {role}")

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")

    op.execute("DROP TRIGGER IF EXISTS activity_log_append_only ON activity_log")
    op.execute("DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log")
    op.execute("DROP TRIGGER IF EXISTS audit_log_append_only ON audit_log")
    op.execute("DROP FUNCTION IF EXISTS app.forbid_change()")

    op.execute(f"REVOKE USAGE ON SCHEMA app FROM {API}, {SYSTEM}")
    op.execute(f"REVOKE ALL ON FUNCTION app.current_user_id() FROM {API}, {SYSTEM}")
    for signature, _ddl in reversed(HELPERS):
        op.execute(f"DROP FUNCTION IF EXISTS {signature}")
