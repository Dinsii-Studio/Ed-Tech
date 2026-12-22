"""Local end-to-end stack: real FastAPI + real PostgreSQL 17 (RLS on) + test tokens.

NOT FOR ANY SHARED OR HOSTED ENVIRONMENT. It creates a throwaway database on a
loopback PostgreSQL, migrates it, seeds the synthetic world (no real people),
and serves the API on 127.0.0.1 with a locally generated signing key that only
this process trusts. Tokens for the synthetic users are written to a JSON file
so that a frontend test (the CMS's tests/e2e/cms_backend_flow.mjs) can call the
API exactly as the browser would.

Usage (PowerShell or bash; the admin URL must be loopback, as in tests/integration):
    DINSII_TEST_PG_ADMIN_URL=postgresql://<superuser>:<pw>@127.0.0.1:55432/postgres \
    python -m tests.e2e.local_stack --port 8765 --tokens <scratch>/tokens.json \
        --cors-origin http://127.0.0.1:8000

Stop with Ctrl+C; the database is dropped on exit.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import secrets
from dataclasses import asdict
from pathlib import Path

import uvicorn
from alembic import command

from app.core.config import Settings
from app.db.session import Database
from app.main import create_app
from app.services.auth import SupabaseAuthService
from tests.auth_helpers import FakeJWKS, create_access_token, generate_ec_keypair
from tests.integration.conftest import Passwords, _admin_url, _create_database, _drop_database
from tests.integration.world import seed_world

TOKEN_USERS = ("editor", "publisher", "super_admin", "parent_a", "child_a_user", "stranger")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--tokens", type=Path, required=True)
    parser.add_argument("--cors-origin", default="http://127.0.0.1:8000")
    args = parser.parse_args()

    admin = _admin_url()  # loopback-only and never Supabase (same guard as the test suite)
    passwords = Passwords(
        migrator=secrets.token_hex(24),
        api=secrets.token_hex(24),
        platform_admin=secrets.token_hex(24),
    )
    handle = asyncio.run(_create_database(admin, passwords))
    try:
        command.upgrade(handle.alembic_config(), "head")
        world = asyncio.run(seed_world(handle.admin_url, second_lesson=True))

        settings = Settings(
            _env_file=None,
            # A local stack: development, so /docs and /openapi.json are served
            # (cms/tests/e2e/cms_backend_flow.js checks both). Otherwise it
            # behaves exactly like "test".
            environment="development",
            cors_origins=[args.cors_origin],
            supabase_url="https://local-e2e.supabase.co",
            database_url_api=handle.api_url,
        )
        jwks = FakeJWKS()
        key = generate_ec_keypair()
        jwks.add_key(key, key_id="local-e2e")
        tokens = {
            name: create_access_token(
                key,
                settings,
                key_id="local-e2e",
                subject=str(getattr(world, name)),
                email=f"{name}@example.test",
                expires_in=3600,
            )
            for name in TOKEN_USERS
        }
        args.tokens.write_text(
            json.dumps(
                {
                    "api": f"http://127.0.0.1:{args.port}",
                    "tokens": tokens,
                    "world": {k: str(v) for k, v in asdict(world).items()},
                    "database": handle.name,
                }
            ),
            encoding="utf-8",
        )
        app = create_app(
            settings,
            auth_service=SupabaseAuthService(settings, jwks_fetcher=jwks),
            database=Database.from_settings(settings),
        )
        print(f"Local E2E API on http://127.0.0.1:{args.port} (database {handle.name})", flush=True)
        uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")
    finally:
        asyncio.run(_drop_database(admin, handle.name))
        print(f"Dropped {handle.name}", flush=True)


if __name__ == "__main__":
    main()
