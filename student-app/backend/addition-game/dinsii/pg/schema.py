"""Run the Alembic migrations programmatically (tests, migrate tool)."""

from __future__ import annotations

from pathlib import Path

from .db import parse_url, require_loopback

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"
HEAD = "0001_learning_core"


def _config(url: str):
    from alembic.config import Config

    require_loopback(parse_url(url))
    cfg = Config()
    cfg.set_main_option("script_location", str(MIGRATIONS_DIR))
    cfg.attributes["dinsii_url"] = url  # not via set_main_option: no %-interpolation of passwords
    cfg.attributes["configure_logging"] = False
    return cfg


def upgrade(url: str, revision: str = "head") -> None:
    from alembic import command
    command.upgrade(_config(url), revision)


def downgrade(url: str, revision: str = "base") -> None:
    from alembic import command
    command.downgrade(_config(url), revision)


def current_revision(conn) -> str | None:
    """The applied revision, read with a pg8000.native connection."""
    exists = conn.run("SELECT to_regclass('public.alembic_version') IS NOT NULL")[0][0]
    if not exists:
        return None
    rows = conn.run("SELECT version_num FROM alembic_version")
    return rows[0][0] if rows else None
