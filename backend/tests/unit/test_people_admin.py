"""Staff and student lists (GET /cms/staff, /cms/students), staff provisioning and the demo seed.

No database: fake sessions answer the SQL and record the active role, so these
tests pin who may call what, which role each statement runs as, that no contact
field is ever selected, and that every student read is audited. The same rules
against real PostgreSQL are in tests/integration/test_people_admin.py.
"""

from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest

from app.db.session import RequestContext
from app.domain.cms import people
from app.domain.cms.service import CmsService
from app.domain.errors import ForbiddenError, ProfileRequiredError
from app.domain.identity import staff_provisioning as prov
from app.domain.platform import demo_seed as seed
from app.domain.policies import PROVISIONABLE_STAFF_ROLES, STAFF_ROLES, can_view_people
from app.schemas.cms import StaffMemberResponse, StudentSummaryResponse
from tests.unit.cms_fakes import ORG, FakeDatabase, FakeSession, Result

NOW = datetime(2026, 12, 10, tzinfo=UTC)
CONTACT_COLUMNS = ("email", "mobile", "date_of_birth", "username", "whatsapp", "avatar")


class MatchingSession(FakeSession):
    """Answers by the first registered SQL fragment found in the statement."""

    def __init__(self, answers: dict[str, Result], *, raise_on: str | None = None) -> None:
        super().__init__({})
        self.fragments = answers
        self.raise_on = raise_on

    async def execute(self, statement: Any, params: dict[str, Any] | None = None) -> Result:
        await super().execute(statement, params)
        sql = str(statement)
        if self.raise_on and self.raise_on in sql:
            from sqlalchemy.exc import IntegrityError

            raise IntegrityError(sql, params, Exception("fk violation"))
        for fragment, result in self.fragments.items():
            if fragment in sql:
                return result
        return Result()


# --- policies ---------------------------------------------------------------------


def test_only_super_admin_views_people() -> None:
    assert can_view_people(["super_admin"])
    for role in ("content_publisher", "content_editor", "org_admin", "mentor", "parent"):
        assert not can_view_people([role])


def test_provisionable_roles_are_exactly_the_cms_roles() -> None:
    assert PROVISIONABLE_STAFF_ROLES == {
        "super_admin",
        "content_publisher",
        "content_editor",
        "mentor",
    }
    assert "org_admin" not in PROVISIONABLE_STAFF_ROLES
    assert PROVISIONABLE_STAFF_ROLES <= STAFF_ROLES
    assert not {"parent", "student"} & STAFF_ROLES


# --- staff list -----------------------------------------------------------------------


@pytest.mark.parametrize("roles", [("content_publisher",), ("content_editor",), ("parent",)])
async def test_staff_list_is_forbidden_below_super_admin(roles: tuple[str, ...]) -> None:
    session = FakeSession({})
    with pytest.raises(ForbiddenError):
        await CmsService(FakeDatabase(session, roles)).list_staff(uuid4())  # type: ignore[arg-type]
    assert session.log == []


async def test_staff_list_needs_a_profile() -> None:
    session = FakeSession({})
    database = FakeDatabase(session, (), profile_exists=False)
    with pytest.raises(ProfileRequiredError):
        await CmsService(database).list_staff(uuid4())  # type: ignore[arg-type]


async def test_staff_list_reads_as_dinsii_system_and_never_selects_contacts() -> None:
    member = uuid4()
    session = FakeSession(
        {
            people.STAFF_SQL: Result(
                [
                    {
                        "id": member,
                        "full_name": "Synthetic Publisher",
                        "created_at": NOW,
                        "roles": ["content_publisher"],
                    }
                ]
            )
        }
    )
    result = await CmsService(FakeDatabase(session, ("super_admin",))).list_staff(uuid4())  # type: ignore[arg-type]
    assert result[0].id == member and result[0].roles == ("content_publisher",)
    staff_reads = [role for role, sql in session.log if sql == str(people.STAFF_SQL)]
    assert staff_reads == ["dinsii_system"]
    assert session.role == "dinsii_api"  # switched back
    select_list = str(people.STAFF_SQL).split("FROM")[0]
    assert not any(column in select_list for column in CONTACT_COLUMNS)


def test_staff_sql_lists_only_staff_roles() -> None:
    listed = set(re.findall(r"'([a-z_]+)'", str(people.STAFF_SQL)))
    assert STAFF_ROLES <= listed
    assert not {"parent", "student"} & listed


