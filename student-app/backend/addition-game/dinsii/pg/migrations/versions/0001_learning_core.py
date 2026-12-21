"""Learning core: students, progress, attempt history, quarantine, attempt journal.

Phase 3a only. No accounts, schools, consent or audit tables (Phase 3b+).

Revision ID: 0001_learning_core
Revises:
Create Date: 2026-12-16
"""
from alembic import op

revision = "0001_learning_core"
down_revision = None
branch_labels = None
depends_on = None

NAN = "CAST('NaN' AS double precision)"

UPGRADE = [
    # Order of students, shared by active and quarantined profiles, so an
    # export lists them in the original file's order.
    "CREATE SEQUENCE student_order_seq AS bigint",

    """CREATE TABLE storage_meta (
        key   text PRIMARY KEY,
        value text NOT NULL
    )""",
    """INSERT INTO storage_meta (key, value) VALUES
        ('progress_schema_version', '1'),
        ('journal_version', '1'),
        ('top_key_order', '["version", "students"]')""",

    # One row per student key in the progress file (active or quarantined).
    """CREATE TABLE children (
        id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        legacy_student_id  text NOT NULL UNIQUE CHECK (legacy_student_id <> ''),
        seq                bigint NOT NULL UNIQUE DEFAULT nextval('student_order_seq'),
        status             text NOT NULL CHECK (status IN ('active', 'quarantined')),
        student_name       text,
        class_level        text,
        created_at         text,
        updated_at         text,
        key_order          text,
        extra              text,
        CONSTRAINT children_active_has_layout
            CHECK (status = 'quarantined' OR (key_order IS NOT NULL AND extra IS NOT NULL))
    )""",

    # Mastery stays double precision (never numeric/rounded); NaN and
    # Infinity are rejected explicitly ('NaN' >= 0 is TRUE in PostgreSQL).
    f"""CREATE TABLE learning_progress (
        child_id               bigint PRIMARY KEY REFERENCES children (id) ON DELETE RESTRICT,
        stage_index            integer NOT NULL CHECK (stage_index BETWEEN 0 AND 60),
        stage_progress         double precision NOT NULL
            CHECK (stage_progress <> {NAN} AND stage_progress >= 0 AND stage_progress <= 100),
        stage_progress_is_int  boolean NOT NULL,
        attempts_in_stage      bigint NOT NULL CHECK (attempts_in_stage >= 0),
        total_attempts         bigint NOT NULL CHECK (total_attempts >= 0),
        completed_stages       bigint NOT NULL CHECK (completed_stages BETWEEN 0 AND 60),
        CONSTRAINT learning_progress_int_kind
            CHECK (NOT stage_progress_is_int OR stage_progress = trunc(stage_progress))
    )""",

    # raw_json is TEXT, the exact JSON of the entry (valid or not).
    f"""CREATE TABLE attempt_history (
        id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        child_id          bigint NOT NULL REFERENCES children (id) ON DELETE RESTRICT,
        position          integer NOT NULL CHECK (position >= 0),
        raw_json          text NOT NULL,
        valid             boolean NOT NULL,
        attempt_id        text,
        stage_number      bigint,
        score             bigint,
        total_questions   bigint,
        accuracy_percent  double precision CHECK (accuracy_percent <> {NAN}),
        mastery_gained    double precision CHECK (mastery_gained <> {NAN}),
        completed_at      text,
        recorded_at       timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT attempt_history_position_key UNIQUE (child_id, position)
    )""",
    # Database-level exactly-once backstop: one history entry per attempt_id.
    """CREATE UNIQUE INDEX attempt_history_attempt_id_key
        ON attempt_history (attempt_id) WHERE attempt_id IS NOT NULL""",

    """CREATE TABLE quarantined_profiles (
        child_id        bigint PRIMARY KEY REFERENCES children (id) ON DELETE RESTRICT,
        raw_json        text NOT NULL,
        errors          text NOT NULL,
        quarantined_at  timestamptz NOT NULL DEFAULT now()
    )""",

    # Attempt journal (audit H3): rounds in play / waiting to be saved.
    """CREATE TABLE attempts (
        journal_seq  bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
        attempt_id   text PRIMARY KEY,
        student_id   text NOT NULL,
        save_status  text NOT NULL,
        record_json  text NOT NULL,
        updated_at   timestamptz NOT NULL DEFAULT now()
    )""",
    """CREATE TABLE attempt_quarantine (
        id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        attempt_id      text,
        record_json     text NOT NULL,
        reason          text NOT NULL,
        quarantined_at  timestamptz NOT NULL DEFAULT now()
    )""",

    # History and quarantined profiles are never rewritten or deleted.
    """CREATE FUNCTION dinsii_forbid_change() RETURNS trigger LANGUAGE plpgsql AS $fn$
    BEGIN
        RAISE EXCEPTION 'Dinsii: % rows are append-only and are never changed or deleted', TG_TABLE_NAME;
    END
    $fn$""",
    """CREATE TRIGGER attempt_history_append_only BEFORE UPDATE OR DELETE ON attempt_history
        FOR EACH ROW EXECUTE FUNCTION dinsii_forbid_change()""",
    """CREATE TRIGGER quarantined_profiles_keep BEFORE UPDATE OR DELETE ON quarantined_profiles
        FOR EACH ROW EXECUTE FUNCTION dinsii_forbid_change()""",
]

DOWNGRADE = [
    "DROP TABLE attempt_quarantine",
    "DROP TABLE attempts",
    "DROP TABLE quarantined_profiles",
    "DROP TABLE attempt_history",
    "DROP TABLE learning_progress",
    "DROP TABLE children",
    "DROP FUNCTION dinsii_forbid_change()",
    "DROP TABLE storage_meta",
    "DROP SEQUENCE student_order_seq",
]


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for statement in DOWNGRADE:
        op.execute(statement)
