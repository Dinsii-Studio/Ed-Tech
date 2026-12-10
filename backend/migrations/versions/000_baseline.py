"""000 baseline: app schema, timestamp helper, request-context helper.

Revision ID: 000_baseline
Revises: (none)

Sources: Manual §8.1 (000 = schema app, set_updated_at(), app.current_user_id(),
default privilege cleanup) and §8.3; Blueprint §10.6 conventions.

Prerequisite: scripts/db_bootstrap.sql has run, so the roles exist and schema
``app`` exists, owned by dinsii_migrator. This revision only VERIFIES that: it
never runs CREATE SCHEMA, so the migrator needs no CREATE privilege on the
database (which on Supabase is shared with the platform's own schemas). A
missing schema or a wrong owner stops the migration before anything is created.

The helpers that read application tables (current_org_ids, has_role,
is_guardian_of, ...) need those tables to exist and are created in 003_rls.

Every function is SECURITY INVOKER (the PostgreSQL default; Manual §8.3).
Downgrade: fully reversible. Schema ``app`` belongs to the bootstrap and is not dropped.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "000_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# The schema must already exist, owned by the migrator, which must be the role
# running this migration (so it will own every function created below).
VERIFY_APP_SCHEMA_SQL = """
DO $verify_app$
DECLARE
    owner_name text;
BEGIN
    SELECT pg_get_userbyid(nspowner) INTO owner_name FROM pg_namespace WHERE nspname = 'app';
    IF owner_name IS NULL THEN
        RAISE EXCEPTION 'schema app does not exist; run scripts/db_bootstrap.sql first'
            USING ERRCODE = '3F000';
    END IF;
    IF owner_name <> 'dinsii_migrator' OR current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'schema app must be owned by dinsii_migrator and migrated as '
                        'dinsii_migrator (owner %, current user %)', owner_name, current_user
            USING ERRCODE = '42501';
    END IF;
END
$verify_app$
"""


def upgrade() -> None:
    op.execute(VERIFY_APP_SCHEMA_SQL)

    # Default privilege cleanup: functions created by the migrator from now on
    # are not executable by PUBLIC. Execution is granted explicitly in 003.
    op.execute("ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC")

    # Blueprint §10.6 convention. Timestamps are timestamptz (UTC instants).
    op.execute(
        """
        CREATE FUNCTION app.set_updated_at() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER
        AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$
        """
    )

    # Manual §8.3. Reads the transaction-local request context set by the API
    # with set_config('app.user_id', :uid, true). Missing or empty -> NULL,
    # so every policy written against it fails closed.
    op.execute(
        """
        CREATE FUNCTION app.current_user_id() RETURNS uuid
        LANGUAGE sql STABLE SECURITY INVOKER
        AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$
        """
    )

    op.execute("REVOKE ALL ON FUNCTION app.set_updated_at() FROM PUBLIC")
    op.execute("REVOKE ALL ON FUNCTION app.current_user_id() FROM PUBLIC")


def downgrade() -> None:
    op.execute("DROP FUNCTION IF EXISTS app.current_user_id()")
    op.execute("DROP FUNCTION IF EXISTS app.set_updated_at()")
    op.execute("ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC")