def test_staff_response_has_exactly_the_agreed_fields() -> None:
    assert set(StaffMemberResponse.model_fields) == {"id", "full_name", "roles", "created_at"}


# --- student list ---------------------------------------------------------------------


def _student_rows(count: int) -> list[dict[str, Any]]:
    return [
        {
            "id": uuid4(),
            "display_name": f"Demo Student {n:02d}",
            "board": "CBSE",
            "grade": 8,
            "status": "pending_consent",
            "created_at": NOW,
        }
        for n in range(1, count + 1)
    ]


@pytest.mark.parametrize("roles", [("content_publisher",), ("content_editor",), ("mentor",)])
async def test_student_list_is_forbidden_below_super_admin(roles: tuple[str, ...]) -> None:
    session = FakeSession({})
    with pytest.raises(ForbiddenError):
        await CmsService(FakeDatabase(session, roles)).list_students(uuid4())  # type: ignore[arg-type]
    assert session.log == []  # nothing read, nothing audited


async def test_student_list_reads_as_api_and_audits_every_read_as_system() -> None:
    rows = _student_rows(3)
    session = FakeSession({people.STUDENTS_SQL: Result(rows)})
    actor = uuid4()
    page = await CmsService(FakeDatabase(session, ("super_admin",))).list_students(  # type: ignore[arg-type]
        actor, limit=2, request_id="req-1"
    )
    assert [s.display_name for s in page.items] == ["Demo Student 01", "Demo Student 02"]
    assert page.next_cursor == rows[1]["id"]

    roles = {sql: role for role, sql in session.log}
    assert roles[str(people.STUDENTS_SQL)] == "dinsii_api"  # RLS policy from migration 006
    assert roles[str(people.INSERT_READ_AUDIT_SQL)] == "dinsii_system"
    audit = session.params[[sql for _, sql in session.log].index(str(people.INSERT_READ_AUDIT_SQL))]
    assert audit["actor_id"] == actor
    assert audit["request_id"] == "req-1"
    assert json.loads(audit["new_values"]) == {"count": 2, "after": None, "limit": 2}


async def test_student_list_last_page_has_no_cursor_and_is_still_audited() -> None:
    session = FakeSession({people.STUDENTS_SQL: Result([])})
    after = uuid4()
    page = await CmsService(FakeDatabase(session, ("super_admin",))).list_students(  # type: ignore[arg-type]
        uuid4(), after=after
    )
    assert page.items == () and page.next_cursor is None
    params = session.params[[sql for _, sql in session.log].index(str(people.STUDENTS_SQL))]
    assert params["after"] == str(after) and params["limit"] == 51
    assert str(people.INSERT_READ_AUDIT_SQL) in session.statements()


async def test_student_page_size_is_capped() -> None:
    session = FakeSession({people.STUDENTS_SQL: Result([])})
    await CmsService(FakeDatabase(session, ("super_admin",))).list_students(uuid4(), limit=10_000)  # type: ignore[arg-type]
    params = session.params[[sql for _, sql in session.log].index(str(people.STUDENTS_SQL))]
    assert params["limit"] == people.MAX_STUDENT_PAGE + 1


def test_student_sql_selects_only_minimal_fields() -> None:
    select_list = str(people.STUDENTS_SQL).split("FROM students")[0]
    assert not any(column in select_list for column in CONTACT_COLUMNS)
    assert set(StudentSummaryResponse.model_fields) == {
        "id",
        "display_name",
        "board",
        "grade",
        "status",
        "created_at",
    }


# --- staff provisioning --------------------------------------------------------------


@pytest.mark.parametrize("role", ["parent", "student", "org_admin", "MENTOR", "SUPER_ADMIN", ""])
def test_provisioning_refuses_any_other_role(role: str) -> None:
    with pytest.raises(prov.ProvisionRefusedError, match="not allowed"):
        prov.validate_request("Synthetic Name", role)


def test_provisioning_accepts_mentor() -> None:
    assert prov.validate_request("Synthetic Mentor", "mentor") == "Synthetic Mentor"


