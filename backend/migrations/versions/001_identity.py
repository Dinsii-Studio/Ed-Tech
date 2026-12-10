"""001 identity: tenancy, people, roles, academic lookups, children, consent.

Revision ID: 001_identity
Revises: 000_baseline

Sources
-------
* Blueprint §10.6 SQL, used verbatim (Manual §8.4) for: organizations, profiles,
  user_roles, students, parent_student_links, invitations, consents.
* Manual §8.4 changes: students WITH (fillfactor = 80); index
  (organization_id, grade_id, xp_total DESC) instead of (xp_total DESC);
  boards, grades and languages are created before students.
* Blueprint §10.5 for boards, grades, languages and consent_documents, which
  have no §10.6 SQL. For these, the §10.5 legend adds id, created_at,
  updated_at, and (CMS-managed) status, created_by, updated_by, with status in
  the five content states of §10.1. Every inferred detail is listed in
  docs/db/schema-notes.md.

Index note: where §10.5 asks for an index that is the leading part of a
unique constraint or of another index created here, no duplicate is created
(for example user_roles idx user_id is served by UNIQUE (user_id, role,
organization_id)).

Identity anchor (Supabase constraint, docs/db/identity-anchor.md): the
Blueprint's ``profiles.id REFERENCES auth.users(id)`` cannot be created by a
custom role on Supabase. profiles.id therefore references
``identity_anchor.auth_users(id)``, an administrator-owned table created by
scripts/db_bootstrap.sql that itself references auth.users(id) ON DELETE
RESTRICT. Integrity is the same end to end; no Dinsii role touches auth.

RLS is enabled and forced, and grants are made, in 003_rls.

Downgrade: DROPS ALL IDENTITY TABLES AND THEIR DATA. Safe only on disposable
databases.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "001_identity"
down_revision: str | None = "000_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONTENT_STATUS_CHECK = "status IN ('draft','in_review','approved','published','archived')"

TABLES_WITH_UPDATED_AT = (
    "organizations",
    "profiles",
    "boards",
    "grades",
    "languages",
    "students",
    "parent_student_links",
    "consent_documents",
)


# The anchor must exist, belong to the administrator (never to a Dinsii role),
# reference auth.users ON DELETE RESTRICT, and be referenceable by the migrator.
# auth.users is matched through the catalogs: the migrator has no USAGE on
# schema auth, so even to_regclass('auth.users') is denied to it (by design).
VERIFY_IDENTITY_ANCHOR_SQL = """
DO $verify_anchor$
BEGIN
    IF to_regclass('identity_anchor.auth_users') IS NULL THEN
        RAISE EXCEPTION 'identity_anchor.auth_users does not exist; '
                        'run scripts/db_bootstrap.sql first' USING ERRCODE = '42P01';
    END IF;
    IF pg_get_userbyid((SELECT relowner FROM pg_class
                        WHERE oid = 'identity_anchor.auth_users'::regclass))
       IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system') THEN
        RAISE EXCEPTION 'identity_anchor.auth_users must be owned by the administrator, '
                        'not by a dinsii role' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint c
        WHERE c.conrelid = 'identity_anchor.auth_users'::regclass AND c.contype = 'f'
          AND c.confdeltype = 'r'
          AND c.confrelid = (SELECT r.oid FROM pg_class r
                             JOIN pg_namespace n ON n.oid = r.relnamespace
                             WHERE n.nspname = 'auth' AND r.relname = 'users')
    ) THEN
        RAISE EXCEPTION 'identity_anchor.auth_users must reference auth.users '
                        'ON DELETE RESTRICT' USING ERRCODE = '42830';
    END IF;
    IF NOT has_table_privilege('identity_anchor.auth_users', 'REFERENCES') THEN
        RAISE EXCEPTION 'the migrator lacks REFERENCES on identity_anchor.auth_users'
            USING ERRCODE = '42501';
    END IF;
