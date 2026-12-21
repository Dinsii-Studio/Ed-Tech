"""Synthetic demo data for a local or demo database (scripts/seed_demo.py).

Creates, only where missing (safe to run again):

* reference data the importer and students need, published: board CBSE,
  grades 1-10, language en, subject English;
* one institute organization, "Demo School (synthetic)" (slug demo-school);
* N clearly fake students in it ("Demo Student 01", username demo_student_01),
  grade 8, CBSE, English. No login (students.user_id stays NULL), no guardian,
  no date of birth, no contact data. Status stays the default pending_consent:
  no consent exists for them, so they are not shown as active learners.

One transaction as dinsii_api for a super_admin --actor:

* reference rows are written as dinsii_api under the CMS staff policies (a
  publisher may write 'published'), exactly as the CMS would;
* the organization, the students and the audit rows go through dinsii_system,
  the only role with those write grants (the organization insert is limited by
  migration 006 to type 'institute' and a super_admin caller);
* every created row gets one audit_log row (request_id seed:<uuid>).

An existing row is never changed. A reference row that exists but is not
published is reported, not published behind anyone's back.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.roles import system_role
from app.db.session import Database, RequestContext
from app.domain.curriculum.mvp import GRADES, SUBJECT

DEMO_ORG_SLUG = "demo-school"
DEMO_ORG_NAME = "Demo School (synthetic)"
DEFAULT_STUDENTS = 12
MAX_STUDENTS = 99
REASON = "synthetic demo seed (scripts/seed_demo.py)"


@dataclass(frozen=True)
class _Lookup:
    kind: str  # entity_type in the audit log
    table: str
    key_column: str
    key: object
    columns: dict[str, object]


REFERENCE: tuple[_Lookup, ...] = (
    _Lookup(
        "board",
        "boards",
        "code",
        "CBSE",
        {"name_en": "Central Board of Secondary Education"},
    ),
    *(_Lookup("grade", "grades", "number", n, {"label": f"Class {n}"}) for n in GRADES),
    _Lookup(
        "language",
        "languages",
        "code",
        "en",
        {"name": "English", "script": "Latin", "available": True},
    ),
    _Lookup("subject", "subjects", "code", SUBJECT, {"name_en": "English"}),
)

ORG_SQL = text("SELECT id FROM organizations WHERE slug = :slug")
INSERT_ORG_SQL = text(
    "INSERT INTO organizations (name, slug, type) VALUES (:name, :slug, 'institute') RETURNING id"
)
EXISTING_STUDENTS_SQL = text(
    "SELECT lower(username) AS username FROM students "
    "WHERE organization_id = :org AND deleted_at IS NULL"
)
INSERT_STUDENT_SQL = text(
    """
    INSERT INTO students (organization_id, username, display_name, grade_id, board_id,
                          language_id, referral_source)
    VALUES (:org, :username, :display_name, :grade_id, :board_id, :language_id, 'synthetic-demo')
    RETURNING id
    """
)
INSERT_AUDIT_SQL = text(
    """
    INSERT INTO audit_log (actor_id, actor_role, organization_id, action, entity_type,
                           entity_id, new_values, reason, request_id)
    VALUES (:actor_id, 'super_admin', :organization_id, :action, :entity_type, :entity_id,
            CAST(:new_values AS jsonb), :reason, :request_id)
    """
)


class SeedRefusedError(Exception):
    """Nothing was written."""


class _DryRunRollback(Exception):
    pass


@dataclass
class SeedSummary:
    reference: list[tuple[str, str, str]] = field(default_factory=list)  # (kind, key, outcome)
    organization: str = ""
    students_created: int = 0
    students_existing: int = 0
    warnings: list[str] = field(default_factory=list)
    audit_rows: int = 0
    dry_run: bool = False
    request_id: str = ""


def student_identity(n: int) -> tuple[str, str]:
    """(username, display_name) for demo student n: obviously synthetic, no personal data."""
    return f"demo_student_{n:02d}", f"Demo Student {n:02d}"


async def run_seed(
    database: Database,
    actor_id: UUID,
    *,
    students: int = DEFAULT_STUDENTS,
    dry_run: bool,
) -> SeedSummary:
    if not 0 <= students <= MAX_STUDENTS:
        raise SeedRefusedError(f"--students must be 0 to {MAX_STUDENTS}")
    summary = SeedSummary(dry_run=dry_run, request_id=f"seed:{uuid4()}")
    try:
        async with database.request(actor_id) as ctx:
            if not (ctx.profile_exists and ctx.has_role("super_admin")):
                raise SeedRefusedError("the --actor user must be an active super_admin")
            session = ctx.session
            audit: list[dict[str, object]] = []

            ids: dict[str, UUID] = {}
            for lookup in REFERENCE:
                reference_id = await _ensure_reference(session, lookup, actor_id, summary, audit)
                if lookup.kind != "grade" or lookup.key == 8:
                    ids[lookup.kind] = reference_id

            async with system_role(session):
                org_id = (
                    await session.execute(ORG_SQL, {"slug": DEMO_ORG_SLUG})
                ).scalar_one_or_none()
                if org_id is None:
                    org_id = (
                        await session.execute(
                            INSERT_ORG_SQL, {"name": DEMO_ORG_NAME, "slug": DEMO_ORG_SLUG}
                        )
                    ).scalar_one()
                    summary.organization = f"{DEMO_ORG_NAME}: created"
                    audit.append(
                        _audit(
                            "organization.create",
                            "organization",
                            org_id,
                            {"slug": DEMO_ORG_SLUG, "type": "institute", "synthetic": True},
                        )
                    )
                else:
                    summary.organization = f"{DEMO_ORG_NAME}: already exists"

                existing = set(
                    (await session.execute(EXISTING_STUDENTS_SQL, {"org": org_id})).scalars()
                )
                for n in range(1, students + 1):
                    username, display_name = student_identity(n)
                    if username in existing:
                        summary.students_existing += 1
                        continue
                    student_id = (
                        await session.execute(
                            INSERT_STUDENT_SQL,
                            {
                                "org": org_id,
                                "username": username,
                                "display_name": display_name,
                                "grade_id": ids["grade"],
                                "board_id": ids["board"],
                                "language_id": ids["language"],
                            },
                        )
                    ).scalar_one()
                    summary.students_created += 1
                    audit.append(
                        _audit(
                            "student.create",
                            "student",
                            student_id,
                            {"username": username, "synthetic": True},
                            org=org_id,
                        )
                    )

                for row in audit:
                    await session.execute(
                        INSERT_AUDIT_SQL,
                        {
                            "actor_id": actor_id,
                            "organization_id": row.pop("org", None) or _platform_org(ctx),
                            "reason": REASON,
                            "request_id": summary.request_id,
                            **row,
                        },
                    )
                summary.audit_rows = len(audit)
            if dry_run:
                raise _DryRunRollback
    except _DryRunRollback:
        pass
    return summary


def _platform_org(ctx: RequestContext) -> UUID | None:
    """The organization of the actor's super_admin grant (the platform organization)."""
    for grant in ctx.roles:
        if grant.role == "super_admin":
            return grant.organization_id
    return None