def test_provisioning_cleans_and_bounds_the_name() -> None:
    assert prov.validate_request("  Synthetic   Editor ", "content_editor") == "Synthetic Editor"
    for bad in ("", "   ", "x" * 121):
        with pytest.raises(prov.ProvisionRefusedError):
            prov.validate_request(bad, "content_editor")


def _prov_session(
    *, super_admin_exists: bool, target: dict[str, Any] | None, role_added: bool = True
) -> MatchingSession:
    return MatchingSession(
        {
            "SELECT EXISTS (SELECT 1 FROM user_roles": Result(scalar=super_admin_exists),
            "WHERE type = 'platform'": Result(scalar=ORG),
            "FROM profiles p WHERE p.id": Result(
                [{"linked_student": False, **target}] if target else []
            ),
            "INSERT INTO user_roles": Result(scalar=uuid4() if role_added else None),
        }
    )


async def test_first_super_admin_without_actor_anchors_creates_and_audits() -> None:
    session = _prov_session(super_admin_exists=False, target=None)
    user = uuid4()
    session.fragments["INSERT INTO profiles"] = Result(scalar=user)
    result = await prov.provision_staff(
        FakeDatabase(session, (), profile_exists=False),  # type: ignore[arg-type]
        user_id=user,
        full_name="Synthetic Admin",
        role="super_admin",
        actor_id=None,
        dry_run=False,
    )
    assert result.first_super_admin and result.profile_created and result.role_added
    writes = [(role, sql) for role, sql in session.log if sql.lstrip().startswith("INSERT")]
    assert [role for role, _ in writes] == ["dinsii_system"] * 4
    assert "identity_anchor.auth_users" in writes[0][1]
    assert "INSERT INTO audit_log" in writes[-1][1]
    # No context switch is needed: the request context already is the new user.
    assert sum("set_config" in sql for _, sql in session.log) == 0


async def test_without_actor_refused_once_a_super_admin_exists() -> None:
    session = _prov_session(super_admin_exists=True, target=None)
    with pytest.raises(prov.ProvisionRefusedError, match="--actor"):
        await prov.provision_staff(
            FakeDatabase(session, (), profile_exists=False),  # type: ignore[arg-type]
            user_id=uuid4(),
            full_name="Synthetic Admin",
            role="super_admin",
            actor_id=None,
            dry_run=False,
        )
    assert not any("INSERT" in sql for sql in session.statements())


async def test_without_actor_only_a_super_admin_can_be_created() -> None:
    session = _prov_session(super_admin_exists=False, target=None)
    with pytest.raises(prov.ProvisionRefusedError, match="first super_admin"):
        await prov.provision_staff(
            FakeDatabase(session, (), profile_exists=False),  # type: ignore[arg-type]
            user_id=uuid4(),
            full_name="Synthetic Editor",
            role="content_editor",
            actor_id=None,
            dry_run=False,
        )


@pytest.mark.parametrize("actor_roles", [("content_publisher",), ("content_editor",), ()])
async def test_actor_must_be_a_super_admin(actor_roles: tuple[str, ...]) -> None:
    session = _prov_session(super_admin_exists=True, target=None)
    with pytest.raises(prov.ProvisionRefusedError, match="super_admin"):
        await prov.provision_staff(
            FakeDatabase(session, actor_roles),  # type: ignore[arg-type]
            user_id=uuid4(),
            full_name="Synthetic Editor",
            role="content_editor",
            actor_id=uuid4(),
            dry_run=False,
        )
    assert session.log == []


async def test_actor_provisioning_anchors_with_the_new_users_context_then_restores() -> None:
    session = _prov_session(super_admin_exists=True, target=None)
    actor, user = uuid4(), uuid4()
    session.fragments["INSERT INTO profiles"] = Result(scalar=user)
    await prov.provision_staff(
        FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
        user_id=user,
        full_name="Synthetic Editor",
        role="content_editor",
        actor_id=actor,
        dry_run=False,
    )
    sqls = session.statements()
    contexts = [session.params[i]["user_id"] for i, s in enumerate(sqls) if "set_config" in s]
    anchor = next(i for i, s in enumerate(sqls) if "identity_anchor" in s)
    assert contexts == [str(user), str(actor)]
    first, second = (i for i, s in enumerate(sqls) if "set_config" in s)
    assert first < anchor < second
    audit = session.params[next(i for i, s in enumerate(sqls) if "INSERT INTO audit_log" in s)]
    assert audit["actor_id"] == actor and audit["actor_role"] == "super_admin"


