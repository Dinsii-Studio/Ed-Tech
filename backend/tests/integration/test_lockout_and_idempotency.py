"""Login lockout counters and idempotency reservations, as dinsii_api -> dinsii_system."""

from __future__ import annotations

from collections.abc import AsyncIterator
from uuid import uuid4

import pytest

from app.core.config import Settings
from app.db.session import Database
from app.domain.identity.login_lockout import (
    IP_MAX_FAILURES,
    USERNAME_MAX_FAILURES,
    LoginLockout,
    username_bucket,
)
from app.domain.platform.idempotency import (
    Claimed,
    Conflict,
    IdempotencyStore,
    InProgress,
    Replay,
)
from tests.integration.conftest import DbHandle, connect

pytestmark = pytest.mark.integration

KEY = b"synthetic-lockout-hmac-key-0123456789"  # invented, test only


@pytest.fixture
async def database(migrated: DbHandle) -> AsyncIterator[Database]:
    settings = Settings(_env_file=None, environment="test", database_url_api=migrated.api_url)
    db = Database.from_settings(settings)
    try:
        yield db
    finally:
        await db.dispose()


def _ip() -> str:
    return f"198.51.100.{uuid4().int % 250}-{uuid4()}"  # unique bucket per test


async def test_username_locks_after_the_threshold(database: Database) -> None:
    lockout = LoginLockout(database, KEY)
    username, ip = f"syn_{uuid4().hex[:8]}", _ip()
    assert await lockout.retry_after_seconds(username, ip) is None

    for attempt in range(1, USERNAME_MAX_FAILURES):
        counts = await lockout.record_failure(username, ip)
        assert counts.username_attempts == attempt
        assert await lockout.retry_after_seconds(username, ip) is None

    await lockout.record_failure(username, ip)
    retry = await lockout.retry_after_seconds(username, ip)
    assert retry is not None and 800 < retry <= 900
    # Case and surrounding spaces do not escape the lock.
    assert await lockout.retry_after_seconds(f"  {username.upper()} ", _ip()) is not None


async def test_success_resets_the_username_bucket(database: Database, migrated: DbHandle) -> None:
    lockout = LoginLockout(database, KEY)
    username, ip = f"syn_{uuid4().hex[:8]}", _ip()
    for _ in range(USERNAME_MAX_FAILURES):
        await lockout.record_failure(username, ip)
    await lockout.reset(username)
    assert await lockout.retry_after_seconds(username, ip) is None

    async with connect(migrated.admin_url) as conn:
        remaining = await conn.fetchval(
            "SELECT count(*) FROM login_attempts WHERE bucket = $1", username_bucket(username, KEY)
        )
        raw = await conn.fetchval(
            "SELECT count(*) FROM login_attempts WHERE bucket LIKE '%' || $1 || '%'", username
        )
    assert remaining == 0
    assert raw == 0  # buckets never contain the raw username


async def test_ip_locks_across_usernames(database: Database) -> None:
    lockout = LoginLockout(database, KEY)
    ip = _ip()
    for _ in range(IP_MAX_FAILURES):
        await lockout.record_failure(f"syn_{uuid4().hex[:8]}", ip)
    assert await lockout.retry_after_seconds(f"syn_{uuid4().hex[:8]}", ip) is not None


async def test_claim_replay_and_conflict(database: Database) -> None:
    store = IdempotencyStore(database)
    user, key, route = uuid4(), uuid4(), "POST /parents/children"
    payload = {"display_name": "Kid"}

    claimed = await store.claim(user, route, key, payload)
    assert isinstance(claimed, Claimed)
    assert isinstance(await store.claim(user, route, key, payload), InProgress)
    assert isinstance(await store.claim(user, route, key, {"display_name": "Other"}), Conflict)

    async with database.anonymous() as session:
        await IdempotencyStore.complete_in(session, claimed.reservation_id, 201, {"id": "x"})

    replay = await store.claim(user, route, key, payload)
    assert replay == Replay(response_status=201, response_body={"id": "x"})
    # Another user with the same key gets an independent reservation.
    assert isinstance(await store.claim(uuid4(), route, key, payload), Claimed)


async def test_completion_rolls_back_with_the_main_transaction(database: Database) -> None:
    store = IdempotencyStore(database)
    user, key = uuid4(), uuid4()
    claimed = await store.claim(user, "r", key, {})
    assert isinstance(claimed, Claimed)

    with pytest.raises(RuntimeError):
        async with database.anonymous() as session:
            await IdempotencyStore.complete_in(session, claimed.reservation_id, 201, {})
            raise RuntimeError("the main work failed")

    assert isinstance(await store.claim(user, "r", key, {}), InProgress)


async def test_failed_and_abandoned_reservations_are_reclaimed(
    database: Database, migrated: DbHandle
) -> None:
    store = IdempotencyStore(database)
    user = uuid4()

    failed_key = uuid4()
    first = await store.claim(user, "r", failed_key, {})
    assert isinstance(first, Claimed)
    await store.fail(first.reservation_id)
    assert await store.claim(user, "r", failed_key, {}) == first

    abandoned_key = uuid4()
    stale = await store.claim(user, "r", abandoned_key, {})
    assert isinstance(stale, Claimed)
    async with connect(migrated.admin_url) as conn:
        await conn.execute(
            "UPDATE idempotency_keys SET created_at = now() - interval '2 minutes' WHERE id = $1",
            stale.reservation_id,
        )
    assert await store.claim(user, "r", abandoned_key, {}) == stale
