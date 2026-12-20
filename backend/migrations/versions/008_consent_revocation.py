"""Atomic withdrawal for synthetic MVP. Downgrade never restores access.

Any withdrawal revokes access. A later recorded grant of the same kind on a
published effective document can supersede history, but cannot activate a child.
Required kinds remain a separate policy decision. Upgrade takes write locks and
permanently demotes inconsistent active rows, including those without consent.
"""

from alembic import op

revision = "008_consent_revocation"
down_revision = "007_learning"
branch_labels = None
depends_on = None

REQUIRE_MIGRATOR_SQL = """
DO $guard$
BEGIN
    IF current_user <> 'dinsii_migrator' THEN
        RAISE EXCEPTION 'migration 008_consent_revocation must run as dinsii_migrator (%)',
            current_user USING ERRCODE = '42501';
    END IF;
END
$guard$
"""

# Use only document metadata. Missing metadata must never hide a withdrawal.
ELIGIBLE = """
CREATE FUNCTION app.consent_eligible(child uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
    WITH history AS (
        SELECT c.given_at, c.withdrawn_at, d.kind, d.status, d.effective_from
        FROM public.consents c
        LEFT JOIN public.consent_documents d ON d.id = c.consent_document_id
        WHERE c.student_id = child
    ), valid AS (
        SELECT kind, given_at FROM history
        WHERE withdrawn_at IS NULL AND status = 'published'
          AND effective_from <= given_at AND given_at <= statement_timestamp()
    )
    SELECT EXISTS (SELECT FROM valid)
       AND NOT EXISTS (
           SELECT FROM history h WHERE h.withdrawn_at IS NOT NULL
           AND NOT EXISTS (
               SELECT FROM valid v WHERE v.kind = h.kind AND v.given_at > h.withdrawn_at
           )
       )
$$
"""

GUARD = """
CREATE FUNCTION app.guard_activation() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT app.consent_eligible(NEW.id) THEN
        RAISE EXCEPTION 'student consent required' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$
"""

# Write even for a pending row. This serializes a concurrent activation and
# forces a stale repeatable-read writer to retry instead of seeing old grants.
REVOKE = """
CREATE FUNCTION app.revoke_student_access() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.withdrawn_at IS NOT NULL THEN
        IF NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at THEN
            RAISE EXCEPTION 'withdrawal history is immutable' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.withdrawn_at IS NOT NULL THEN
        UPDATE public.students
        SET status = CASE WHEN status = 'active' THEN 'pending_consent' ELSE status END
        WHERE id = NEW.student_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'student unavailable' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END
$$
"""

COLUMNS = "(id, kind, status, effective_from)"


def upgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("LOCK TABLE public.consents, public.students IN SHARE ROW EXCLUSIVE MODE")
    op.execute(f"GRANT SELECT {COLUMNS} ON public.consent_documents TO dinsii_system")
    op.execute(
        "CREATE POLICY consent_metadata ON public.consent_documents "
        "FOR SELECT TO dinsii_system USING (true)"
    )
    for sql, signature in (
        (ELIGIBLE, "consent_eligible(uuid)"),
        (GUARD, "guard_activation()"),
        (REVOKE, "revoke_student_access()"),
    ):
        op.execute(sql)
        op.execute(f"REVOKE ALL ON FUNCTION app.{signature} FROM PUBLIC, dinsii_api, dinsii_system")
    op.execute("GRANT EXECUTE ON FUNCTION app.consent_eligible(uuid) TO dinsii_system")
    op.execute(
        "CREATE TRIGGER guard_activation BEFORE INSERT OR UPDATE OF status ON public.students "
        "FOR EACH ROW WHEN (NEW.status = 'active') EXECUTE FUNCTION app.guard_activation()"
    )
    op.execute(
        "CREATE TRIGGER revoke_student_access AFTER INSERT OR UPDATE OF withdrawn_at "
        "ON public.consents FOR EACH ROW EXECUTE FUNCTION app.revoke_student_access()"
    )

    # FORCE RLS remains on. These owner-only policies exist inside this transaction only.
    for table in ("students", "consents", "consent_documents"):
        op.execute(
            f"CREATE POLICY repair_read ON public.{table} FOR SELECT "
            "TO dinsii_migrator USING (true)"
        )
    op.execute(
        "CREATE POLICY repair_status ON public.students FOR UPDATE TO dinsii_migrator "
        "USING (status = 'active') WITH CHECK (status = 'pending_consent')"
    )
    op.execute(
        "UPDATE public.students SET status = 'pending_consent' "
        "WHERE status = 'active' AND NOT app.consent_eligible(id)"
    )
    op.execute("DROP POLICY repair_status ON public.students")
    for table in ("students", "consents", "consent_documents"):
        op.execute(f"DROP POLICY repair_read ON public.{table}")


def downgrade() -> None:
    op.execute(REQUIRE_MIGRATOR_SQL)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("DROP TRIGGER revoke_student_access ON public.consents")
    op.execute("DROP TRIGGER guard_activation ON public.students")
    op.execute("DROP FUNCTION app.revoke_student_access()")
    op.execute("DROP FUNCTION app.guard_activation()")
    op.execute("DROP FUNCTION app.consent_eligible(uuid)")
    op.execute("DROP POLICY consent_metadata ON public.consent_documents")
    op.execute(f"REVOKE SELECT {COLUMNS} ON public.consent_documents FROM dinsii_system")