@pytest.mark.parametrize("returned", [None, uuid4()])
async def test_unconfirmed_profile_insert_aborts_role_and_audit(returned: UUID | None) -> None:
    session = _prov_session(super_admin_exists=True, target=None)
    session.fragments["INSERT INTO profiles"] = Result(scalar=returned)
    with pytest.raises(prov.ProvisionRefusedError, match="conflicted"):
        await prov.provision_staff(
            FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
            user_id=uuid4(),
            full_name="Synthetic Editor",
            role="content_editor",
            actor_id=uuid4(),
            dry_run=False,
        )
    for statement in session.statements():
        assert "INSERT INTO user_roles" not in statement
        assert "INSERT INTO audit_log" not in statement


async def test_missing_auth_user_is_a_clear_refusal() -> None:
    session = MatchingSession(
        {
            "SELECT EXISTS (SELECT 1 FROM user_roles": Result(scalar=True),
            "WHERE type = 'platform'": Result(scalar=ORG),
        },
        raise_on="identity_anchor.auth_users",
    )
    with pytest.raises(prov.ProvisionRefusedError, match="Supabase dashboard"):
        await prov.provision_staff(
            FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
            user_id=uuid4(),
            full_name="Synthetic Editor",
            role="content_editor",
            actor_id=uuid4(),
            dry_run=False,
        )


@pytest.mark.parametrize(
    ("target", "message"),
    [
        ({"status": "suspended", "full_name": "X", "roles": []}, "suspended"),
        ({"status": "deleted", "full_name": "X", "roles": []}, "deleted"),
        ({"status": "active", "full_name": "X", "roles": ["student"]}, "student"),
    ],
)
async def test_unusable_profiles_are_refused(target: dict[str, Any], message: str) -> None:
    session = _prov_session(super_admin_exists=True, target=target)
    with pytest.raises(prov.ProvisionRefusedError, match=message):
        await prov.provision_staff(
            FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
            user_id=uuid4(),
            full_name="Synthetic Editor",
            role="content_editor",
            actor_id=uuid4(),
            dry_run=False,
        )


async def test_existing_profile_gets_the_role_and_name_without_a_new_anchor() -> None:
    target = {"status": "active", "full_name": "Old Name", "roles": ["parent"]}
    session = _prov_session(super_admin_exists=True, target=target, role_added=True)
    result = await prov.provision_staff(
        FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
        user_id=uuid4(),
        full_name="New Name",
        role="content_editor",
        actor_id=uuid4(),
        dry_run=True,
    )
    assert result.name_updated and result.role_added and not result.profile_created
    assert result.roles_before == ["parent"] and result.dry_run
    assert not any("identity_anchor" in sql for sql in session.statements())
    assert "DRY RUN" in prov.format_result(result)


# --- demo seed ----------------------------------------------------------------------------


def test_demo_students_are_obviously_synthetic() -> None:
    assert seed.student_identity(1) == ("demo_student_01", "Demo Student 01")
    assert seed.student_identity(12) == ("demo_student_12", "Demo Student 12")
    for n in range(1, seed.MAX_STUDENTS + 1):
        username, name = seed.student_identity(n)
        assert re.fullmatch(r"[a-z0-9_]{4,24}", username)  # students.username CHECK
        assert name.startswith("Demo Student ")


def test_seed_sql_writes_no_personal_fields() -> None:
    sql = str(seed.INSERT_STUDENT_SQL)
    assert not any(column in sql for column in ("date_of_birth", "user_id", "email", "mobile"))


def _seed_session(*, existing: bool) -> MatchingSession:
    found = Result([{"id": uuid4(), "status": "published"}]) if existing else Result([])
    return MatchingSession(
        {
            "SELECT id, status FROM": found,
            "INSERT INTO boards": Result(scalar=uuid4()),
            "INSERT INTO grades": Result(scalar=uuid4()),
            "INSERT INTO languages": Result(scalar=uuid4()),
            "INSERT INTO subjects": Result(scalar=uuid4()),
            "SELECT id FROM organizations WHERE slug": Result(scalar=uuid4() if existing else None),
            "INSERT INTO organizations": Result(scalar=uuid4()),
            "SELECT lower(username)": Result(
                [{"username": seed.student_identity(n)[0]} for n in range(1, 13)]
                if existing
                else []
            ),
            "INSERT INTO students": Result(scalar=uuid4()),
        }
    )