def _audit(
    action: str,
    entity_type: str,
    entity_id: UUID,
    values: dict[str, object],
    *,
    org: UUID | None = None,
) -> dict[str, object]:
    return {
        "action": action,
        "entity_type": entity_type,
        "entity_id": str(entity_id),
        "new_values": json.dumps(values),
        "org": org,
    }


async def _ensure_reference(
    session: AsyncSession,
    lookup: _Lookup,
    actor_id: UUID,
    summary: SeedSummary,
    audit: list[dict[str, object]],
) -> UUID:
    # Table and column names are constants above, never input.
    found = (
        (
            await session.execute(
                text(f"SELECT id, status FROM {lookup.table} WHERE {lookup.key_column} = :key"),
                {"key": lookup.key},
            )
        )
        .mappings()
        .first()
    )
    if found is not None:
        outcome = "already exists" + (
            "" if found["status"] == "published" else f" ({found['status']})"
        )
        summary.reference.append((lookup.kind, str(lookup.key), outcome))
        if found["status"] != "published":
            summary.warnings.append(
                f"{lookup.kind} {lookup.key} is {found['status']}, not published; "
                "learners will not see it until a publisher publishes it"
            )
        return UUID(str(found["id"]))

    columns = [lookup.key_column, *lookup.columns, "status", "created_by", "updated_by"]
    params: dict[str, object] = {
        "key": lookup.key,
        **{f"c_{name}": value for name, value in lookup.columns.items()},
        "actor": actor_id,
    }
    values = [":key", *(f":c_{name}" for name in lookup.columns), "'published'", ":actor", ":actor"]
    new_id = (
        await session.execute(
            text(
                f"INSERT INTO {lookup.table} ({', '.join(columns)}) "
                f"VALUES ({', '.join(values)}) RETURNING id"
            ),
            params,
        )
    ).scalar_one()
    summary.reference.append((lookup.kind, str(lookup.key), "created (published)"))
    audit.append(
        _audit(
            f"{lookup.kind}.create",
            lookup.kind,
            new_id,
            {lookup.key_column: lookup.key, "status": "published", "synthetic_seed": True},
        )
    )
    return UUID(str(new_id))


def format_summary(summary: SeedSummary) -> str:
    lines = [
        "DRY RUN (rolled back, nothing written)" if summary.dry_run else "SEEDED (committed)",
    ]
    lines += [f"  {kind} {key}: {outcome}" for kind, key, outcome in summary.reference]
    lines.append(f"  organization {summary.organization}")
    lines.append(
        f"  synthetic students: {summary.students_created} created, "
        f"{summary.students_existing} already present"
    )
    lines += [f"  warning: {w}" for w in summary.warnings]
    lines.append(f"Audit rows: {summary.audit_rows} (request_id {summary.request_id})")
    return "\n".join(lines)
