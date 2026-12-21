"""Seed synthetic demo data: reference data, a demo organization and fake students.

    python scripts/seed_demo.py --actor <super_admin profile uuid> [--students 12] [--dry-run]

Creates only what is missing, so it is safe to run again (see
app/domain/platform/demo_seed.py):

* board CBSE, grades 1-10, language en and subject English, published (what
  scripts/import_content.py and the students need);
* the institute organization "Demo School (synthetic)" (slug demo-school);
* --students fake students, "Demo Student 01".."NN", grade 8, CBSE, English,
  in that organization. They have no login (students.user_id is NULL, which the
  schema allows), no guardian, no date of birth and no contact data, and stay
  pending_consent. Nobody needs to be created in the Supabase dashboard for them.

Which database role, and why
----------------------------
It runs as **dinsii_api** (least privilege), with app.user_id set to the --actor,
who must be an active super_admin:

* reference rows are written as dinsii_api under the same RLS policies as the CMS
  (content staff write; only a publisher writes 'published');
* the organization, the students and the audit rows go through dinsii_system
  (SET LOCAL ROLE), the only role with those write grants; migration 006 limits
  the organization insert to type 'institute' and a super_admin caller;
* every created row gets an audit_log row.

It must not run as dinsii_migrator (DDL only; it sees no rows under FORCE RLS),
as postgres or any administrator (they bypass RLS on Supabase and the settings
refuse them), or with a Supabase service-role key (not a database password; the
settings refuse it).

Connection: DINSII_DATABASE_URL_API only, through the API's Settings. No keys in
this file. Intended for local and demo databases; do not point it at a hosted
database without the owner's approval for that run.

Exit codes: 0 done, 1 refused (nothing written), 2 not configured.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from uuid import UUID

from pydantic import ValidationError

from app.core.config import Settings
from app.db.session import Database, ProfileSuspendedError
from app.domain.platform.demo_seed import (
    DEFAULT_STUDENTS,
    SeedRefusedError,
    format_summary,
    run_seed,
)


def _arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Seed synthetic demo data.")
    parser.add_argument(
        "--actor", type=UUID, required=True, help="profile id of an active super_admin"
    )
    parser.add_argument(
        "--students",
        type=int,
        default=DEFAULT_STUDENTS,
        help=f"number of synthetic students (default {DEFAULT_STUDENTS})",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="check everything, write nothing (rolled back)"
    )
    return parser.parse_args(argv)


async def _main(args: argparse.Namespace) -> int:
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
        summary = await run_seed(database, args.actor, students=args.students, dry_run=args.dry_run)
    except SeedRefusedError as error:
        print(f"Refused; nothing was written: {error}", file=sys.stderr)
        return 1
    except ProfileSuspendedError:
        print("Refused; nothing was written: the --actor profile is not active.", file=sys.stderr)
        return 1
    finally:
        await database.dispose()

    print("Note: everything this creates is SYNTHETIC demo data.")
    print(format_summary(summary))
    return 0


def main(argv: list[str] | None = None) -> int:
    return asyncio.run(_main(_arguments(argv)))


if __name__ == "__main__":
    raise SystemExit(main())