async def test_seed_needs_a_super_admin_actor() -> None:
    session = _seed_session(existing=False)
    with pytest.raises(seed.SeedRefusedError, match="super_admin"):
        await seed.run_seed(
            FakeDatabase(session, ("content_publisher",)),  # type: ignore[arg-type]
            uuid4(),
            dry_run=False,
        )
    assert session.log == []


async def test_seed_creates_everything_with_the_right_roles_and_audits_each_row() -> None:
    session = _seed_session(existing=False)
    summary = await seed.run_seed(
        FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
        uuid4(),
        dry_run=False,
    )
    assert summary.students_created == 12 and summary.students_existing == 0
    assert [outcome for *_, outcome in summary.reference] == ["created (published)"] * 13
    assert summary.audit_rows == 13 + 1 + 12

    def role_of(fragment: str) -> set[str]:
        return {role for role, sql in session.log if fragment in sql}

    for table in ("boards", "grades", "languages", "subjects"):
        assert role_of(f"INSERT INTO {table}") == {"dinsii_api"}  # CMS staff policies
    assert role_of("INSERT INTO organizations") == {"dinsii_system"}
    assert role_of("INSERT INTO students") == {"dinsii_system"}
    assert role_of("INSERT INTO audit_log") == {"dinsii_system"}
    statuses = [p for p in session.params if p.get("display_name")]
    assert all(p["display_name"].startswith("Demo Student ") for p in statuses)


async def test_seed_is_idempotent() -> None:
    session = _seed_session(existing=True)
    summary = await seed.run_seed(
        FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
        uuid4(),
        dry_run=True,
    )
    assert summary.students_created == 0 and summary.students_existing == 12
    assert summary.audit_rows == 0
    assert not any(sql.lstrip().startswith("INSERT") for sql in session.statements())
    assert "DRY RUN" in seed.format_summary(summary)


async def test_seed_reports_a_reference_row_that_is_not_published() -> None:
    session = _seed_session(existing=True)
    session.fragments["SELECT id, status FROM"] = Result([{"id": uuid4(), "status": "draft"}])
    summary = await seed.run_seed(
        FakeDatabase(session, ("super_admin",)),  # type: ignore[arg-type]
        uuid4(),
        dry_run=False,
    )
    assert len(summary.warnings) == 13
    assert not any("UPDATE" in sql for sql in session.statements())


@pytest.mark.parametrize("count", [-1, seed.MAX_STUDENTS + 1])
async def test_seed_student_count_is_bounded(count: int) -> None:
    with pytest.raises(seed.SeedRefusedError):
        await seed.run_seed(
            FakeDatabase(FakeSession({}), ("super_admin",)),  # type: ignore[arg-type]
            uuid4(),
            students=count,
            dry_run=True,
        )


# --- demo seed: three synthetic students (B05) ---------------------------------------------

# The only tables the seed may write. Anything identity-, guardian- or consent-related
# (Supabase Auth, the identity anchor, profiles, user_roles, parent_student_links,
# consents) must never appear in a statement at all.
SEED_WRITABLE_TABLES = {
    "boards",
    "grades",
    "languages",
    "subjects",
    "organizations",
    "students",
    "audit_log",
}
SEED_FORBIDDEN_TABLES = (
    "auth.users",
    "identity_anchor",
    "profiles",
    "user_roles",
    "parent_student_links",
    "consents",
    "consent_documents",
    "invitations",
)
WRITE_TARGET = re.compile(r"^\s*(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+([\w.]+)", re.IGNORECASE)


