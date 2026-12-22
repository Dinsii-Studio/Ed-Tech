"""BE-01 HTTP checks using local signed tokens and the restricted application role."""

import asyncio
import json
from collections.abc import Callable
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic import command
from fastapi.testclient import TestClient

from tests.auth_helpers import create_access_token
from tests.integration.conftest import DbHandle, connect
from tests.integration.learner_read_cases import assert_learner_projection, read_cases
from tests.integration.test_api_integration import _client
from tests.integration.test_demo_login import _provision_demo_login
from tests.integration.test_demo_login import pending_demo as pending_demo
from tests.integration.world import World, seed_learning_world, seed_world

pytestmark = pytest.mark.integration
DATA = json.loads(
    (Path(__file__).parents[2] / "docs/integration/english-read-fixtures.json").read_text()
)
# Substitute only the reserved mock id when exercising valid live projections.
MOCK_ID = DATA["lesson"]["video"]["external_id"]
assert MOCK_ID == "DEMO_VIDEO1"
DATA = json.loads(json.dumps(DATA).replace(MOCK_ID, uuid4().hex[:11]))
ERRORS = DATA["errors"]
BASE = "/api/v1/learn"
CACHE = "private, no-store"


def chapter(value):
    return f"{BASE}/chapters/{value}/concepts"


def lesson(value):
    return f"{BASE}/concepts/{value}"


def check(response, status, expected=None):
    assert response.status_code == status, response.text
    assert response.headers["cache-control"] == CACHE
    assert response.headers["content-type"] == "application/json"
    if status == 401:
        assert response.headers["www-authenticate"] == "Bearer"
    body = response.json()
    if status == 200:
        assert_learner_projection(body)
    if expected is not None:
        assert body == expected
    return body


def test_read_matrix(api_pair, world: World):
    client, tokens = api_pair
    anonymous = create_access_token(
        tokens.key,
        tokens.settings,
        key_id="integration-key",
        subject=str(world.child_a_user),
        extra_claims={"is_anonymous": True},
    )
    for path in (chapter(world.ch_pub), lesson(world.k_pub)):
        check(
            client.get(path, headers={"Authorization": f"Bearer {anonymous}"}),
            403,
            ERRORS["anonymous"],
        )
        check(client.get(path, headers={"Content-Length": "999999999"}), 413, ERRORS["oversize"])
    for case in read_cases(world):
        headers = tokens.headers(case.actor) if case.actor else {}
        body = check(client.get(case.path, headers=headers), case.status)
        if case.status == 404:
            assert body == ERRORS["404"]
        if case.status == 200 and "concepts" in body:
            assert [(x["id"], x["order_no"]) for x in body["concepts"]] == [
                (str(world.k_pub), 1),
                (str(world.k_pub2), 3),
            ]
    for path, bad, field in [
        (chapter(world.ch_pub), chapter("bad"), "chapterId"),
        (lesson(world.k_pub), lesson("bad"), "conceptId"),
    ]:
        headers = tokens.headers(world.child_a_user)
        check(client.get(path), 401, ERRORS["401"])
        check(client.get(path, headers={"Authorization": "Bearer invalid"}), 401, ERRORS["invalid"])
        check(client.get(bad, headers=headers), 422, ERRORS[field])
        check(client.post(path, headers=headers), 405, ERRORS["method"])
        for user, key in [
            (world.parent_a, "role"),
            (world.child_p_user, "403"),
            (world.suspended, "suspended"),
            (uuid4(), "profile"),
        ]:
            check(client.get(path, headers=tokens.headers(user)), 403, ERRORS[key])
    check(client.get(f"{BASE}/concepts/"), 404, ERRORS["route"])


@pytest.fixture
def api_pair(migrated):
    client, tokens = _client(migrated.api_url)
    with client:
        yield client, tokens


@pytest.fixture
def isolated(fresh_database: Callable[..., DbHandle]):
    db = fresh_database()
    command.upgrade(db.alembic_config(), "head")
    w = asyncio.run(seed_world(db.admin_url))
    client, tokens = _client(db.api_url)
    with client:
        yield db, w, client, tokens


