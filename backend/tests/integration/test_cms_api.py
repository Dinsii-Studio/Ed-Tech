"""CMS endpoints and the curriculum reference endpoint against real PostgreSQL.

Read tests share the session database. Workflow tests write, so each gets a
fresh database at head with the synthetic world (never the shared one).
Everything behind the fake JWKS is real: dinsii_api, RLS, the system-role
audit insert and the row lock.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Iterator
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic import command
from fastapi.testclient import TestClient

from tests.integration.conftest import DbHandle, connect
from tests.integration.test_api_integration import API, TokenFactory, _client
from tests.integration.world import TEST_VIDEO, World, seed_world

pytestmark = pytest.mark.integration


@pytest.fixture
def api(migrated: DbHandle) -> Iterator[tuple[TestClient, TokenFactory]]:
    client, tokens = _client(migrated.api_url)
    with client:
        yield client, tokens


@pytest.fixture
def writable(
    fresh_database: Callable[..., DbHandle],
) -> Iterator[tuple[DbHandle, World, TestClient, TokenFactory]]:
    handle = fresh_database()
    command.upgrade(handle.alembic_config(), "head")
    world = asyncio.run(seed_world(handle.admin_url))
    client, tokens = _client(handle.api_url)
    with client:
        yield handle, world, client, tokens


def _get(api: tuple[TestClient, TokenFactory], path: str, user: UUID) -> Any:
    client, tokens = api
    return client.get(f"{API}{path}", headers=tokens.headers(user))


def _transition(
    client: TestClient,
    tokens: TokenFactory,
    user: UUID,
    concept: UUID,
    action: str,
    note: str | None = None,
    request_id: str | None = None,
) -> Any:
    body: dict[str, str] = {"action": action}
    if note is not None:
        body["note"] = note
    headers = tokens.headers(user)
    if request_id:
        headers["X-Request-ID"] = request_id
    return client.post(
        f"{API}/cms/content/concepts/{concept}/transitions", json=body, headers=headers
    )


async def _fetch(url: str, sql: str, *args: Any) -> list[Any]:
    async with connect(url) as conn:
        return list(await conn.fetch(sql, *args))


# --- Reads ---------------------------------------------------------------------


def test_reference_lists_published_boards_and_grades(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    body = _get(api, "/curriculum/reference", world.parent_a).json()
    # board STATE and grade 9 are drafts in the synthetic world.
    assert [b["code"] for b in body["boards"]] == ["CBSE"]
    assert [g["number"] for g in body["grades"]] == [8]


def test_reference_needs_a_profile(api: tuple[TestClient, TokenFactory]) -> None:
    response = _get(api, "/curriculum/reference", uuid4())
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "profile_required"


@pytest.mark.parametrize("who", ["editor", "publisher", "super_admin"])
def test_content_staff_see_every_status(
    api: tuple[TestClient, TokenFactory], world: World, who: str
) -> None:
    response = _get(api, "/cms/concepts", getattr(world, who))
    assert response.status_code == 200
    items = {item["id"]: item for item in response.json()["items"]}
    assert {str(world.k_pub), str(world.k_pub2), str(world.k_draft), str(world.k_orgb)} <= set(
        items
    )
    assert items[str(world.k_draft)]["status"] == "draft"
    placements = items[str(world.k_pub)]["placements"]
    assert {p["chapter_id"] for p in placements} == {str(world.ch_pub), str(world.ch_draft)}
    assert all(p["subject_code"] == "english" for p in placements)
    assert items[str(world.k_pub2)]["prerequisite_ids"] == [str(world.k_pub)]


@pytest.mark.parametrize("who", ["parent_a", "child_a_user", "stranger", "member_b"])
def test_non_staff_cannot_use_the_cms(
    api: tuple[TestClient, TokenFactory], world: World, who: str
) -> None:
    response = _get(api, "/cms/concepts", getattr(world, who))
    assert response.status_code == 403
    assert response.json()["error"]["code"] in {"forbidden", "consent_required"}


def test_cms_requires_authentication(api: tuple[TestClient, TokenFactory]) -> None:
    response = api[0].get(f"{API}/cms/concepts")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "authentication_required"


def test_cms_rejects_a_bad_status_filter(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    response = _get(api, "/cms/concepts?status=live", world.editor)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_cms_status_filter_and_keyset_pagination(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    drafts = _get(api, "/cms/concepts?status=draft", world.editor).json()["items"]
    assert {i["status"] for i in drafts} == {"draft"}

    seen: list[str] = []
    after: str | None = None
    for _ in range(10):
        path = "/cms/concepts?limit=1" + (f"&after={after}" if after else "")
        page = _get(api, path, world.editor).json()
        seen.extend(item["code"] for item in page["items"])
        after = page["next_cursor"]
        if after is None:
            break
    full = [i["code"] for i in _get(api, "/cms/concepts", world.editor).json()["items"]]
    assert seen == full == sorted(full)


def test_cms_concept_detail_and_not_found(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    body = _get(api, f"/cms/concepts/{world.k_draft}", world.editor).json()
    assert body["code"] == "syn-concept-draft"
    assert _get(api, f"/cms/concepts/{uuid4()}", world.editor).status_code == 404


def test_cms_concept_detail_includes_the_lesson_and_answer_key(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    body = _get(api, f"/cms/concepts/{world.k_draft}", world.editor).json()
    assert body["title_en"] == "Synthetic lesson"
    assert body["summary_en"] == "Synthetic summary."
    assert body["video"] == {
        "provider": "youtube",
        "external_id": TEST_VIDEO,
        "duration_s": 300,
    }
    assert [k["order_no"] for k in body["key_points"]] == [1, 2, 3]
    assert body["key_points"][0]["text"] == "Synthetic key point 1"
    assert [q["order_no"] for q in body["questions"]] == [1, 2, 3, 4, 5]
    for question in body["questions"]:
        assert question["prompt"].startswith("Synthetic question")
        assert question["explanation"] == "Synthetic explanation."
        assert [o["is_correct"] for o in question["options"]] == [False, True, False, False]
        assert [o["text"] for o in question["options"]] == [f"Option {m}" for m in range(1, 5)]

    empty = _get(api, f"/cms/concepts/{world.k_pub2}", world.editor).json()
    assert empty["title_en"] is None and empty["video"] is None
    assert empty["key_points"] == [] and empty["questions"] == []

    items = {i["id"]: i for i in _get(api, "/cms/concepts", world.editor).json()["items"]}
    assert items[str(world.k_draft)]["title_en"] == "Synthetic lesson"
    assert "questions" not in items[str(world.k_draft)]


def test_cms_and_student_app_agree_on_published_concepts(
    api: tuple[TestClient, TokenFactory], world: World
) -> None:
    """The same rows reach both frontends; the student never sees drafts."""
    cms = {
        item["id"]: item
        for item in _get(api, "/cms/concepts?status=published", world.editor).json()["items"]
    }
    student = _get(
        api, f"/curriculum/subjects/{world.subject_english}/chapters", world.child_a_user
    ).json()
    student_concepts = {k["id"]: k for ch in student["chapters"] for k in ch["concepts"]}
    assert set(student_concepts) <= set(cms)
    for concept_id, concept in student_concepts.items():
        assert concept["code"] == cms[concept_id]["code"]
        assert concept["difficulty"] == cms[concept_id]["difficulty"]
        assert concept["est_minutes"] == cms[concept_id]["est_minutes"]
    assert str(world.k_draft) not in student_concepts


# --- Workflow ------------------------------------------------------------------


def test_full_workflow_with_four_eyes_and_audit(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    concept = world.k_draft

    submitted = _transition(client, tokens, world.editor, concept, "submit", request_id="req-1")
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["from_status"] == "draft"
    assert submitted.json()["to_status"] == "in_review"

    # The editor cannot approve: not a publisher.
    denied = _transition(client, tokens, world.editor, concept, "approve")
    assert denied.status_code == 403 and denied.json()["error"]["code"] == "forbidden"

    approved = _transition(client, tokens, world.publisher, concept, "approve")
    assert approved.status_code == 200, approved.text
    published = _transition(client, tokens, world.publisher, concept, "publish")
    assert published.status_code == 200 and published.json()["to_status"] == "published"

    # Now visible to an active student in scope.
    student = client.get(
        f"{API}/curriculum/subjects/{world.subject_english}/chapters",
        headers=tokens.headers(world.child_a_user),
    ).json()
    assert str(concept) in {k["id"] for ch in student["chapters"] for k in ch["concepts"]}

    rows = asyncio.run(
        _fetch(
            handle.admin_url,
            "SELECT action, actor_id, actor_role, old_values->>'status' AS old, "
            "new_values->>'status' AS new, request_id FROM audit_log "
            "WHERE entity_type = 'concept' AND entity_id = $1 ORDER BY occurred_at, action",
            str(concept),
        )
    )
    assert [(r["action"], r["old"], r["new"]) for r in rows] == [
        ("concept.submit", "draft", "in_review"),
        ("concept.approve", "in_review", "approved"),
        ("concept.publish", "approved", "published"),
    ]
    assert rows[0]["actor_id"] == world.editor and rows[0]["actor_role"] == "content_editor"
    assert rows[0]["request_id"] == "req-1"
    assert rows[1]["actor_id"] == world.publisher

    # Publishing published the lesson's video and questions with the concept.
    children = asyncio.run(
        _fetch(
            handle.admin_url,
            "SELECT status FROM concept_videos WHERE concept_id = $1 "
            "UNION ALL SELECT status FROM questions WHERE concept_id = $1",
            concept,
        )
    )
    assert [r["status"] for r in children] == ["published"] * 6


def test_submitter_cannot_approve_own_submission(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    _, world, client, tokens = writable
    assert _transition(client, tokens, world.publisher, world.k_draft, "submit").status_code == 200
    own = _transition(client, tokens, world.publisher, world.k_draft, "approve")
    assert own.status_code == 403
    assert own.json()["error"]["code"] == "approver_is_author"
    other = _transition(client, tokens, world.super_admin, world.k_draft, "approve")
    assert other.status_code == 200


def test_reject_requires_a_note_and_returns_to_draft(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    _transition(client, tokens, world.editor, world.k_draft, "submit")
    no_note = _transition(client, tokens, world.publisher, world.k_draft, "reject")
    assert no_note.status_code == 422
    short = _transition(client, tokens, world.publisher, world.k_draft, "reject", note="  no ")
    assert short.status_code == 422
    ok = _transition(
        client, tokens, world.publisher, world.k_draft, "reject", note="Add a worked example."
    )
    assert ok.status_code == 200 and ok.json()["to_status"] == "draft"
    reason = asyncio.run(
        _fetch(
            handle.admin_url,
            "SELECT reason FROM audit_log WHERE action = 'concept.reject' AND entity_id = $1",
            str(world.k_draft),
        )
    )
    assert [r["reason"] for r in reason] == ["Add a worked example."]


def test_invalid_transitions_conflict_and_change_nothing(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    # Publishing a draft skips review.
    response = _transition(client, tokens, world.publisher, world.k_draft, "publish")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "invalid_transition"
    # Submitting something already published.
    assert _transition(client, tokens, world.editor, world.k_pub, "submit").status_code == 409
    status = asyncio.run(
        _fetch(handle.admin_url, "SELECT status FROM concepts WHERE id = $1", world.k_draft)
    )
    assert status[0]["status"] == "draft"
    audit = asyncio.run(
        _fetch(
            handle.admin_url,
            "SELECT count(*) AS n FROM audit_log WHERE entity_type = 'concept'",
        )
    )
    assert audit[0]["n"] == 0


def test_incomplete_concept_fails_checks(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    lonely = uuid4()

    async def insert() -> None:
        async with connect(handle.admin_url) as conn:
            await conn.execute(
                "INSERT INTO concepts (id, code, difficulty, est_minutes, status) "
                "VALUES ($1, 'syn-concept-lonely', 1, 5, 'draft')",
                lonely,
            )

    asyncio.run(insert())
    response = _transition(client, tokens, world.editor, lonely, "submit")
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "completeness_failed"
    assert error["details"] == [
        {"check": "linked_to_chapter", "message": "Link the concept to at least one chapter."},
        {"check": "video", "message": "Add one video."},
    ]


def test_publish_requires_the_lesson_and_lists_every_failed_check(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    handle, world, client, tokens = writable
    bare = uuid4()

    async def insert() -> None:
        async with connect(handle.admin_url) as conn:
            await conn.execute(
                "INSERT INTO concepts (id, code, difficulty, est_minutes, status) "
                "VALUES ($1, 'syn-concept-bare', 1, 5, 'draft')",
                bare,
            )
            await conn.execute(
                "INSERT INTO chapter_concepts (chapter_id, concept_id, order_no) "
                "VALUES ($1, $2, 9)",
                world.ch_pub,
                bare,
            )

    asyncio.run(insert())
    rejected = _transition(client, tokens, world.editor, bare, "submit")
    assert rejected.status_code == 422
    assert rejected.json()["error"]["details"] == [{"check": "video", "message": "Add one video."}]
    # Simulate a historical approval predating the submit guard.
    asyncio.run(_fetch(handle.admin_url, "UPDATE concepts SET status='approved' WHERE id=$1", bare))
    response = _transition(client, tokens, world.publisher, bare, "publish")
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "completeness_failed"
    assert [d["check"] for d in error["details"]] == ["title", "video", "key_points", "questions"]
    status = asyncio.run(
        _fetch(handle.admin_url, "SELECT status FROM concepts WHERE id = $1", bare)
    )
    assert status[0]["status"] == "approved"


def test_archive_and_restore(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    _, world, client, tokens = writable
    assert _transition(client, tokens, world.editor, world.k_pub, "archive").status_code == 403
    archived = _transition(client, tokens, world.publisher, world.k_pub, "archive")
    assert archived.status_code == 200 and archived.json()["to_status"] == "archived"
    restored = _transition(client, tokens, world.publisher, world.k_pub, "restore")
    assert restored.status_code == 200 and restored.json()["to_status"] == "draft"


def test_unknown_content_type_and_concept(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    _, world, client, tokens = writable
    response = client.post(
        f"{API}/cms/content/videos/{world.k_draft}/transitions",
        json={"action": "submit"},
        headers=tokens.headers(world.editor),
    )
    assert response.status_code == 422
    missing = _transition(client, tokens, world.editor, uuid4(), "submit")
    assert missing.status_code == 404
    extra = client.post(
        f"{API}/cms/content/concepts/{world.k_draft}/transitions",
        json={"action": "submit", "status": "published"},
        headers=tokens.headers(world.editor),
    )
    assert extra.status_code == 422


def test_non_staff_cannot_transition(
    writable: tuple[DbHandle, World, TestClient, TokenFactory],
) -> None:
    _, world, client, tokens = writable
    for who in (world.parent_a, world.child_a_user, world.stranger):
        response = _transition(client, tokens, who, world.k_draft, "submit")
        assert response.status_code == 403