class StatefulSeedSession(FakeSession):
    """Remembers what the seed inserted, so a second run sees the first run's rows.

    ``snapshot``/``restore`` let TransactionalFakeDatabase model a rollback.
    """

    def __init__(self) -> None:
        super().__init__({})
        self.reference: dict[tuple[str, object], UUID] = {}
        self.org: UUID | None = None
        self.students: list[dict[str, Any]] = []
        self.audit: list[dict[str, Any]] = []

    def snapshot(self) -> tuple[Any, ...]:
        return (dict(self.reference), self.org, list(self.students), list(self.audit))

    def restore(self, state: tuple[Any, ...]) -> None:
        reference, self.org, students, audit = state
        self.reference, self.students, self.audit = dict(reference), list(students), list(audit)

    async def execute(self, statement: Any, params: dict[str, Any] | None = None) -> Result:
        await super().execute(statement, params)
        sql = str(statement)
        p = dict(params or {})
        for table in ("boards", "grades", "languages", "subjects"):
            if f"FROM {table} WHERE" in sql:
                found = self.reference.get((table, p["key"]))
                return Result([{"id": found, "status": "published"}] if found else [])
            if f"INSERT INTO {table}" in sql:
                self.reference[table, p["key"]] = uuid4()
                return Result(scalar=self.reference[table, p["key"]])
        if "SELECT id FROM organizations WHERE slug" in sql:
            return Result(scalar=self.org)
        if "INSERT INTO organizations" in sql:
            self.org = uuid4()
            return Result(scalar=self.org)
        if "SELECT lower(username)" in sql:
            return Result(
                [{"username": s["username"]} for s in self.students if s["org"] == p["org"]]
            )
        if "INSERT INTO students" in sql:
            self.students.append({**p, "id": uuid4()})
            return Result(scalar=self.students[-1]["id"])
        if "INSERT INTO audit_log" in sql:
            self.audit.append(p)
        return Result()


class TransactionalFakeDatabase(FakeDatabase):
    """Like Database.request(): commits on a normal exit, rolls back on any exception.

    Records how each request block ended, so a test can see that a dry run leaves it
    by an exception (which is what makes the real Database roll back).
    """

    def __init__(self, session: StatefulSeedSession, roles: tuple[str, ...]) -> None:
        super().__init__(session, roles)
        self.state = session
        self.exits: list[type[BaseException] | None] = []

    @asynccontextmanager
    async def request(self, user_id: UUID) -> AsyncIterator[RequestContext]:
        before = self.state.snapshot()
        try:
            async with super().request(user_id) as ctx:
                yield ctx
        except BaseException as error:
            self.exits.append(type(error))
            self.state.restore(before)
            raise
        self.exits.append(None)


async def _seed_three(database: FakeDatabase, *, dry_run: bool = False) -> seed.SeedSummary:
    return await seed.run_seed(database, uuid4(), students=3, dry_run=dry_run)  # type: ignore[arg-type]


async def test_three_students_produce_exactly_three_synthetic_identities() -> None:
    session = _seed_session(existing=False)
    summary = await _seed_three(FakeDatabase(session, ("super_admin",)))
    inserted = [
        session.params[i]
        for i, sql in enumerate(session.statements())
        if "INSERT INTO students" in sql
    ]
    assert summary.students_created == 3 and summary.students_existing == 0
    assert [(p["username"], p["display_name"]) for p in inserted] == [
        ("demo_student_01", "Demo Student 01"),
        ("demo_student_02", "Demo Student 02"),
        ("demo_student_03", "Demo Student 03"),
    ]


async def test_fresh_seed_of_three_writes_expected_audit_rows() -> None:
    session = StatefulSeedSession()
    summary = await _seed_three(TransactionalFakeDatabase(session, ("super_admin",)))
    assert summary.audit_rows == 17 == len(session.audit)  # 13 reference + 1 organization + 3
    assert sorted(row["action"] for row in session.audit) == sorted(
        [
            "board.create",
            *(["grade.create"] * 10),
            "language.create",
            "subject.create",
            "organization.create",
            "student.create",
            "student.create",
            "student.create",
        ]
    )
    assert summary.request_id.startswith("seed:")
    assert {row["request_id"] for row in session.audit} == {summary.request_id}
    assert {row["reason"] for row in session.audit} == {seed.REASON}
    students = {str(s["id"]) for s in session.students}
    student_rows = [row for row in session.audit if row["action"] == "student.create"]
    assert {row["entity_id"] for row in student_rows} == students
    assert {row["organization_id"] for row in student_rows} == {session.org}
    for row in student_rows:
        assert json.loads(row["new_values"]) == {
            "username": next(
                s["username"] for s in session.students if str(s["id"]) == row["entity_id"]
            ),
            "synthetic": True,
        }


