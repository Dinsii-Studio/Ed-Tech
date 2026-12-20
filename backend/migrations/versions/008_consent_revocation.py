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
        SELECT c.event_no, c.given_at, c.withdrawn_at, d.kind, d.status, d.effective_from
        FROM public.consents c
        LEFT JOIN public.consent_documents d ON d.id = c.consent_document_id
        WHERE c.student_id = child
    ), valid AS (
        SELECT kind, event_no FROM history
        WHERE withdrawn_at IS NULL AND status = 'published'
          AND effective_from <= given_at AND given_at <= clock_timestamp()
    )
    SELECT EXISTS (SELECT FROM valid)
       AND NOT EXISTS (
           SELECT FROM history h WHERE h.withdrawn_at IS NOT NULL
           AND NOT EXISTS (
               SELECT FROM valid v WHERE v.kind = h.kind AND v.event_no > h.event_no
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

# event_no orders the latest transition. Preserve the original grant position
# separately when the row is withdrawn. Never infer pre-008 order from dates.
# Check document time after waiting for locks, never use it to order renewals.
# Lock first, then use a separate volatile query for a fresh READ COMMITTED
# snapshot. Each successful mutation also writes the parent row (below), so a
# stale REPEATABLE READ or SERIALIZABLE writer must retry.
ORDER_EVENT = """
CREATE FUNCTION app.order_consent_event() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.withdrawn_at IS NOT DISTINCT FROM NEW.withdrawn_at THEN
            RETURN NEW;
        END IF;
        IF OLD.withdrawn_at IS NOT NULL THEN
            RAISE EXCEPTION 'withdrawal history is immutable' USING ERRCODE = '23514';
        END IF;
    END IF;
    PERFORM 1 FROM public.students WHERE id = NEW.student_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'student unavailable' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(max(event_no), 0) + 1 INTO NEW.event_no
    FROM public.consents WHERE student_id = NEW.student_id;
    IF TG_OP = 'INSERT' THEN
        NEW.given_at := clock_timestamp();
        NEW.grant_event_no := CASE WHEN NEW.withdrawn_at IS NULL THEN NEW.event_no END;
    END IF;
    IF NEW.withdrawn_at IS NOT NULL THEN
        NEW.withdrawn_at := clock_timestamp();
    END IF;
    RETURN NEW;
END
$$
"""

# AFTER avoids changing student status on INSERT ... ON CONFLICT DO NOTHING.
REVOKE = """
CREATE FUNCTION app.revoke_student_access() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.event_no = OLD.event_no THEN
        RETURN NEW;
    END IF;
    UPDATE public.students
    SET status = CASE WHEN NEW.withdrawn_at IS NOT NULL AND status = 'active'
                      THEN 'pending_consent' ELSE status END
    WHERE id = NEW.student_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'student unavailable' USING ERRCODE = '23514';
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
    # No pre-008 timestamp proves relative order. All old events tie at zero.
    op.execute("ALTER TABLE public.consents ADD COLUMN event_no bigint NOT NULL DEFAULT 0")
    op.execute("ALTER TABLE public.consents ADD COLUMN grant_event_no bigint")
    op.execute(f"GRANT SELECT {COLUMNS} ON public.consent_documents TO dinsii_system")
    op.execute(
        "CREATE POLICY consent_metadata ON public.consent_documents "
        "FOR SELECT TO dinsii_system USING (true)"
    )
    for sql, signature in (
        (ELIGIBLE, "consent_eligible(uuid)"),
        (GUARD, "guard_activation()"),
        (ORDER_EVENT, "order_consent_event()"),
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
        "CREATE TRIGGER order_consent_event BEFORE INSERT OR UPDATE OF withdrawn_at "
        "ON public.consents FOR EACH ROW EXECUTE FUNCTION app.order_consent_event()"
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
    op.execute("DROP TRIGGER order_consent_event ON public.consents")
    op.execute("DROP FUNCTION app.order_consent_event()")
    op.execute("ALTER TABLE public.consents DROP COLUMN grant_event_no")
    op.execute("ALTER TABLE public.consents DROP COLUMN event_no")
    op.execute("DROP TRIGGER guard_activation ON public.students")
    op.execute("DROP FUNCTION app.revoke_student_access()")
    op.execute("DROP FUNCTION app.guard_activation()")
    op.execute("DROP FUNCTION app.consent_eligible(uuid)")
    op.execute("DROP POLICY consent_metadata ON public.consent_documents")
    op.execute(f"REVOKE SELECT {COLUMNS} ON public.consent_documents FROM dinsii_system")
