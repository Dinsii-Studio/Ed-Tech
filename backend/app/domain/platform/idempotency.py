"""Idempotency reservations (Manual §8.6 "Idempotency middleware flow").

Database side only; no route uses it yet (the first is POST /parents/children,
which is blocked on Supabase Auth). Flow:

1. ``claim()`` in short transaction A: INSERT ... ON CONFLICT DO NOTHING, commit
   at once so the unique index never makes a second request wait.
2. If not inserted: a different request hash -> ``Conflict`` (409
   idempotency_conflict); ``done`` -> ``Replay`` of the stored response;
   ``processing`` younger than 60 s -> ``InProgress`` (409 request_in_progress,
   Retry-After: 1); older -> treated as abandoned and re-claimed.
3. The main transaction B does the work and calls ``complete_in()`` with its own
   session, so the response is stored atomically with the effect.
4. If B fails, ``fail()`` marks the row failed in tiny transaction C; the client
   may retry, and a retry re-claims it.

All statements run as dinsii_system (Manual §8.5a: idempotency_keys).
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.roles import system_role
from app.db.session import Database

ABANDONED_AFTER = "60 seconds"
DEFAULT_TTL = "24 hours"

CLAIM_SQL = text(
    f"""
    INSERT INTO idempotency_keys (user_id, route, key, request_hash, expires_at)
    VALUES (:user_id, :route, :key, :request_hash, now() + interval '{DEFAULT_TTL}')
    ON CONFLICT (user_id, route, key) DO NOTHING
    RETURNING id
    """
)

READ_SQL = text(
    f"""
    SELECT id, request_hash, status, response_status, response_body,
           created_at < now() - interval '{ABANDONED_AFTER}' AS abandoned
    FROM idempotency_keys
    WHERE user_id = :user_id AND route = :route AND key = :key
    FOR UPDATE
    """
)

RECLAIM_SQL = text(
    "UPDATE idempotency_keys SET status = 'processing', created_at = now() WHERE id = :id"
)

COMPLETE_SQL = text(
    """
    UPDATE idempotency_keys
    SET status = 'done', response_status = :response_status,
        response_body = CAST(:response_body AS jsonb)
    WHERE id = :id AND status = 'processing'
    """
)

FAIL_SQL = text(
    "UPDATE idempotency_keys SET status = 'failed' WHERE id = :id AND status = 'processing'"
)


@dataclass(frozen=True)
class Claimed:
    reservation_id: UUID


@dataclass(frozen=True)
class Replay:
    response_status: int
    response_body: Any


@dataclass(frozen=True)
class InProgress:
    pass


@dataclass(frozen=True)
class Conflict:
    pass


ClaimOutcome = Claimed | Replay | InProgress | Conflict


def request_hash(payload: Any) -> bytes:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).digest()


class IdempotencyStore:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def claim(self, user_id: UUID, route: str, key: UUID, payload: Any) -> ClaimOutcome:
        digest = request_hash(payload)
        params = {"user_id": user_id, "route": route, "key": key}
        async with self._database.anonymous() as session, system_role(session):
            new_id = (
                await session.execute(CLAIM_SQL, {**params, "request_hash": digest})
            ).scalar_one_or_none()
            if new_id is not None:
                return Claimed(reservation_id=new_id)

            row = (await session.execute(READ_SQL, params)).mappings().one()
            if bytes(row["request_hash"]) != digest:
                return Conflict()
            if row["status"] == "done":
                return Replay(
                    response_status=row["response_status"],
                    response_body=row["response_body"],
                )
            if row["status"] == "processing" and not row["abandoned"]:
                return InProgress()
            # failed, or processing but abandoned: re-claim.
            await session.execute(RECLAIM_SQL, {"id": row["id"]})
            return Claimed(reservation_id=row["id"])

    @staticmethod
    async def complete_in(
        session: AsyncSession, reservation_id: UUID, response_status: int, response_body: Any
    ) -> None:
        """Store the response inside the caller's main transaction (step 3)."""
        async with system_role(session):
            await session.execute(
                COMPLETE_SQL,
                {
                    "id": reservation_id,
                    "response_status": response_status,
                    "response_body": json.dumps(response_body, default=str),
                },
            )

    async def fail(self, reservation_id: UUID) -> None:
        async with self._database.anonymous() as session, system_role(session):
            await session.execute(FAIL_SQL, {"id": reservation_id})