async def test_student_insert_leaves_user_id_and_status_to_the_database() -> None:
    session = StatefulSeedSession()
    await _seed_three(TransactionalFakeDatabase(session, ("super_admin",)))
    columns = str(seed.INSERT_STUDENT_SQL).split("VALUES")[0]
    assert "user_id" not in columns  # stays NULL: no login
    assert "status" not in columns  # stays the column default, pending_consent
    for student in session.students:
        assert set(student) - {"id"} == {
            "org",
            "username",
            "display_name",
            "grade_id",
            "board_id",
            "language_id",
        }


async def test_seed_writes_only_reference_org_student_and_audit_tables() -> None:
    session = StatefulSeedSession()
    await _seed_three(TransactionalFakeDatabase(session, ("super_admin",)))
    targets = {m.group(1) for sql in session.statements() if (m := WRITE_TARGET.match(sql))}
    assert targets == SEED_WRITABLE_TABLES
    for sql in session.statements():
        assert not any(table in sql for table in SEED_FORBIDDEN_TABLES), sql


async def test_legacy_grade_eight_seed_adds_only_missing_mvp_references() -> None:
    session = StatefulSeedSession()
    database = TransactionalFakeDatabase(session, ("super_admin",))
    await _seed_three(database)
    # Recreate the original reference set around the existing Grade 8 students.
    session.reference = {
        key: value
        for key, value in session.reference.items()
        if key[0] in {"boards", "languages"} or key == ("grades", 8)
    }
    session.reference["subjects", "maths"] = uuid4()
    old = dict(session.reference)
    students = [dict(row) for row in session.students]
    summary = await seed.run_seed(database, uuid4(), students=0, dry_run=False)  # type: ignore[arg-type]
    assert summary.audit_rows == 10
    assert session.students == students
    assert old.items() <= session.reference.items()
    assert ("subjects", "english") in session.reference
    assert {key for table, key in session.reference if table == "grades"} == set(range(1, 11))


async def test_reseeding_creates_no_duplicate_students_or_audit_rows() -> None:
    session = StatefulSeedSession()
    database = TransactionalFakeDatabase(session, ("super_admin",))
    first = await _seed_three(database)
    first_statements = len(session.log)
    second = await _seed_three(database)

    assert (first.students_created, first.audit_rows) == (3, 17)
    assert (second.students_created, second.students_existing, second.audit_rows) == (0, 3, 0)
    assert [outcome for *_, outcome in second.reference] == ["already exists"] * 13
    assert second.organization.endswith("already exists")
    assert len(session.students) == 3 and len(session.audit) == 17
    assert len({s["username"] for s in session.students}) == 3
    again = session.statements()[first_statements:]
    assert not any(WRITE_TARGET.match(sql) for sql in again)


async def test_dry_run_leaves_the_transaction_by_exception_and_keeps_nothing() -> None:
    session = StatefulSeedSession()
    database = TransactionalFakeDatabase(session, ("super_admin",))
    dry = await _seed_three(database, dry_run=True)

    # It reports what it would do and writes the same statements as a real run...
    assert dry.dry_run and (dry.students_created, dry.audit_rows) == (3, 17)
    assert sum("INSERT INTO audit_log" in sql for sql in session.statements()) == 17
    assert seed.format_summary(dry).startswith("DRY RUN")
    # ...but leaves the request block by an exception, so Database.request() rolls back,
    # and run_seed() swallows that exception instead of reporting a failure.
    assert database.exits == [seed._DryRunRollback]
    assert (session.reference, session.org, session.students, session.audit) == ({}, None, [], [])

    real = await _seed_three(database)
    assert database.exits[-1] is None  # a real run commits
    assert (real.students_created, real.audit_rows) == (3, 17)
    assert seed.format_summary(real).startswith("SEEDED")


async def test_a_failure_mid_seed_propagates_and_keeps_nothing() -> None:
    from sqlalchemy.exc import IntegrityError

    class FailingSession(StatefulSeedSession):
        async def execute(self, statement: Any, params: dict[str, Any] | None = None) -> Result:
            if "INSERT INTO students" in str(statement) and len(self.students) == 1:
                raise IntegrityError(str(statement), params, Exception("username taken"))
            return await super().execute(statement, params)

    session = FailingSession()
    database = TransactionalFakeDatabase(session, ("super_admin",))
    with pytest.raises(IntegrityError):
        await _seed_three(database)
    assert database.exits == [IntegrityError]
    assert (session.reference, session.org, session.students, session.audit) == ({}, None, [], [])
