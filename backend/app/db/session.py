"""Engine, sessions and the per-request database context.

Conventions (Manual §6.3, §6.4, §9.3):

* T1: one request, one transaction, context statement first.
* T2: the user id is set with ``set_config('app.user_id', :uid, true)``, which is
  transaction-local and discarded at commit or rollback. ``SET`` is never used.
* Step 5: the second statement reads ``profiles.status`` and the caller's roles
  on every request (no role cache, R-7). A suspended profile is refused.
* The service owns the transaction boundary: ``Database.request()`` commits when
  the block exits normally and rolls back on any exception.
* Pooler safety: asyncpg prepared-statement caches are disabled, because the
  Supabase pooler may serve consecutive statements from different server
  connections (Blueprint §11.4). Unique statement names avoid collisions.
* Connection security (host and user allowlist, verify-full TLS with the
  configured Supabase root CA, no API keys as passwords) is validated by
  Settings and applied here through app/core/db_connection.py.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings
from app.core.db_connection import DatabaseTarget, asyncpg_connect_args

SET_CONTEXT_SQL = text("SELECT set_config('app.user_id', :user_id, true)")

# Runs as dinsii_api under RLS: the policies on profiles and user_roles only
# return the caller's own rows.
LOAD_CONTEXT_SQL = text(
    """
    SELECT p.status,
           p.full_name,
           coalesce(
             (SELECT json_agg(json_build_object('role', r.role,
                                                'organization_id', r.organization_id)
                              ORDER BY r.role, r.organization_id)
              FROM user_roles r WHERE r.user_id = p.id),
             '[]'::json) AS roles
    FROM profiles p
    WHERE p.id = app.current_user_id()
    """
)


class ProfileSuspendedError(Exception):
    """The caller's profile exists but is not active."""


@dataclass(frozen=True)
class RoleGrant:
    role: str
    organization_id: UUID


@dataclass
class RequestContext:
    """The open transaction and the facts loaded for this caller."""

    session: AsyncSession
    user_id: UUID
    profile_exists: bool
    full_name: str | None = None
    roles: tuple[RoleGrant, ...] = field(default_factory=tuple)

    def has_role(self, *roles: str) -> bool:
        return any(grant.role in roles for grant in self.roles)

    @property
    def role_names(self) -> frozenset[str]:
        return frozenset(grant.role for grant in self.roles)


def _unique_statement_name() -> str:
    return f"__asyncpg_{uuid4()}__"


def _api_target(settings: Settings) -> DatabaseTarget:
    if settings.database_url_api is None:
        raise RuntimeError("DINSII_DATABASE_URL_API is not configured.")
    # Settings validated this already; validating again keeps create_engine safe
    # even for a Settings object built with model_construct().
    return settings.api_database_target()


def engine_options(settings: Settings) -> dict[str, Any]:
    """Keyword arguments for create_async_engine (except the URL)."""
    target = _api_target(settings)
    connect_args = asyncpg_connect_args(
        target,
        root_cert=settings.database_ssl_root_cert,
        connect_timeout_seconds=settings.database_connect_timeout_seconds,
    )
    connect_args["prepared_statement_name_func"] = _unique_statement_name
    return {
        "pool_size": settings.database_pool_size,
        "max_overflow": settings.database_max_overflow,
        "pool_timeout": settings.database_pool_timeout_seconds,
        "pool_recycle": settings.database_pool_recycle_seconds,
        # Detect connections the pooler closed while idle before handing them out.
        "pool_pre_ping": True,
        # Database errors (and their tracebacks in the logs) must never carry the
        # bound values: names, emails and user ids are personal data.
        "hide_parameters": True,
        "connect_args": connect_args,
    }


def create_engine(settings: Settings) -> AsyncEngine:
    target = _api_target(settings)
    return create_async_engine(target.url, **engine_options(settings))


@dataclass(frozen=True)
class Readiness:
    """What /readyz reports. Never holds hosts, users or error details."""

    role_safe: bool
    tls: bool
    tls_verified: bool
    tls_required: bool

    @property
    def ready(self) -> bool:
        return self.role_safe and (self.tls_verified or not self.tls_required)


def _transport_tls(driver_connection: object) -> tuple[bool, bool]:
    """(TLS in use, peer certificate verified) for an asyncpg connection.

    Reads the client side of the connection, which is the hop that matters
    behind the Supabase pooler (pg_stat_ssl would describe the pooler's own
    link to PostgreSQL). Uses asyncpg's transport; unknown means False.
    """
    transport = getattr(driver_connection, "_transport", None)
    get_extra_info = getattr(transport, "get_extra_info", None)
    if get_extra_info is None:
        return False, False
    ssl_object = get_extra_info("ssl_object")
    if ssl_object is None:
        return False, False
    # getpeercert() is non-empty only when the certificate chain was verified.
    return True, bool(ssl_object.getpeercert())


class Database:
    """Owns the engine. Created at startup, disposed at shutdown."""

    def __init__(self, engine: AsyncEngine, *, tls_required: bool = False) -> None:
        self.engine = engine
        self.tls_required = tls_required
        self._sessionmaker = async_sessionmaker(engine, expire_on_commit=False)

    @classmethod
    def from_settings(cls, settings: Settings) -> Database:
        return cls(
            create_engine(settings),
            tls_required=settings.database_ssl_mode == "verify-full",
        )

    async def dispose(self) -> None:
        await self.engine.dispose()

    @asynccontextmanager
    async def request(self, user_id: UUID) -> AsyncIterator[RequestContext]:
        """Open the request transaction as dinsii_api with the caller's context.

        Raises ``ProfileSuspendedError`` if the profile is not active. A missing
        profile is reported through ``RequestContext.profile_exists``; callers
        other than POST /me/bootstrap and GET /me must refuse it.
        """
        async with self._sessionmaker() as session, session.begin():
            await session.execute(SET_CONTEXT_SQL, {"user_id": str(user_id)})
            row = (await session.execute(LOAD_CONTEXT_SQL)).mappings().first()
            if row is None:
                yield RequestContext(session=session, user_id=user_id, profile_exists=False)
                return
            if row["status"] != "active":
                raise ProfileSuspendedError
            raw_roles = row["roles"]
            if isinstance(raw_roles, str):
                raw_roles = json.loads(raw_roles)
            roles = tuple(
                RoleGrant(role=item["role"], organization_id=UUID(str(item["organization_id"])))
                for item in raw_roles
            )
            yield RequestContext(
                session=session,
                user_id=user_id,
                profile_exists=True,
                full_name=row["full_name"],
                roles=roles,
            )

    @asynccontextmanager
    async def anonymous(self) -> AsyncIterator[AsyncSession]:
        """A transaction with no user context (readiness checks, login counters)."""
        async with self._sessionmaker() as session, session.begin():
            yield session

    async def check_ready(self) -> Readiness:
        """Whether the database answers, the role is safe, and TLS is as required.

        Blueprint §14.3 (1): the API never runs as a superuser or a role that
        bypasses RLS. A misconfigured connection reports "not ready".
        """
        async with self.anonymous() as session:
            row = (
                await session.execute(
                    text(
                        "SELECT r.rolsuper, r.rolbypassrls FROM pg_roles r "
                        "WHERE r.rolname = current_user"
                    )
                )
            ).one()
            raw = await (await session.connection()).get_raw_connection()
            tls, verified = _transport_tls(raw.driver_connection)
            return Readiness(
                role_safe=not (row.rolsuper or row.rolbypassrls),
                tls=tls,
                tls_verified=verified,
                tls_required=self.tls_required,
            )