def change(db, sql, *args):
    async def write():
        async with connect(db.admin_url) as conn:
            return await conn.execute(sql, *args)

    result = asyncio.run(write())
    assert not result.endswith(" 0"), result


def test_mapped_tenant_and_mixed_role(isolated):
    db, w, client, tokens = isolated
    other = asyncio.run(seed_learning_world(db.admin_url, w))
    change(
        db,
        "INSERT INTO chapter_concepts (chapter_id,concept_id,order_no) VALUES ($1,$2,1)",
        w.ch_orgb,
        w.k_orgb,
    )
    a = tokens.headers(w.child_a_user)
    b = tokens.headers(other.child_c_user)
    for path in [chapter(w.ch_orgb), lesson(w.k_orgb)]:
        check(client.get(path, headers=a), 404, ERRORS["404"])
        check(client.get(path, headers=b), 200)
    check(
        client.get(lesson(w.k_pub), headers=tokens.headers(other.child_s_user)), 403, ERRORS["403"]
    )
    change(
        db,
        "INSERT INTO user_roles(user_id,role,organization_id) VALUES ($1,'content_editor',$2)",
        w.child_a_user,
        w.org_b,
    )
    change(
        db,
        "INSERT INTO chapter_concepts (chapter_id,concept_id,order_no) VALUES ($1,$2,4)",
        w.ch_pub,
        w.k_orgb,
    )
    for path in [chapter(w.ch_orgb), lesson(w.k_orgb), lesson(w.k_draft), chapter(w.ch_draft)]:
        check(client.get(path, headers=a), 404, ERRORS["404"])
    discovery = f"/api/v1/curriculum/subjects/{w.subject_english}/chapters"
    visible = client.get(discovery, headers=a).json()["chapters"]
    assert [c["id"] for c in visible] == [str(w.ch_pub)]
    assert [k["id"] for k in visible[0]["concepts"]] == [str(w.k_pub), str(w.k_pub2)]
    body = check(client.get(chapter(w.ch_pub), headers=a), 200)
    assert [x["id"] for x in body["concepts"]] == [str(w.k_pub), str(w.k_pub2)]
    detail = check(client.get(lesson(w.k_pub), headers=a), 200)
    assert len(detail["questions"]) == 5
    change(
        db,
        "INSERT INTO user_roles(user_id,role,organization_id) VALUES ($1,'student',$2)",
        w.child_a_user,
        w.org_b,
    )
    check(client.get(lesson(w.k_pub), headers=a), 403, ERRORS["role"])


def test_academic_scope_and_hidden_ancestors(isolated):
    db, w, client, tokens = isolated
    headers = tokens.headers(w.child_a_user)

    def hidden():
        for path in [chapter(w.ch_pub), lesson(w.k_pub)]:
            check(client.get(path, headers=headers), 404, ERRORS["404"])

    for table, alt, col, original in [
        ("boards", w.board_state, "board_id", w.board_cbse),
        ("grades", w.grade_9, "grade_id", w.grade_8),
    ]:
        change(db, f"UPDATE {table} SET status='published' WHERE id=$1", alt)
        change(db, f"UPDATE students SET {col}=$1 WHERE id=$2", alt, w.student_a)
        hidden()
        change(db, f"UPDATE students SET {col}=$1 WHERE id=$2", original, w.student_a)
    for table, key in [
        ("boards", w.board_cbse),
        ("grades", w.grade_8),
        ("subjects", w.subject_english),
        ("chapters", w.ch_pub),
    ]:
        change(db, f"UPDATE {table} SET status='draft' WHERE id=$1", key)
        hidden()
        change(db, f"UPDATE {table} SET status='published' WHERE id=$1", key)
    check(client.get(lesson(w.k_pub), headers=headers), 200)
    change(db, "UPDATE concepts SET status='archived' WHERE id=$1", w.k_pub)
    check(client.get(lesson(w.k_pub), headers=headers), 404, ERRORS["404"])


