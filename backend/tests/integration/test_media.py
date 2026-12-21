"""Offline media contract and synthetic workflow rehearsal."""

import asyncio
import json
import socket
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import text

from app.domain.cms import content_import as ci
from app.domain.curriculum.learner import READY_SQL
from app.domain.curriculum.media import MEDIA_PARAMS, media_error
from tests.integration.conftest import connect
from tests.integration.test_cms_api import _fetch, _transition
from tests.integration.test_cms_api import writable as writable
from tests.integration.test_import_identity import package
from tests.integration.test_people_admin import _with_database

pytestmark = pytest.mark.integration
YT = uuid4().hex[:9] + "_-"
CASES = [
    ("youtube", YT, None, True),
    ("youtube", YT[:-1], 1, False),
    ("youtube", YT + "x", 1, False),
    ("youtube", YT + "\n", None, False),
    ("youtube", " " + YT, None, False),
    ("youtube", "https://youtu.be/" + YT, None, False),
    ("youtube", YT[:-1] + "!", None, False),
    ("youtube", YT[:-1] + "\u00e9", None, False),
    ("youtube", "demo_video1", None, False),
    ("youtube", "synVideo0001", None, False),
    ("youtube", "synthetic-v1", None, False),
    ("youtube", "REPLACE_ME_2", None, False),
    ("youtube", "rePlace_me", None, False),
    ("unknown", YT, 1, False),
    ("vimeo", "1", 1, True),
    ("vimeo", "9" * 64, 7200, True),
    ("vimeo", "9" * 65, 1, False),
    ("vimeo", "", 1, False),
    ("vimeo", "0", 1, False),
    ("vimeo", "01", 1, False),
    ("vimeo", "12a", 1, False),
    ("vimeo", "1", 0, False),
    ("vimeo", "1", 7201, False),
]


def test_equivalence(writable):
    async def verify(database):
        sql = text(
            "SELECT " + READY_SQL + " FROM (SELECT CAST(:p AS text) provider, "
            "CAST(:i AS text) external_id, CAST(:d AS integer) duration_s) v"
        )
        async with database.engine.connect() as conn:
            for p, i, d, expected in CASES:
                assert (media_error(p, i, d) is None) == expected
                assert await conn.scalar(sql, dict(MEDIA_PARAMS, p=p, i=i, d=d)) == expected
                data = dict(provider=p, external_id=i, duration_s=d)
                if expected or i.upper() == "REPLACE_ME":
                    assert ci.ImportVideo.model_validate(data).external_id == i
                else:
                    with pytest.raises(ValidationError):
                        ci.ImportVideo.model_validate(data)

    asyncio.run(_with_database(writable[0], verify))


def test_lifecycle(writable, monkeypatch):
    db, w, client, tokens = writable
    original = socket.socket.connect

    def local(sock, address):
        assert address[0] in ("127.0.0.1", "::1")
        return original(sock, address)

    monkeypatch.setattr(socket.socket, "connect", local)

    def ingest(identifier, dry=False):
        data = package("SYN-MEDIA").model_dump(mode="json")
        data["chapter"]["number"] = 10
        data["concepts"][0]["video"]["external_id"] = identifier
        content = ci.parse_content(json.dumps(data))
        return asyncio.run(
            _with_database(
                db,
                lambda database: ci.run_import(
                    database, w.publisher, content, source_name="synthetic.json", dry_run=dry
                ),
            )
        )

    def rows():
        return asyncio.run(
            _fetch(db.admin_url, "SELECT id,status FROM concepts WHERE code='SYN-MEDIA'")
        )

    assert ingest(YT, True).dry_run and not rows()
    ingest("replace_me")
    concept = rows()[0]["id"]

    def act(actor, action):
        return _transition(client, tokens, actor, concept, action)

    rejected = act(w.editor, "submit")
    assert (
        rejected.status_code == 422 and rejected.json()["error"]["details"][0]["check"] == "video"
    )
    assert rows()[0]["status"] == "draft"
    ingest(YT)
    assert act(w.publisher, "submit").status_code == 200
    assert act(w.publisher, "approve").status_code == 403
    assert rows()[0]["status"] == "in_review"
    assert act(w.super_admin, "approve").status_code == 200
    assert act(w.editor, "publish").status_code == 403
    assert rows()[0]["status"] == "approved"
    assert act(w.publisher, "publish").status_code == 200
    path = f"/api/v1/learn/concepts/{concept}"
    assert client.get(path).status_code == 401
    response = client.get(path, headers=tokens.headers(w.child_a_user))
    assert response.status_code == 200
    assert response.json()["video"] == dict(provider="youtube", external_id=YT, duration_s=None)


def test_legacy_invalid_media(writable):
    db, w, client, tokens = writable

    def query(sql):
        return asyncio.run(_fetch(db.admin_url, sql, w.k_draft))

    query("UPDATE concept_videos SET external_id='DEMO_VIDEO1' WHERE concept_id=$1")
    for status, action in (("draft", "submit"), ("in_review", "approve"), ("approved", "publish")):
        query(f"UPDATE concepts SET status='{status}' WHERE id=$1")
        result = _transition(client, tokens, w.publisher, w.k_draft, action)
        assert result.status_code == 422
        assert [e["check"] for e in result.json()["error"]["details"]] == ["video"]
        assert query("SELECT status FROM concepts WHERE id=$1")[0][0] == status


def test_publish_rechecks_concurrent_video_edit(writable):
    db, w, client, tokens = writable
    concept = w.k_draft

    def act(actor, action):
        return _transition(client, tokens, actor, concept, action)

    assert act(w.editor, "submit").status_code == 200
    assert act(w.publisher, "approve").status_code == 200

    async def race():
        async with connect(db.admin_url) as conn:
            async with conn.transaction():
                await conn.execute(
                    "UPDATE concept_videos SET external_id='DEMO_VIDEO1' WHERE concept_id=$1",
                    concept,
                )
                pending = asyncio.create_task(asyncio.to_thread(act, w.publisher, "publish"))
                # Release the edit only once the publication transaction is waiting for it.
                for _ in range(200):
                    if await conn.fetchval(
                        "SELECT EXISTS (SELECT FROM pg_stat_activity "
                        "WHERE datname=current_database() "
                        "AND pg_backend_pid()=ANY(pg_blocking_pids(pid)))"
                    ):
                        break
                    await asyncio.sleep(0.025)
                else:
                    pytest.fail("publication did not wait for the concurrent video edit")
            result = await pending
            assert result.status_code == 422
            assert result.json()["error"]["details"][0]["check"] == "video"
            assert tuple(
                await conn.fetchrow(
                    "SELECT c.status,v.status,v.external_id FROM concepts c "
                    "JOIN concept_videos v ON c.id=v.concept_id WHERE c.id=$1",
                    concept,
                )
            ) == ("approved", "draft", "DEMO_VIDEO1")
            assert not await conn.fetchval(
                "SELECT EXISTS (SELECT FROM audit_log WHERE entity_id=$1 "
                "AND action='concept.publish')",
                str(concept),
            )

    asyncio.run(race())
