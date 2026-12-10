"""Import lesson content (one chapter per JSON file) into the Dinsii database.

    python scripts/import_content.py content/demo/class8_maths_ch1_rational_numbers.json \
        --actor <profile uuid> [--dry-run]

Which database role, and why
----------------------------
It runs as **dinsii_api**, the API's own role, with ``app.user_id`` set to the
``--actor`` profile, which must hold content_publisher or super_admin. So the
import is subject to exactly the rules the CMS is: RLS, column grants (it never
reads the answer key as dinsii_api), the approval lock of migration 005, and an
audit_log row per change. A publisher is needed because a missing chapter is
created as 'published'. It must not run as:

* dinsii_migrator: it is for DDL only, and with FORCE ROW LEVEL SECURITY and no
  policies for it, it can read and write no application rows anyway;
* postgres or any administrator: those bypass RLS on Supabase, and the
  connection settings refuse them;
* anything holding a Supabase API key: a service-role or anon key is not a
  database password, and the settings refuse one used as such.

Connection
----------
The URL comes only from the environment, through the API's own Settings, so the
same host, user and TLS rules apply (loopback with user ``dinsii_api``, or the
approved Supabase Session Pooler with ``verify-full``)::

    $env:DINSII_DATABASE_URL_API = "postgresql://dinsii_api:<password>@127.0.0.1:55432/dinsii_local"

There are no keys in this file. Do not point it at a hosted database without
the database owner's approval for that run.

Behaviour: see app/domain/cms/content_import.py. ``--dry-run`` performs every
write inside the transaction (so RLS and constraints are checked) and rolls
back. Exit codes: 0 done, 1 file invalid or import refused, 2 not configured.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path
from uuid import UUID

from pydantic import ValidationError

from app.core.config import Settings
from app.db.session import Database, ProfileSuspendedError
from app.domain.cms.content_import import (
    ImportRefusedError,
    format_summary,
    parse_content,
    run_import,
)


def _arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import lesson content from a JSON file.")
    parser.add_argument("file", type=Path, help="content file (format dinsii-content/1)")
    parser.add_argument(
        "--actor",
        type=UUID,
        required=True,
        help="profile id of the content_publisher or super_admin doing the import",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="check everything, write nothing (rolled back)"
    )
    return parser.parse_args(argv)


async def _main(args: argparse.Namespace) -> int:
    try:
        content = parse_content(args.file.read_bytes())
    except (OSError, ValueError, ValidationError) as error:
        # ValidationError messages name fields and rules; the file is the user's own.
        print(f"Invalid content file {args.file.name}:\n{error}", file=sys.stderr)
        return 1

    if content.synthetic:
        print("Note: this file is marked as SYNTHETIC demo content.")

    try:
        settings = Settings()
    except ValidationError as error:
        print(f"Database settings are invalid:\n{error}", file=sys.stderr)
        return 2
    if settings.database_url_api is None:
        print("Set DINSII_DATABASE_URL_API (see the docstring of this script).", file=sys.stderr)
        return 2

    database = Database.from_settings(settings)
    try:
        summary = await run_import(
            database,
            args.actor,
            content,
            source_name=args.file.name,
            dry_run=args.dry_run,
        )
    except ImportRefusedError as error:
        print("Import refused; nothing was written:", file=sys.stderr)
        for problem in error.problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    except ProfileSuspendedError:
        print("Import refused: the --actor profile is not active.", file=sys.stderr)
        return 1
    finally:
        await database.dispose()

    print(format_summary(summary))
    return 0


def main(argv: list[str] | None = None) -> int:
    return asyncio.run(_main(_arguments(argv)))


if __name__ == "__main__":
    raise SystemExit(main())
