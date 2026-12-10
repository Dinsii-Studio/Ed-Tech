"""Database-backed child-login counters and lockout (Manual §9.5, Review 1 and 13).

Only the database side is implemented. The login route itself
(POST /auth/child-login) needs Supabase Auth's password grant and is blocked
in this milestone (docs/db/INITIAL_AUDIT.md S6). When it is built, it calls:

1. ``retry_after_seconds(...)`` before contacting Auth; if locked, answer 429
   with ``retry_after_s`` and do not call Auth.
2. ``record_failure(...)`` for both buckets on a failed sign-in.
3. ``reset(...)`` for the username bucket on success.

Buckets never hold the raw username or IP: ``child:<hmac>`` and ``ip:<hmac>``,
HMAC-SHA256 under a dedicated server-side key (DINSII_LOGIN_LOCKOUT_HMAC_KEY).
A plain hash would not protect them: the IPv4 space and likely usernames can be
hashed exhaustively. Without the key the identifiers cannot be recomputed, and
there is no unkeyed fallback: a missing or short key is an error.

Key rotation: buckets are derived from the key, so a new key starts every
counter afresh. Active lockouts (at most 15 minutes) and the current window's
failure counts are forgotten, and rows under the old key expire unused (the
system purge may delete them). Rotate outside an active attack.
The thresholds are the Manual's proposals [A] and are configuration candidates.
Counters run as dinsii_system in a short transaction of their own.
"""

from __future__ import annotations

import hashlib
import hmac
import unicodedata
from dataclasses import dataclass

from sqlalchemy import text

from app.core.config import Settings
from app.db.roles import system_role
from app.db.session import Database

WINDOW = "15 minutes"
LOCK_DURATION = "15 minutes"
USERNAME_MAX_FAILURES = 5
IP_MAX_FAILURES = 20

# date_bin gives every caller the same 15-minute window boundaries.
_WINDOW_START = f"date_bin('{WINDOW}', now(), TIMESTAMPTZ '2000-01-01 00:00:00+00')"

RETRY_AFTER_SQL = text(
    """
    SELECT ceil(extract(epoch FROM max(locked_until) - now()))::int
    FROM login_attempts
    WHERE bucket = ANY (:buckets) AND locked_until > now()
    """
)

RECORD_FAILURE_SQL = text(
    f"""
    INSERT INTO login_attempts AS a (bucket, window_start, attempts, locked_until)
    VALUES (:bucket, {_WINDOW_START}, 1,
            CASE WHEN 1 >= :max_failures THEN now() + interval '{LOCK_DURATION}' END)
    ON CONFLICT (bucket, window_start) DO UPDATE
      SET attempts = a.attempts + 1,
          locked_until = CASE
            WHEN a.attempts + 1 >= :max_failures THEN now() + interval '{LOCK_DURATION}'
            ELSE a.locked_until
          END
    RETURNING attempts
    """
)

RESET_SQL = text("DELETE FROM login_attempts WHERE bucket = :bucket")


def normalize_username(username: str) -> str:
    return unicodedata.normalize("NFKC", username).strip().lower()


MIN_KEY_BYTES = 32


class LockoutKeyError(ValueError):
    """The lockout HMAC key is missing or too short. Never contains the key."""


def _require_key(key: bytes | None) -> bytes:
    if not key or len(key) < MIN_KEY_BYTES:
        raise LockoutKeyError(
            f"DINSII_LOGIN_LOCKOUT_HMAC_KEY must be configured with at least "
            f"{MIN_KEY_BYTES} bytes before login lockout can be used."
        )
    return key


def _keyed(key: bytes, kind: str, value: str) -> str:
    # The kind is part of the message, so a username and an IP with the same
    # text never share a digest.
    message = f"{kind}\x00{value}".encode()
    return hmac.new(_require_key(key), message, hashlib.sha256).hexdigest()


def username_bucket(username: str, key: bytes) -> str:
    return f"child:{_keyed(key, 'child', normalize_username(username))}"


def ip_bucket(client_ip: str, key: bytes) -> str:
    return f"ip:{_keyed(key, 'ip', client_ip.strip())}"


@dataclass(frozen=True)
class FailureCounts:
    username_attempts: int
    ip_attempts: int


class LoginLockout:
    def __init__(self, database: Database, key: bytes | None) -> None:
        self._database = database
        self._key = _require_key(key)

    @classmethod
    def from_settings(cls, database: Database, settings: Settings) -> LoginLockout:
        """Fails closed (LockoutKeyError) when the key is not configured."""
        return cls(database, settings.login_lockout_key)

    async def retry_after_seconds(self, username: str, client_ip: str) -> int | None:
        """Seconds until the caller may try again, or None if not locked."""
        buckets = [username_bucket(username, self._key), ip_bucket(client_ip, self._key)]
        async with self._database.anonymous() as session, system_role(session):
            value = (await session.execute(RETRY_AFTER_SQL, {"buckets": buckets})).scalar()
        return max(int(value), 1) if value is not None else None

    async def record_failure(self, username: str, client_ip: str) -> FailureCounts:
        async with self._database.anonymous() as session, system_role(session):
            user_attempts = (
                await session.execute(
                    RECORD_FAILURE_SQL,
                    {
                        "bucket": username_bucket(username, self._key),
                        "max_failures": USERNAME_MAX_FAILURES,
                    },
                )
            ).scalar_one()
            ip_attempts = (
                await session.execute(
                    RECORD_FAILURE_SQL,
                    {"bucket": ip_bucket(client_ip, self._key), "max_failures": IP_MAX_FAILURES},
                )
            ).scalar_one()
        return FailureCounts(username_attempts=user_attempts, ip_attempts=ip_attempts)

    async def reset(self, username: str) -> None:
        async with self._database.anonymous() as session, system_role(session):
            await session.execute(RESET_SQL, {"bucket": username_bucket(username, self._key)})