END
$verify_anchor$
"""


# Migrations run only as dinsii_migrator, which owns schema app and every object
# created here (migrations/env.py checks this too; this copy also covers SQL
# rendered with --sql and run by hand).
REQUIRE_MIGRATOR_SQL = """
DO $require_migrator$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 001_identity must run as dinsii_migrator (current user %)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$require_migrator$
"""


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute(VERIFY_IDENTITY_ANCHOR_SQL)

    # --- Tenant root (Blueprint §10.6) ---------------------------------------
    op.execute(
        """
        CREATE TABLE organizations (
          id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          name       text NOT NULL,
          slug       text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
          type       text NOT NULL CHECK (type IN ('platform','institute')),
          status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX organizations_one_platform ON organizations ((type)) "
        "WHERE type = 'platform'"
    )

    # --- Person extending the Supabase Auth user (Blueprint §10.6; anchored) --
    op.execute(
        r"""
        CREATE TABLE profiles (
          id              uuid PRIMARY KEY
                          REFERENCES identity_anchor.auth_users(id) ON DELETE RESTRICT,
          full_name       text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120),
          mobile          text CHECK (mobile ~ '^\+[1-9][0-9]{7,14}$'),
          email           text,
          whatsapp_opt_in boolean NOT NULL DEFAULT false,
          status          text NOT NULL DEFAULT 'active'
                          CHECK (status IN ('active','suspended','deleted')),
          last_login_at   timestamptz,
          created_at      timestamptz NOT NULL DEFAULT now(),
          updated_at      timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX profiles_mobile_uq ON profiles (mobile) WHERE mobile IS NOT NULL"
    )
    op.execute(
        "CREATE UNIQUE INDEX profiles_email_uq ON profiles (lower(email)) WHERE email IS NOT NULL"
    )

    # --- Roles with organization scope (Blueprint §10.6) ---------------------
    op.execute(
        """
        CREATE TABLE user_roles (
          id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id         uuid NOT NULL REFERENCES profiles(id),
          role            text NOT NULL CHECK (role IN ('super_admin','org_admin','mentor',
                            'content_editor','content_publisher','parent','student')),
          organization_id uuid NOT NULL REFERENCES organizations(id),
          created_at      timestamptz NOT NULL DEFAULT now(),
          UNIQUE (user_id, role, organization_id)
        )
        """
    )

    # --- Academic lookups (Blueprint §10.5; created before students) ---------
    op.execute(
        f"""
        CREATE TABLE boards (
          id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          code       text NOT NULL UNIQUE,
          name_en    text NOT NULL,
          status     text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by uuid,
          updated_by uuid,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        f"""
        CREATE TABLE grades (
          id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          number     integer NOT NULL UNIQUE CHECK (number BETWEEN 1 AND 12),
          label      text NOT NULL,
          status     text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by uuid,
          updated_by uuid,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        f"""
        CREATE TABLE languages (
          id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          code       text NOT NULL UNIQUE,
          name       text NOT NULL,
          script     text,
          available  boolean NOT NULL DEFAULT false,
          status     text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by uuid,
          updated_by uuid,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )

    # --- The child (Blueprint §10.6 + Manual §8.4) ---------------------------
    op.execute(
        """
        CREATE TABLE students (
          id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          organization_id  uuid NOT NULL REFERENCES organizations(id),
          user_id          uuid UNIQUE REFERENCES profiles(id),
          username         text NOT NULL CHECK (username ~ '^[a-z0-9_]{4,24}$'),
          display_name     text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 40),
          grade_id         uuid NOT NULL REFERENCES grades(id),
          board_id         uuid NOT NULL REFERENCES boards(id),
          language_id      uuid NOT NULL REFERENCES languages(id),
          avatar_config    jsonb NOT NULL DEFAULT '{}'
                           CHECK (jsonb_typeof(avatar_config) = 'object'
                                  AND pg_column_size(avatar_config) < 2048),
          date_of_birth    date,
          status           text NOT NULL DEFAULT 'pending_consent'
                           CHECK (status IN ('pending_consent','active','suspended','deleted')),
          xp_total         bigint NOT NULL DEFAULT 0 CHECK (xp_total >= 0),
          diamonds         bigint NOT NULL DEFAULT 0 CHECK (diamonds >= 0),
          level            int    NOT NULL DEFAULT 1 CHECK (level >= 1),
          streak_days      int    NOT NULL DEFAULT 0 CHECK (streak_days >= 0),
          last_active_date date,
          referral_source  text,
          deleted_at       timestamptz,
          created_at       timestamptz NOT NULL DEFAULT now(),
          updated_at       timestamptz NOT NULL DEFAULT now()
        ) WITH (fillfactor = 80)
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX students_username_uq ON students (lower(username)) "
        "WHERE deleted_at IS NULL"
    )
    op.execute(
        "CREATE INDEX students_org_grade_xp ON students (organization_id, grade_id, xp_total DESC)"
    )

    # --- Guardian links (Blueprint §10.6) ------------------------------------
    op.execute(
        """
        CREATE TABLE parent_student_links (
          id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          parent_user_id uuid NOT NULL REFERENCES profiles(id),
          student_id     uuid NOT NULL REFERENCES students(id),
          relation       text NOT NULL CHECK (relation IN ('mother','father','guardian','other')),
          is_primary     boolean NOT NULL DEFAULT false,
          status         text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','active','revoked')),
          verified_at    timestamptz,
          created_at     timestamptz NOT NULL DEFAULT now(),
          updated_at     timestamptz NOT NULL DEFAULT now(),
          UNIQUE (parent_user_id, student_id)
        )
        """
    )
    op.execute(
        "CREATE UNIQUE INDEX one_primary_guardian ON parent_student_links (student_id) "
        "WHERE is_primary AND status = 'active'"
    )
    # Blueprint §10.5: idx student_id (the partial index above covers only some rows).
    op.execute("CREATE INDEX parent_student_links_student ON parent_student_links (student_id)")

    # --- One-time codes; only hashes stored (Blueprint §10.6) ----------------
    op.execute(
        """
        CREATE TABLE invitations (
          id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          type         text NOT NULL CHECK (type IN ('student_claim','second_guardian',
                         'guardian_for_student','staff')),
          student_id   uuid REFERENCES students(id),
          inviter_id   uuid NOT NULL REFERENCES profiles(id),
          target_hash  bytea,
          code_hash    bytea NOT NULL UNIQUE,
          expires_at   timestamptz NOT NULL,
          attempts     int NOT NULL DEFAULT 0,
          max_attempts int NOT NULL DEFAULT 5,
          used_at      timestamptz,
          status       text NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open','used','expired','revoked')),
          created_at   timestamptz NOT NULL DEFAULT now(),
          CHECK (attempts <= max_attempts)
        )
        """
    )
    # Blueprint §10.5: idx(student_id), idx(expires_at).
    op.execute("CREATE INDEX invitations_student ON invitations (student_id)")
    op.execute("CREATE INDEX invitations_expires ON invitations (expires_at)")

    # --- Versioned legal text (Blueprint §10.5) -------------------------------
    op.execute(
        f"""
        CREATE TABLE consent_documents (
          id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          kind           text NOT NULL,
          version        integer NOT NULL,
          language       text NOT NULL,
          body_ref       text NOT NULL,
          effective_from timestamptz NOT NULL,
          status         text NOT NULL DEFAULT 'draft' CHECK ({CONTENT_STATUS_CHECK}),
          created_by     uuid,
          updated_by     uuid,
          created_at     timestamptz NOT NULL DEFAULT now(),
          updated_at     timestamptz NOT NULL DEFAULT now(),
          UNIQUE (kind, version, language)
        )
        """
    )

    # --- Consent per child per document version (Blueprint §10.6) ------------
    op.execute(
        """
        CREATE TABLE consents (
          id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          student_id           uuid NOT NULL REFERENCES students(id),
          consent_document_id  uuid NOT NULL REFERENCES consent_documents(id),
          given_by             uuid NOT NULL REFERENCES profiles(id),
          verification_method  text NOT NULL CHECK (verification_method IN
                                 ('mobile_otp','digilocker_token','staff_verified',
                                  'other_approved')),
          evidence_ref         text,
          given_at             timestamptz NOT NULL DEFAULT now(),
          ip                   inet,
          withdrawn_at         timestamptz,
          UNIQUE (student_id, consent_document_id)
        )
        """
    )

    for table in TABLES_WITH_UPDATED_AT:
        op.execute(
            f"CREATE TRIGGER {table}_set_updated_at BEFORE UPDATE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()"
        )

    # Blueprint §10.4: "One seeded row (Dinsii platform) makes B2C rows
    # tenant-owned too". Inserted before 003 forces RLS.
    op.execute(
        "INSERT INTO organizations (name, slug, type) VALUES ('Dinsii', 'dinsii', 'platform')"
    )


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    for table in (
        "consents",
        "consent_documents",
        "invitations",
        "parent_student_links",
        "students",
        "languages",
        "grades",
        "boards",
        "user_roles",
        "profiles",
        "organizations",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table}")
