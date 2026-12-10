"""Give an existing Supabase Auth user a Dinsii staff profile and role.

    python scripts/provision_staff.py <auth user uuid> --name "Full Name" \
        --role super_admin|content_publisher|content_editor|mentor \
        [--actor <super_admin uuid>] [--dry-run]

The user is created by a person in the Supabase dashboard (Authentication ->
Users -> Add user); copy its UUID here. This script never creates or changes a
Supabase Auth account, password or email.

* The first super_admin of a database is provisioned without --actor (refused
  once any super_admin exists). Every later run needs --actor, the profile id of
  an active super_admin, recorded as the actor in audit_log.
* Any role other than the four above is refused, and so is a deleted or
  suspended profile or a student account.
* Running it again is safe: it adds a missing role, updates the display name,
  and otherwise changes nothing (an audit row records each run).

Which database role, and why
----------------------------
It runs as **dinsii_api**, the API's own role (least privilege), and writes the
profile, role and audit row through dinsii_system with SET LOCAL ROLE, exactly as
POST /api/v1/me/bootstrap does. RLS, column grants, the append-only audit log and
the identity-anchor foreign key to auth.users all apply. See
app/domain/identity/staff_provisioning.py for the steps, including the one
statement that sets the request context to the new user's id (the anchor policy
lets an account anchor only its own id). It must not run as:

* dinsii_migrator: DDL only; under FORCE ROW LEVEL SECURITY with no policies for
  it, it reads and writes no application rows;
* postgres or any administrator: those bypass RLS on Supabase, and the
  connection settings refuse them;
* anything holding a Supabase service-role key: that is not a database password,
  and the settings refuse one used as such.

Connection: DINSII_DATABASE_URL_API only, through the API's Settings (loopback
dinsii_api, or the approved Supabase Session Pooler with verify-full). No keys in
this file. Do not point it at a hosted database without the owner's approval.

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
from app.domain.identity.staff_provisioning import (
    ProvisionRefusedError,
    format_result,
    provision_staff,
    validate_request,
)
from app.domain.policies import PROVISIONABLE_STAFF_ROLES


def _arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Provision a Dinsii staff account.")
    parser.add_argument("user_id", type=UUID, help="the Supabase Auth user's UUID")
    parser.add_argument("--name", required=True, help="display name (1-120 characters)")
    parser.add_argument(
        "--role",
        required=True,
        help="one of: " + ", ".join(sorted(PROVISIONABLE_STAFF_ROLES)),
    )
    parser.add_argument(
        "--actor",
        type=UUID,
        help="profile id of the super_admin doing this (omit only for the first)",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="check everything, write nothing (rolled back)"
    )
    return parser.parse_args(argv)


async def _main(args: argparse.Namespace) -> int:
    try:
        validate_request(args.name, args.role)
    except ProvisionRefusedError as error:
        print(f"Refused: {error}", file=sys.stderr)
        return 1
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
        result = await provision_staff(
            database,
            user_id=args.user_id,
            full_name=args.name,
            role=args.role,
            actor_id=args.actor,
            dry_run=args.dry_run,
        )
    except ProvisionRefusedError as error:
        print(f"Refused; nothing was written: {error}", file=sys.stderr)
        return 1
    except ProfileSuspendedError:
        print("Refused; nothing was written: the profile is not active.", file=sys.stderr)
        return 1
    finally:
        await database.dispose()

    print(format_result(result))
    return 0


def main(argv: list[str] | None = None) -> int:
    return asyncio.run(_main(_arguments(argv)))


if __name__ == "__main__":
    raise SystemExit(main())
