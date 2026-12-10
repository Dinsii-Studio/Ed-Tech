"""The SQLAlchemy models mirror the migrated schema (migrations are the source of truth).

Compares every mapped table's column names, nullability and base types with
the database built by `alembic upgrade head`. The ORM never creates tables.
"""

from __future__ import annotations

import asyncpg
import pytest
from sqlalchemy.dialects import postgresql

import app.db.orm  # noqa: F401  (registers every model)
from app.db.base import Base
from tests.integration.conftest import DbHandle, connect

pytestmark = pytest.mark.integration

COLUMNS_SQL = """
SELECT c.relname AS table_name, a.attname AS column_name, NOT a.attnotnull AS nullable,
       format_type(a.atttypid, NULL) AS data_type
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
  AND a.attnum > 0 AND NOT a.attisdropped AND c.relname <> 'alembic_version'
"""

# How SQLAlchemy's PostgreSQL types render vs. format_type() names.
_ALIASES = {
    "TIMESTAMP WITH TIME ZONE": "timestamp with time zone",
    "VARCHAR": "text",
    "TEXT": "text",
    "UUID": "uuid",
    "BOOLEAN": "boolean",
    "INTEGER": "integer",
    "BIGINT": "bigint",
    "SMALLINT": "smallint",
    "JSONB": "jsonb",
    "BYTEA": "bytea",
    "INET": "inet",
    "DATE": "date",
}


def _orm_type(column: object) -> str:
    rendered = column.type.compile(dialect=postgresql.dialect())  # type: ignore[attr-defined]
    base = rendered.split("(")[0].strip()
    return _ALIASES.get(base, base.lower())


async def _database_columns(url: str) -> dict[str, dict[str, tuple[bool, str]]]:
    async with connect(url) as conn:
        rows: list[asyncpg.Record] = await conn.fetch(COLUMNS_SQL)
    tables: dict[str, dict[str, tuple[bool, str]]] = {}
    for row in rows:
        tables.setdefault(row["table_name"], {})[row["column_name"]] = (
            row["nullable"],
            row["data_type"],
        )
    return tables


async def test_every_table_has_a_model(migrated: DbHandle) -> None:
    database = await _database_columns(migrated.admin_url)
    assert set(Base.metadata.tables) == set(database)


async def test_models_match_columns_nullability_and_types(migrated: DbHandle) -> None:
    database = await _database_columns(migrated.admin_url)
    problems: list[str] = []
    for name, table in Base.metadata.tables.items():
        actual = database.get(name, {})
        mapped = {column.name: column for column in table.columns}
        for missing in sorted(set(actual) - set(mapped)):
            problems.append(f"{name}.{missing}: in the database, not in the model")
        for extra in sorted(set(mapped) - set(actual)):
            problems.append(f"{name}.{extra}: in the model, not in the database")
        for column_name in sorted(set(mapped) & set(actual)):
            nullable, data_type = actual[column_name]
            column = mapped[column_name]
            if bool(column.nullable) != nullable:
                problems.append(
                    f"{name}.{column_name}: nullable model={column.nullable} db={nullable}"
                )
            if _orm_type(column) != data_type:
                problems.append(
                    f"{name}.{column_name}: type model={_orm_type(column)} db={data_type}"
                )
    assert problems == []