def test_same_token_after_withdrawal(isolated):
    db, w, client, tokens = isolated
    headers = tokens.headers(w.child_a_user)
    paths = [chapter(w.ch_pub), lesson(w.k_pub)]
    for path in paths:
        check(client.get(path, headers=headers), 200)
    curriculum = "/api/v1/curriculum"
    discovery = [
        curriculum + "/reference",
        curriculum + "/subjects",
        f"{curriculum}/subjects/{w.subject_english}/chapters",
    ]
    for path in discovery:
        assert client.get(path, headers=headers).status_code == 200
    change(db, "UPDATE consents SET withdrawn_at=now() WHERE id=$1", w.consent_a)
    other = tokens.headers(w.child_b_user)
    for path in paths:
        check(client.get(path, headers=headers), 403, ERRORS["403"])
        check(client.get(path, headers=other), 200)
    for path in discovery:
        response = client.get(path, headers=headers)
        assert response.status_code == 403 and response.json() == ERRORS["403"]
    change(db, "UPDATE students SET status='pending_consent' WHERE id=$1", w.student_a)
    for path in paths:
        check(client.get(path, headers=headers), 403, ERRORS["403"])


def test_unavailable_database():
    client, tokens = _client("postgresql://dinsii_api:x@127.0.0.1:9/none")
    # Observe the actual 500 response rather than re-raising the socket exception.
    with TestClient(client.app, raise_server_exceptions=False) as client:
        headers = tokens.headers(uuid4())
        for path in [chapter(uuid4()), lesson(uuid4())]:
            check(client.get(path, headers=headers), 500, ERRORS["500"])
        database = client.app.state.database
        client.app.state.database = None
        for path in [chapter(uuid4()), lesson(uuid4())]:
            check(client.get(path, headers=headers), 503, ERRORS["503"])
        client.app.state.database = database


async def seed_contract(db, admin):
    learner = await _provision_demo_login(db, admin)
    return await seed_content(db, learner)


async def seed_content(db, learner):
    fixture = DATA["lesson"]
    async with connect(db.admin_url) as conn, conn.transaction():
        sid = UUID(DATA["chapters"]["subject_id"])
        await conn.execute("UPDATE subjects SET id=$1 WHERE code='english'", sid)
        cid = UUID(fixture["id"])
        await conn.execute(
            """INSERT INTO concepts(id,code,title_en,summary_en,difficulty,est_minutes,status)
            VALUES($1,'CBSE-ENG-08-CH01-C01',$2,$3,1,$4,'published')""",
            cid,
            fixture["title_en"],
            fixture["summary_en"],
            fixture["est_minutes"],
        )
        for key in ["otherChapter", "chapter"]:
            c = DATA[key]["chapter"]
            await conn.execute(
                """INSERT INTO chapters(id,board_id,grade_id,subject_id,order_no,status)
                SELECT $1,board_id,grade_id,$2,$3,'published' FROM students WHERE user_id=$4""",
                UUID(c["id"]),
                sid,
                c["order_no"],
                learner,
            )
            await conn.execute(
                "INSERT INTO chapter_concepts(chapter_id,concept_id,order_no) VALUES ($1,$2,$3)",
                UUID(c["id"]),
                cid,
                DATA[key]["concepts"][0]["order_no"],
            )
        v = fixture["video"]
        await conn.execute(
            """INSERT INTO concept_videos(concept_id,provider,external_id,duration_s,status)
            VALUES($1,$2,$3,$4,'published')""",
            cid,
            v["provider"],
            v["external_id"],
            v["duration_s"],
        )
        for p in reversed(fixture["key_points"]):
            await conn.execute(
                "INSERT INTO concept_key_points(concept_id,order_no,text_en) VALUES ($1,$2,$3)",
                cid,
                p["order_no"],
                p["text"],
            )
        for q in reversed(fixture["questions"]):
            await conn.execute(
                """INSERT INTO questions(id,concept_id,order_no,prompt_en,explanation_en,status)
                VALUES($1,$2,$3,$4,'Staff only','published')""",
                UUID(q["id"]),
                cid,
                q["order_no"],
                q["prompt"],
            )
            for o in reversed(q["options"]):
                await conn.execute(
                    """INSERT INTO question_options(id,question_id,order_no,text_en,is_correct)
                    VALUES($1,$2,$3,$4,$5)""",
                    UUID(o["id"]),
                    UUID(q["id"]),
                    o["order_no"],
                    o["text"],
                    o["order_no"] == 1,
                )
    return learner


