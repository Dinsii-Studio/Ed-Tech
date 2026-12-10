"""002 platform: audit, idempotency, configuration, epoch, activity log, login counters.

Revision ID: 002_platform
Revises: 001_identity

Sources
-------
* Manual §8.4 SQL, verbatim: config_epoch (one row; R-4, no config_epoch_seq),
  idempotency_keys (with status; Review 11), activity_log (partitioned by month
  from day one; R-8), login_attempts (UNLOGGED; Review 1 and 13).
* Blueprint §10.6 SQL: audit_log, config_items, config_versions (without the
  sequence, per Manual §8.4).
* Manual Day 4: partitions December 2026 to June 2027 are created through one
  helper function that also enables and forces RLS on each partition.

Not done here, on purpose
-------------------------
* Config seed values (Manual Day 4 step 4). config_versions.created_by is
  NOT NULL REFERENCES profiles(id), and a profile needs a Supabase Auth user,
  which Alembic must not create (Blueprint §11.5). Seeding moves to a script
  that runs after a staff profile exists. See docs/db/INITIAL_AUDIT.md S5.
* A partition job. Inserting into a month without a partition fails loudly;
  the job is a January task (Manual §6.6).

Downgrade: DROPS ALL PLATFORM TABLES AND THEIR DATA. Safe only on disposable
databases.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "002_platform"
down_revision: str | None = "001_identity"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ACTIVITY_LOG_MONTHS = (
    "2026-12-01",
    "2027-01-01",
    "2027-02-01",
    "2027-03-01",
    "2027-04-01",
    "2027-05-01",
    "2027-06-01",
)


# Migrations run only as dinsii_migrator, which owns schema app and every object
# created here (migrations/env.py checks this too; this copy also covers SQL
# rendered with --sql and run by hand).
REQUIRE_MIGRATOR_SQL = """
DO $require_migrator$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 002_platform must run as dinsii_migrator (current user %)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$require_migrator$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    # --- Append-only audit trail (Blueprint §10.6) ---------------------------
    op.execute(
        """
        CREATE TABLE audit_log (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          actor_id uuid, actor_role text, organization_id uuid,
          action text NOT NULL, entity_type text NOT NULL, entity_id text,
          old_values jsonb, new_values jsonb, reason text,
          request_id text, ip inet,
          occurred_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX audit_entity ON audit_log (entity_type, entity_id)")
    op.execute("CREATE INDEX audit_actor ON audit_log (actor_id, occurred_at DESC)")

    # --- Idempotency with an in-progress state (Manual §8.4) -----------------
    op.execute(
        """
        CREATE TABLE idempotency_keys (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL, route text NOT NULL, key uuid NOT NULL,
          request_hash bytea NOT NULL,
          status text NOT NULL DEFAULT 'processing'
                 CHECK (status IN ('processing','done','failed')),
          response_status int, response_body jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          expires_at timestamptz NOT NULL,
          UNIQUE (user_id, route, key)
        )
        """
    )
    op.execute("CREATE INDEX idempotency_expires ON idempotency_keys (expires_at)")

    # --- Configuration versioning (Blueprint §10.6) ---------------------------
    op.execute(
        """
        CREATE TABLE config_items (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          key text NOT NULL,
          scope text NOT NULL CHECK (scope IN ('global','organization')),
          organization_id uuid REFERENCES organizations(id),
          value_type text NOT NULL,
          overridable boolean NOT NULL DEFAULT false,
          description text,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CHECK ((scope = 'global' AND organization_id IS NULL)
              OR (scope = 'organization' AND organization_id IS NOT NULL))
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX config_items_key_scope ON config_items "
        "(key, COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid))"
    )
    op.execute(
        "CREATE TRIGGER config_items_set_updated_at BEFORE UPDATE ON config_items "
        "FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()"
    )
    op.execute(
        """
        CREATE TABLE config_versions (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          config_item_id uuid NOT NULL REFERENCES config_items(id),
          version_no int NOT NULL,
          value jsonb NOT NULL,
          status text NOT NULL CHECK (status IN
            ('draft','in_review','approved','scheduled','active','superseded','archived',
             'rejected')),
          effective_from timestamptz,
          previous_version_id uuid REFERENCES config_versions(id),
          change_reason text NOT NULL CHECK (length(change_reason) BETWEEN 5 AND 500),
          is_emergency boolean NOT NULL DEFAULT false,
          created_by uuid NOT NULL REFERENCES profiles(id),
          approved_by uuid REFERENCES profiles(id), approved_at timestamptz,
          published_by uuid REFERENCES profiles(id), published_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (config_item_id, version_no),
          CHECK (approved_by IS NULL OR approved_by <> created_by OR is_emergency)
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX one_active_config ON config_versions (config_item_id) "
        "WHERE status = 'active'"
    )

    # --- One-row epoch (Manual §8.4, R-4). Transactional, unlike a sequence. --
    op.execute(
        """
        CREATE TABLE config_epoch (
          id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          epoch bigint NOT NULL DEFAULT 0
        )
        """
    )
    op.execute("INSERT INTO config_epoch (id, epoch) VALUES (1, 0)")

    # --- Activity log, partitioned from day one (Manual §8.4, R-8) -----------
    op.execute(
        """
        CREATE TABLE activity_log (
          id uuid NOT NULL DEFAULT gen_random_uuid(),
          student_id uuid NOT NULL REFERENCES students(id),
          event_type text NOT NULL, ref_type text, ref_id text,
          payload jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(payload) < 4096),
          occurred_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (id, occurred_at)
        ) PARTITION BY RANGE (occurred_at)
        """
    )
    op.execute(
        "CREATE INDEX activity_log_student_time ON activity_log (student_id, occurred_at DESC)"
    )

    # One helper creates each monthly partition and enables + forces RLS on it,
    # because partitions are separate relations (Manual §8.7). Nothing is
    # granted on partitions: access goes through the parent only.
    # Executable only by its owner (the migrator); not granted to any app role.
    op.execute(
        """
        CREATE FUNCTION app.create_activity_log_partition(month_start date) RETURNS text
        LANGUAGE plpgsql SECURITY INVOKER
        AS $$
        DECLARE
          first_day date := date_trunc('month', month_start)::date;
          part_name text := format('activity_log_%s', to_char(first_day, 'YYYY_MM'));
        BEGIN
          EXECUTE format(
            'CREATE TABLE IF NOT EXISTS public.%I PARTITION OF public.activity_log '
            'FOR VALUES FROM (%L) TO (%L)',
            part_name,
            first_day::timestamp AT TIME ZONE 'UTC',
            (first_day + interval '1 month') AT TIME ZONE 'UTC');
          EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', part_name);
          EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', part_name);
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', part_name);
          RETURN part_name;
        END
        $$
        """
    )
    op.execute("REVOKE ALL ON FUNCTION app.create_activity_log_partition(date) FROM PUBLIC")
    for month in ACTIVITY_LOG_MONTHS:
        op.execute(f"SELECT app.create_activity_log_partition(DATE '{month}')")

    # --- DB-backed login counters (Manual §8.4; Review 1 and 13) -------------
    # Unlogged: losing it in a crash only resets counters.
    op.execute(
        """
        CREATE UNLOGGED TABLE login_attempts (
          bucket text NOT NULL, window_start timestamptz NOT NULL,
          attempts int NOT NULL DEFAULT 0, locked_until timestamptz,
          PRIMARY KEY (bucket, window_start)
        )
        """
    )


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute("DROP TABLE IF EXISTS login_attempts")
    op.execute("DROP TABLE IF EXISTS activity_log")  # drops every partition
    op.execute("DROP FUNCTION IF EXISTS app.create_activity_log_partition(date)")
    op.execute("DROP TABLE IF EXISTS config_epoch")
    op.execute("DROP TABLE IF EXISTS config_versions")
    op.execute("DROP TABLE IF EXISTS config_items")
    op.execute("DROP TABLE IF EXISTS idempotency_keys")
    op.execute("DROP TABLE IF EXISTS audit_log")
