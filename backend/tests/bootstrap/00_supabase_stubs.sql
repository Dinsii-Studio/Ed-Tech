-- Supabase-like platform for plain PostgreSQL 17 (Manual §7.3a, step 2).
--
-- LOCAL AND CI ONLY. Never run this against a Supabase project: Supabase
-- already provides these objects, and this file would conflict with them.
--
-- Run as a SUPERUSER, once per database. The superuser plays Supabase's own
-- `supabase_admin`. Idempotent: safe to re-run on the same cluster and database.
--
-- What it reproduces (docs/db/supabase-provisioning.md, "Emulation"):
-- * The Supabase API roles anon, authenticated and service_role.
-- * Schema auth owned by the platform superuser, table auth.users owned by
--   supabase_auth_admin. Foreign-key checks against auth.users run as that
--   owner, which therefore needs USAGE on auth (as on Supabase).
-- * supabase_postgres_emu: a stand-in for Supabase's `postgres` administrator.
--   It is NOT a superuser and has no BYPASSRLS; it has CREATEROLE, CREATE on
--   this database WITHOUT grant option, USAGE and CREATE on schema public WITH
--   grant option, USAGE on auth WITHOUT grant option, and SELECT and
--   REFERENCES on auth.users WITHOUT grant option. The test harness and CI run
--   scripts/db_bootstrap.sql as this role, so anything that would need a
--   superuser on Supabase fails here too. Its password is set by the harness.
--   (The real values on a Supabase project are what
--   scripts/supabase_preflight_readonly.sql reports.)

DO $$
BEGIN
    IF to_regrole('anon') IS NULL THEN
        CREATE ROLE anon NOLOGIN;
    END IF;
    IF to_regrole('authenticated') IS NULL THEN
        CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF to_regrole('service_role') IS NULL THEN
        -- On Supabase this role has BYPASSRLS. The stub does not, because no
        -- local code may rely on it; the migrations revoke its table rights anyway.
        CREATE ROLE service_role NOLOGIN;
    END IF;
    IF to_regrole('supabase_auth_admin') IS NULL THEN
        CREATE ROLE supabase_auth_admin NOLOGIN NOINHERIT;
    END IF;
    IF to_regrole('supabase_postgres_emu') IS NULL THEN
        CREATE ROLE supabase_postgres_emu LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS
            NOCREATEDB NOREPLICATION;
    END IF;
    EXECUTE format('GRANT CONNECT, CREATE ON DATABASE %I TO supabase_postgres_emu',
                   current_database());
END
$$;

GRANT USAGE, CREATE ON SCHEMA public TO supabase_postgres_emu WITH GRANT OPTION;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO supabase_auth_admin, supabase_postgres_emu;

-- Minimal stand-in for Supabase's auth.users. Only the primary key is needed:
-- identity_anchor.auth_users(id) references it.
CREATE TABLE IF NOT EXISTS auth.users (
    id uuid PRIMARY KEY
);
ALTER TABLE auth.users OWNER TO supabase_auth_admin;
GRANT SELECT, REFERENCES ON auth.users TO supabase_postgres_emu;
