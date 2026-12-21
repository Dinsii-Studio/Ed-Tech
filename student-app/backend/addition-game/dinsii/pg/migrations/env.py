"""Alembic environment for the Dinsii PostgreSQL schema (explicit SQL only;
no ORM metadata). The URL comes from the Alembic config (set by
dinsii.pg.schema) or from DINSII_DATABASE_URL."""

import logging.config
import os

from alembic import context
from sqlalchemy import create_engine, pool

from dinsii.pg.db import parse_url, require_loopback

config = context.config
if config.config_file_name is not None and config.attributes.get("configure_logging", True):
    logging.config.fileConfig(config.config_file_name, disable_existing_loggers=False)

raw_url = config.attributes.get("dinsii_url") or os.environ.get("DINSII_DATABASE_URL", "")
if not raw_url:
    raise SystemExit("Set DINSII_DATABASE_URL (postgresql://user:password@127.0.0.1:5432/dbname).")
params = parse_url(raw_url)
require_loopback(params)  # Phase 3a: never a network database
url = params.url("postgresql+pg8000")


def run_migrations_offline() -> None:
    context.configure(url=url, target_metadata=None, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(url, poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=None, transactional_ddl=True)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