def test_mvp_excludes_hidden_subject_and_grade(isolated):
    db, w, client, tokens = isolated
    h = tokens.headers(w.child_a_user)
    subjects = "/api/v1/curriculum/subjects"
    discovery = f"{subjects}/{w.subject_english}/chapters"
    change(
        db, "UPDATE subjects SET code='maths',name_en='Mathematics' WHERE id=$1", w.subject_english
    )
    assert client.get(subjects, headers=h).json() == DATA["noSubjects"]
    assert client.get(discovery, headers=h).status_code == 404
    assert client.get(discovery, headers=tokens.headers(w.super_admin)).status_code == 200
    for path in (chapter(w.ch_pub), lesson(w.k_pub)):
        check(client.get(path, headers=h), 404, ERRORS["404"])
    change(db, "UPDATE subjects SET code='english' WHERE id=$1", w.subject_english)
    change(db, "UPDATE grades SET number=11 WHERE id=$1", w.grade_8)
    assert client.get("/api/v1/curriculum/reference", headers=h).json()["grades"] == []
    assert client.get(discovery, headers=h).json()["chapters"] == []
    for path in (chapter(w.ch_pub), lesson(w.k_pub)):
        check(client.get(path, headers=h), 404, ERRORS["404"])


def test_exact_handoff(pending_demo):
    db, admin = pending_demo
    user = asyncio.run(seed_contract(db, admin))
    client, tokens = _client(db.api_url)
    with client:
        h = tokens.headers(user)

        def expect(path, key):
            check(client.get(path, headers=h), 200, DATA[key])

        first = UUID(DATA["chapter"]["chapter"]["id"])
        second = UUID(DATA["otherChapter"]["chapter"]["id"])
        detail = lesson(DATA["lesson"]["id"])
        subjects = "/api/v1/curriculum/subjects"
        discovery = subjects + "/" + DATA["chapters"]["subject_id"] + "/chapters"
        assert client.get(subjects + "/bad/chapters", headers=h).json() == ERRORS["422"]
        unknown = subjects + "/00000000-0000-4000-8000-000000009999/chapters"
        assert client.get(unknown, headers=h).json() == ERRORS["subject"]
        assert client.get(subjects, headers=h).json() == DATA["subjects"]
        grades = client.get("/api/v1/curriculum/reference", headers=h).json()["grades"]
        assert [g["number"] for g in grades] == list(range(1, 11))
        expect(chapter(first), "chapter")
        expect(chapter(second), "otherChapter")
        expect(detail, "lesson")
        # A legacy mapping must not control order, disclosure or deep-link eligibility.
        legacy = uuid4()
        change(
            db,
            "INSERT INTO subjects(id,code,name_en,status) "
            "VALUES ($1,'maths','Mathematics','published')",
            legacy,
        )
        change(db, "UPDATE chapters SET subject_id=$1 WHERE id=$2", legacy, first)
        assert client.get(subjects, headers=h).json() == DATA["subjects"]
        check(client.get(chapter(first), headers=h), 404, ERRORS["404"])
        expect(detail, "otherLesson")
        change(
            db,
            "UPDATE chapters SET subject_id=$1 WHERE id=$2",
            UUID(DATA["chapters"]["subject_id"]),
            first,
        )
        change(db, "UPDATE chapters SET status='draft' WHERE id=$1", first)
        expect(detail, "otherLesson")
        change(db, "UPDATE chapters SET status='published' WHERE id=$1", first)
        change(db, "UPDATE chapters SET status='draft' WHERE id=$1", second)
        assert client.get(discovery, headers=h).json() == DATA["chapters"]
        change(db, "UPDATE concept_videos SET status='draft'")
        expect(detail, "missingVideo")
        change(db, "UPDATE concept_videos SET status='archived'")
        expect(detail, "missingVideo")
        for invalid in (MOCK_ID, "synVideo0001", "short"):
            change(db, "UPDATE concept_videos SET status='published',external_id=$1", invalid)
            expect(detail, "missingVideo")
        change(db, "UPDATE concept_videos SET external_id='REPLACE_ME'")
        expect(detail, "missingVideo")
        change(
            db,
            "UPDATE concept_videos SET external_id=$1,duration_s=NULL",
            DATA["lesson"]["video"]["external_id"],
        )
        change(db, "UPDATE concepts SET title_en=NULL,summary_en=NULL")
        expect(chapter(first), "nullableChapter")
        expect(detail, "nullableLesson")
        change(
            db,
            "UPDATE concepts SET title_en=$1,summary_en=$2",
            DATA["lesson"]["title_en"],
            DATA["lesson"]["summary_en"],
        )
        change(db, "DELETE FROM concept_videos")
        expect(detail, "missingVideo")
        change(
            db,
            """INSERT INTO concept_videos(concept_id,provider,external_id,duration_s,status)
               SELECT id,'youtube',$1,180,'published' FROM concepts""",
            DATA["lesson"]["video"]["external_id"],
        )
        change(db, "DELETE FROM concept_key_points")
        change(db, "UPDATE questions SET status='archived'")
        expect(detail, "emptyChildren")
        change(db, "UPDATE concepts SET status='draft'")
        expect(chapter(first), "empty")
        check(client.get(detail, headers=h), 404, ERRORS["404"])
        change(db, "UPDATE chapters SET status='draft'")
        assert client.get(discovery, headers=h).json() == DATA["noChapters"]
        change(db, "UPDATE subjects SET status='draft'")
        assert client.get(subjects, headers=h).json() == DATA["noSubjects"]


