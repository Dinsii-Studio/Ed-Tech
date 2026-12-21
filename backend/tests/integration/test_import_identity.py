"""Independent importer rehearsal. Only synthetic test data in disposable PostgreSQL."""

import asyncio
import json

import pytest

from app.domain.cms import content_import as ci
from tests.integration.conftest import connect
from tests.integration.test_demo_login import pending_demo as pending_demo
from tests.integration.test_people_admin import _with_database

pytestmark = pytest.mark.integration


def package(*codes):
    return ci.parse_content(
        json.dumps(
            {
                "format": "dinsii-content/1",
                "synthetic": True,
                "board": "CBSE",
                "grade": 8,
                "subject": "english",
                "chapter": {"number": 1, "title": "Importer test"},
                "concepts": [
                    {
                        "code": code,
                        "title": "Synthetic item",
                        "summary": "Test projection only.",
                        "difficulty": 1,
                        "est_minutes": 10,
                        "video": {"provider": "youtube", "external_id": "REPLACE_ME"},
                        "key_points": ["Point A", "Point B", "Point C", "Point D"],
                        "questions": [
                            {
                                "prompt": f"Test prompt {i}",
                                "options": [
                                    {"text": f"Token {j}", "correct": j == i % 4} for j in range(4)
                                ],
                                "explanation": "Synthetic test marker.",
                            }
                            for i in range(5)
                        ],
                    }
                    for code in codes
                ],
            }
        )
    )


async def attempt(db, actor, *codes, dry=False):
    return await _with_database(
        db,
        lambda database: ci.run_import(
            database, actor, package(*codes), source_name="synthetic.json", dry_run=dry
        ),
    )


async def state(conn):
    return await conn.fetchrow("""
        SELECT (SELECT count(*) FROM chapters), (SELECT count(*) FROM chapter_concepts),
               (SELECT array_agg(code ORDER BY code) FROM concepts),
               (SELECT count(*) FROM questions), (SELECT count(*) FROM audit_log)
    """)


@pytest.mark.parametrize("stored", ["syn-code", "SYN-CODE"])
def test_import_rollback_collision_and_replay(pending_demo, stored):
    db, actor = pending_demo

    async def verify():
        async with connect(db.admin_url) as conn:
            grades = await conn.fetch(
                "SELECT number FROM grades WHERE status='published' ORDER BY number"
            )
            assert [g[0] for g in grades] == list(range(1, 11))
            before = await state(conn)
            dry = await attempt(db, actor, stored, dry=True)
            assert dry.dry_run and dry.chapter_action == "created"
            assert dry.concepts[0].placement == "added"
            assert dry.concepts[0].warnings == ["Replace the placeholder video id."]
            assert await state(conn) == before
            created = await attempt(db, actor, stored)
            assert created.count("create") == 1
            after = await state(conn)
            assert after[2] == [stored]
            with pytest.raises(ci.ImportRefusedError, match="exact stored spelling"):
                await attempt(db, actor, "another-item", stored.swapcase())
            assert await state(conn) == after
            replay = await attempt(db, actor, stored)
            assert replay.count("unchanged") == 1 and replay.concepts[0].placement == "kept"
            assert await state(conn) == after

    asyncio.run(verify())


@pytest.mark.parametrize("table", ["chapters", "concepts"])
def test_shared_import_refuses_tenant_records(pending_demo, table):
    db, actor = pending_demo

    async def verify():
        async with connect(db.admin_url) as conn:
            await attempt(db, actor, "syn-tenant")
            await conn.execute(
                f"UPDATE {table} SET organization_id="
                "(SELECT id FROM organizations WHERE slug='demo-school')"
            )
            before = await state(conn)
            with pytest.raises(ci.ImportRefusedError, match="tenant"):
                await attempt(db, actor, "syn-tenant")
            assert await state(conn) == before

    asyncio.run(verify())


def test_concurrent_case_variants_serialize_through_commit(pending_demo, monkeypatch):
    db, actor = pending_demo
    original = ci._write_lesson

    async def verify():
        inserted = asyncio.Event()
        release = asyncio.Event()

        async def pause_after_insert(*args, **kwargs):
            inserted.set()
            await release.wait()
            return await original(*args, **kwargs)

        monkeypatch.setattr(ci, "_write_lesson", pause_after_insert)
        async with connect(db.admin_url) as conn:
            first = asyncio.create_task(attempt(db, actor, "SYN-RACE"))
            tasks = [first]
            try:
                await asyncio.wait_for(inserted.wait(), timeout=10)
                tasks.append(asyncio.create_task(attempt(db, actor, "syn-race")))
                # Independent session sees a holder and a blocked importer while
                # the first insert is still uncommitted. No scheduling guess.
                async with asyncio.timeout(10):
                    while not await conn.fetchval("""
                        SELECT count(*) FILTER (WHERE granted) = 1
                           AND count(*) FILTER (WHERE NOT granted) = 1
                        FROM pg_locks WHERE locktype='advisory' AND classid=611 AND objid=1
                          AND database=(SELECT oid FROM pg_database
                                        WHERE datname=current_database())
                    """):
                        await asyncio.sleep(0.02)
                assert (await state(conn))[2] is None
            finally:
                release.set()
                results = await asyncio.gather(*tasks, return_exceptions=True)
            winner, loser = results
            assert isinstance(winner, ci.ImportSummary) and winner.count("create") == 1
            assert isinstance(loser, ci.ImportRefusedError) and "by case" in str(loser)
            assert (await state(conn))[2] == ["SYN-RACE"]

    asyncio.run(verify())
