"""One-time binding of pending demo students. No activation or public route.

The migrator owns the invoker trigger. Install the guard before the column
grant and revoke first on downgrade. Existing bindings and audits survive.
"""

from alembic import op

revision = "009_student_binding"
down_revision = "008_consent_revocation"
branch_labels = None
depends_on = None

REQUIRE_MIGRATOR_SQL = """
DO $guard$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 009_student_binding must run as dinsii_migrator (%)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$guard$
"""

BIND = """
CREATE FUNCTION app.bind_demo_student() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := app.current_user_id();
BEGIN
    IF current_user <> 'dinsii_system' OR actor IS NULL OR actor = NEW.user_id
       OR NEW.user_id IS NULL OR OLD.user_id IS NOT NULL
       OR OLD.status <> 'pending_consent' OR NEW.status <> OLD.status
       OR OLD.deleted_at IS NOT NULL OR OLD.referral_source IS DISTINCT FROM 'synthetic-demo'
       OR OLD.username !~ '^demo_student_(0[1-9]|[1-9][0-9])$'
       OR OLD.display_name <> 'Demo Student ' || substr(OLD.username, 14)
       OR OLD.date_of_birth IS NOT NULL OR NEW.organization_id <> OLD.organization_id
       OR NOT EXISTS (
           SELECT FROM public.organizations WHERE id = OLD.organization_id
             AND slug = 'demo-school' AND type = 'institute' AND status = 'active'
       ) THEN
        RAISE EXCEPTION 'student binding refused' USING ERRCODE = '23514';
    END IF;

    PERFORM 1 FROM public.profiles p
    JOIN public.user_roles r ON r.user_id = p.id
    JOIN public.organizations o ON o.id = r.organization_id
    WHERE p.id = actor AND p.status = 'active' AND r.role = 'super_admin'
      AND o.type = 'platform' AND o.status = 'active' FOR SHARE OF p;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'administrator required' USING ERRCODE = '23514';
    END IF;

    -- A plain insert requires an anchored, unused identity. Never adopt an
    -- existing profile or add membership to a staff or parent account.
    INSERT INTO public.profiles (id, full_name) VALUES (NEW.user_id, OLD.display_name);
    INSERT INTO public.user_roles (user_id, role, organization_id)
        VALUES (NEW.user_id, 'student', OLD.organization_id);
    INSERT INTO public.audit_log
        (actor_id, actor_role, organization_id, action, entity_type, entity_id,
         new_values, reason, request_id)
    VALUES (actor, 'super_admin', OLD.organization_id, 'student.bind', 'student',
            OLD.id::text, jsonb_build_object('user_id', NEW.user_id, 'status', OLD.status),
            'synthetic-demo', gen_random_uuid()::text);
    RETURN NEW;
END
$$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute(BIND)
    op.execute(
        "REVOKE ALL ON FUNCTION app.bind_demo_student() FROM PUBLIC, dinsii_api, dinsii_system"
    )
    op.execute(
        "CREATE TRIGGER bind_demo_student BEFORE UPDATE OF user_id ON public.students "
        "FOR EACH ROW EXECUTE FUNCTION app.bind_demo_student()"
    )
    op.execute("GRANT UPDATE (user_id) ON public.students TO dinsii_system")


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("REVOKE UPDATE (user_id) ON public.students FROM dinsii_system")
    op.execute("DROP TRIGGER bind_demo_student ON public.students")
    op.execute("DROP FUNCTION app.bind_demo_student()")