def test_openapi(api_pair):
    schema = api_pair[0].app.openapi()
    for path, name in [
        (chapter("{chapter_id}"), "ChapterLessons"),
        (lesson("{concept_id}"), "LearnerLesson"),
    ]:
        assert set(schema["paths"][path]) == {"get"}
        op = schema["paths"][path]["get"]
        assert op["security"] == [{"SupabaseBearer": []}]
        assert op["parameters"][0]["schema"]["format"] == "uuid"
        for status in ("200", "401", "403", "404", "405", "413", "422", "500", "503"):
            ref = op["responses"][status]["content"]["application/json"]["schema"]["$ref"]
            assert ref.endswith("/" + (name if status == "200" else "LearnerError"))
    models = schema["components"]["schemas"]
    assert "details" in models["LearnerErrorDetail"]["required"]
    for model in (
        "LearnerLesson",
        "LearnerVideo",
        "LearnerOption",
        "LearnerQuestion",
        "LearnerPoint",
        "LessonSummary",
        "ChapterLessons",
        "ChapterRef",
    ):
        fields = models[model]["properties"]
        assert set(fields) == set(models[model]["required"])
        assert not set(fields) & {
            "is_correct",
            "explanation",
            "correct_option",
            "created_by",
            "status",
        }


def test_unlinked_and_mismatched_student_role(isolated):
    db, w, client, tokens = isolated
    h = tokens.headers(w.child_a_user)
    change(
        db,
        "UPDATE user_roles SET organization_id=$1 WHERE user_id=$2 AND role='student'",
        w.org_b,
        w.child_a_user,
    )
    check(client.get(lesson(w.k_pub), headers=h), 403, ERRORS["role"])
    change(db, "UPDATE students SET deleted_at=now() WHERE id=$1", w.student_a)
    check(client.get(chapter(w.ch_pub), headers=h), 403, ERRORS["unlinked"])


def test_auth_infrastructure(api_pair, monkeypatch):
    from app.api import deps

    class AuthFailure:
        is_configured = False

        async def verify_access_token(self, token):
            raise deps.JWKSUnavailableError("synthetic")

    client, _ = api_pair
    auth = AuthFailure()
    monkeypatch.setattr(client.app.state, "auth_service", auth)
    for configured, key in [(False, "authConfig"), (True, "authProvider")]:
        auth.is_configured = configured
        for path in [
            chapter("00000000-0000-4000-8000-000000000001"),
            lesson("00000000-0000-4000-8000-000000000002"),
        ]:
            check(client.get(path, headers={"Authorization": "Bearer synthetic"}), 503, ERRORS[key])
