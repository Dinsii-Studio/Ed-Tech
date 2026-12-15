"""A comparable picture of the Dinsii catalog (schemas public and app), read as the superuser.

Used by T01 (a second upgrade is identical to the first) and T13 (the
catalog after downgrading 007 equals 006). Object identifiers are replaced by
names, so two databases built the same way give equal snapshots.
"""

from __future__ import annotations

import asyncpg

SCHEMAS = "('public', 'app')"

QUERIES = {
    "relations": f"""
        SELECT c.relname, c.relkind, pg_get_userbyid(c.relowner) AS owner,
               c.relacl::text AS acl, c.relrowsecurity, c.relforcerowsecurity,
               c.reloptions::text AS options
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN {SCHEMAS}
    """,
    "columns": f"""
        SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS type,
               a.attnotnull, a.attacl::text AS acl,
               pg_get_expr(d.adbin, d.adrelid) AS default_expr
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname IN {SCHEMAS} AND a.attnum > 0 AND NOT a.attisdropped
    """,
    "constraints": f"""
        SELECT c.conrelid::regclass::text AS relation, c.conname,
               pg_get_constraintdef(c.oid) AS definition, c.condeferrable, c.condeferred
        FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname IN {SCHEMAS}
    """,
    "indexes": f"""
        SELECT i.indexrelid::regclass::text AS name, pg_get_indexdef(i.indexrelid) AS definition
        FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN {SCHEMAS}
    """,
    "policies": f"""
        SELECT p.polrelid::regclass::text AS relation, p.polname, p.polcmd, p.polpermissive,
               (SELECT string_agg(r::regrole::text, ',' ORDER BY r::regrole::text)
                FROM unnest(p.polroles) r) AS roles,
               pg_get_expr(p.polqual, p.polrelid) AS using_expr,
               pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN {SCHEMAS}
    """,
    "functions": f"""
        SELECT p.oid::regprocedure::text AS signature, pg_get_userbyid(p.proowner) AS owner,
               p.proacl::text AS acl, p.prosecdef, p.proconfig::text AS config,
               md5(p.prosrc) AS body
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN {SCHEMAS}
    """,
    "triggers": f"""
        SELECT t.tgrelid::regclass::text AS relation, t.tgname,
               t.tgfoid::regprocedure::text AS function, t.tgtype, t.tgenabled,
               t.tgdeferrable, t.tginitdeferred
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN {SCHEMAS} AND NOT t.tgisinternal
    """,
    "views": f"""
        SELECT c.relname, pg_get_viewdef(c.oid) AS definition
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN {SCHEMAS} AND c.relkind IN ('v', 'm')
    """,
}

Snapshot = dict[str, list[tuple[object, ...]]]


async def snapshot(admin_url: str) -> Snapshot:
    conn = await asyncpg.connect(admin_url)
    try:
        result: Snapshot = {}
        for name, sql in QUERIES.items():
            rows = await conn.fetch(sql)
            result[name] = sorted((tuple(row) for row in rows), key=repr)
        return result
    finally:
        await conn.close()


def differences(before: Snapshot, after: Snapshot) -> dict[str, dict[str, list[object]]]:
    """Per section, the rows only in ``before`` ("missing") and only in ``after`` ("extra")."""
    found: dict[str, dict[str, list[object]]] = {}
    for name in QUERIES:
        old, new = set(before[name]), set(after[name])
        if old != new:
            found[name] = {
                "missing": sorted(old - new, key=repr),
                "extra": sorted(new - old, key=repr),
            }
    return found
