"""Alembic environment for the Dinsii database.

Rules (Blueprint §11.5, Manual §7.4, §8):

* Migrations are written by hand. ``target_metadata`` is deliberately ``None``:
  ``--autogenerate`` is not used, so a migration is never generated from models
  without being read. Model-to-database drift is checked by a test instead.
* The connection URL comes only from ``DINSII_DATABASE_URL_MIGRATOR`` (or from
  ``config.attributes["database_url"]`` when tests call Alembic directly). It is
  never read from ``.env`` and never logged.
* Online migrations refuse to run as a superuser or as a role with BYPASSRLS,
  and refuse every role other than ``dinsii_migrator``, so application objects
  are never owned by the wrong role. Migrations 001-004 (upgrade and downgrade)
  and 000 (upgrade) also check the role in SQL themselves, which covers SQL
  rendered with ``--sql`` and run elsewhere.
* ``lock_timeout`` is set for every migration (Manual §8.1 checklist).
* ``alembic_version`` lives in the schema named by ``version_table_schema`` in
  alembic.ini (``public``), passed to both ``configure()`` calls, so it is
  created and found there regardless of the search_path.
* Remote guard (app/core/db_connection.py): a non-loopback host is refused
  unless ``DINSII_ALEMBIC_ALLOW_REMOTE_HOST`` names exactly that host, the host
  is the approved Supabase Session Pooler, the port is 5432 (never the 6543
  transaction pooler) and the user is exactly ``dinsii_migrator.<project-ref>``
  for the project in ``DINSII_SUPABASE_URL`` (process environment only). Any
  remote connection uses verify-full TLS with ``DINSII_DATABASE_SSL_ROOT_CERT``.
  Query parameters in the URL are refused, and so are API keys as passwords.
  Errors never include the URL, user, host or password.
"""

from __future__ import annotations

import asyncio
import os

from alembic import context
from sqlalchemy import pool, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.db_connection import (
    DatabaseConfigError,
    DatabaseTarget,
    asyncpg_connect_args,
    validate_migration_target,
)

MIGRATOR_URL_ENV = "DINSII_DATABASE_URL_MIGRATOR"
MIGRATOR_ROLE = "dinsii_migrator"
MIGRATION_LOCK_TIMEOUT = "5s"
MIGRATION_CONNECT_TIMEOUT_SECONDS = 10.0

config = context.config
target_metadata = None


def _version_table_schema() -> str:
    """The schema of alembic_version, from alembic.ini (``version_table_schema``).

    Alembic only honours it when passed to ``context.configure()``. Naming it
    keeps the table in ``public`` and makes Alembic find it there, whatever the
    session's search_path is. Missing, it fails closed instead of falling back
    to the search_path.
    """
    schema = (config.get_main_option("version_table_schema") or "").strip()
    if not schema:
        raise RuntimeError("Set version_table_schema in alembic.ini (it must be public).")
    return schema


def _migration_target() -> DatabaseTarget:
    raw = config.attributes.get("database_url") or os.environ.get(MIGRATOR_URL_ENV, "")
    if not raw.strip():
        raise RuntimeError(f"Set {MIGRATOR_URL_ENV} to a postgresql:// URL for dinsii_migrator.")
    try:
        return validate_migration_target(raw, environ=os.environ)
    except DatabaseConfigError as exc:
        raise RuntimeError(str(exc)) from None


def run_migrations_offline() -> None:
    """Emit SQL to stdout for review (``alembic upgrade head --sql``)."""
    context.configure(
        url="postgresql+asyncpg://offline/offline",
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        transaction_per_migration=True,
        version_table_schema=_version_table_schema(),
    )
    with context.begin_transaction():
        context.run_migrations()


def _assert_safe_migration_role(connection: Connection) -> None:
    row = connection.execute(
        text(
            "SELECT current_user AS name, r.rolsuper, r.rolbypassrls "
            "FROM pg_roles r WHERE r.rolname = current_user"
        )
    ).one()
    # No override for either check: a superuser or BYPASSRLS role is always
    # refused, and every migration (upgrade and downgrade) runs as the migrator,
    # which owns schema app and every object the migrations create.
    if row.rolsuper or row.rolbypassrls:
        raise RuntimeError(
            f"Refusing to migrate as role {row.name!r}: superuser or BYPASSRLS roles must not "
            "own application objects. Connect as dinsii_migrator."
        )
    if row.name != MIGRATOR_ROLE:
        raise RuntimeError(
            f"Refusing to migrate as role {row.name!r}: migrations run only as "
            f"{MIGRATOR_ROLE}. Connect with DINSII_DATABASE_URL_MIGRATOR "
            f"(on Supabase: {MIGRATOR_ROLE}.<project-ref>)."
        )


def _run_sync(connection: Connection) -> None:
    _assert_safe_migration_role(connection)
    connection.execute(text(f"SET lock_timeout = '{MIGRATION_LOCK_TIMEOUT}'"))
    connection.execute(text("SET TIME ZONE 'UTC'"))
    connection.commit()
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        transaction_per_migration=True,
        version_table_schema=_version_table_schema(),
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    target = _migration_target()
    try:
        connect_args = asyncpg_connect_args(
            target,
            root_cert=os.environ.get("DINSII_DATABASE_SSL_ROOT_CERT"),
            connect_timeout_seconds=MIGRATION_CONNECT_TIMEOUT_SECONDS,
        )
    except DatabaseConfigError as exc:
        raise RuntimeError(str(exc)) from None
    connect_args["server_settings"] = {"application_name": "dinsii-migrator"}
    engine = create_async_engine(
        target.url, poolclass=pool.NullPool, hide_parameters=True, connect_args=connect_args
    )
    try:
        async with engine.connect() as connection:
            await connection.run_sync(_run_sync)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
