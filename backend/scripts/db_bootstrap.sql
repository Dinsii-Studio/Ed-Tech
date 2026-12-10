-- Dinsii database bootstrap (Manual §8.2, design change R-3).
--
-- ONE-TIME, PER ENVIRONMENT. This is not an Alembic migration: it creates
-- login roles, and their credentials must never be stored in a migration.
-- Alembic owns every application table, grant, policy and function after it.
--
-- DO NOT run this against a shared database (Supabase dev, staging or
-- production) without the database owner's explicit approval for that run,
-- and run scripts/supabase_preflight_readonly.sql there first.
--
-- REQUIRES PostgreSQL 16 or later (per-grant INHERIT and SET options). On 15 it
-- stops at its second statement and changes nothing.
--
-- WHO RUNS IT: the environment's administrator. On Supabase that is the
-- `postgres` role, which is NOT a superuser; the script is written for that
-- case and also works for a superuser on plain PostgreSQL. It never needs
-- SUPERUSER, BYPASSRLS, ALTER ROLE ... [NO]SUPERUSER, database-level grants,
-- or any privilege on Supabase's auth schema beyond REFERENCES on auth.users.
--
-- CREDENTIALS: pass SCRAM-SHA-256 verifiers, never plaintext passwords. The
-- plaintext then never reaches the server, its statement log or psql's echo:
--
--   python scripts/scram_verifier.py < migrator.password > migrator.verifier
--   python scripts/scram_verifier.py < api.password      > api.verifier
--   psql "<admin connection>" -v ON_ERROR_STOP=1 \
--        -v migrator_verifier="$(cat migrator.verifier)" \
--        -v api_verifier="$(cat api.verifier)" \
--        -f scripts/db_bootstrap.sql
--
-- On plain PostgreSQL (local or CI), run tests/bootstrap/00_supabase_stubs.sql
-- first, as a superuser, so that auth.users and the Supabase roles exist.
--
-- ATOMIC: everything runs in one transaction. It ends with an assertion block
-- that fails (and so rolls back the whole run) if any expected privilege is
-- missing, including grants that PostgreSQL would otherwise skip with only a
-- WARNING. Nothing is left half-done.
--
-- IDEMPOTENT: a re-run creates nothing twice and does NOT change existing
-- passwords. It does not repair unsafe attributes or memberships of
-- pre-existing roles; it refuses to finish instead, so that a person looks at
-- them.
--
-- NAME RESOLUTION is pinned to pg_catalog for the whole run. dinsii_migrator
-- holds CREATE on schema public, so on a re-run a function or operator it
-- planted there could otherwise be chosen by overload resolution and run with
-- the administrator's rights, or falsify the assertions (CVE-2018-1058).
--
-- Afterwards run docs/db-checks.sql (also a CI test).

\set ON_ERROR_STOP on

-- A missing variable is reported here; psql then leaves ":'name'" unreplaced,
-- the SET LOCAL below fails, and ON_ERROR_STOP exits non-zero before any change.
\if :{?migrator_verifier}
\else
\echo 'error: pass -v migrator_verifier=... (see scripts/scram_verifier.py)'
\endif
\if :{?api_verifier}
\else
\echo 'error: pass -v api_verifier=... (see scripts/scram_verifier.py)'
\endif

BEGIN;

-- Every object below is schema-qualified or lives in pg_catalog; pg_temp is
-- named last so a temporary object can never shadow a catalog one.
SET LOCAL search_path = pg_catalog, pg_temp;
-- Roles created below must not give their creator SET or INHERIT on them,
-- whatever createrole_self_grant the role, database or session sets (PG16+).
SET LOCAL createrole_self_grant = '';

-- Transaction-local hand-off to the DO block below. SET prints nothing back.
SET LOCAL dinsii_bootstrap.migrator_verifier = :'migrator_verifier';
SET LOCAL dinsii_bootstrap.api_verifier = :'api_verifier';

-- 1. Roles, with every safe attribute stated at creation. A non-superuser
--    administrator may state NO* attributes in CREATE ROLE, but may not run
--    ALTER ROLE ... NOSUPERUSER, so attributes are never altered here: the
--    assertion block checks them instead.
DO $roles$
DECLARE
    verifier_pattern constant text :=
        '^SCRAM-SHA-256\$[0-9]+:[A-Za-z0-9+/]+={0,2}\$[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]+={0,2}$';
    migrator_verifier text := current_setting('dinsii_bootstrap.migrator_verifier');
    api_verifier      text := current_setting('dinsii_bootstrap.api_verifier');
BEGIN
    -- Error messages never include the values.
    IF migrator_verifier !~ verifier_pattern OR api_verifier !~ verifier_pattern THEN
        RAISE EXCEPTION 'migrator_verifier and api_verifier must be SCRAM-SHA-256 verifiers '
                        '(scripts/scram_verifier.py); plaintext passwords are refused';
    END IF;
    IF split_part(split_part(migrator_verifier, '$', 2), ':', 1)::int < 4096
       OR split_part(split_part(api_verifier, '$', 2), ':', 1)::int < 4096 THEN
        RAISE EXCEPTION 'SCRAM verifiers must use at least 4096 iterations';
    END IF;
    IF migrator_verifier = api_verifier THEN
        RAISE EXCEPTION 'migrator_verifier and api_verifier must differ';
    END IF;

    -- Owns application objects and runs DDL. Never used at runtime.
    IF to_regrole('dinsii_migrator') IS NULL THEN
        EXECUTE format(
            'CREATE ROLE dinsii_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE '
            'NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD %L', migrator_verifier);
    END IF;

    -- Every API request. Subject to RLS. Never owns objects.
    IF to_regrole('dinsii_api') IS NULL THEN
        EXECUTE format(
            'CREATE ROLE dinsii_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE '
            'NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD %L', api_verifier);
    END IF;

    -- Narrow trusted writes, entered only with SET LOCAL ROLE from dinsii_api.
    IF to_regrole('dinsii_system') IS NULL THEN
        CREATE ROLE dinsii_system NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS NOINHERIT;
    END IF;
END
$roles$;

-- dinsii_api may SET ROLE to dinsii_system but does not inherit its rights.
-- Granted only when the two roles have no membership at all: GRANT on an
-- existing membership would silently rewrite its INHERIT and SET options, and
-- an existing one is for the assertion block to judge, not to repair.
DO $membership$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_auth_members m
                   WHERE m.roleid = 'dinsii_system'::regrole
                     AND m.member = 'dinsii_api'::regrole) THEN
        GRANT dinsii_system TO dinsii_api WITH INHERIT FALSE, SET TRUE;
    END IF;
END
$membership$;

-- Timeouts are role settings, not hopes (Manual T10).
ALTER ROLE dinsii_api SET statement_timeout = '5s';
ALTER ROLE dinsii_api SET lock_timeout = '3s';
ALTER ROLE dinsii_api SET idle_in_transaction_session_timeout = '10s';
-- Takes effect only for sessions that start as dinsii_system. Service code that
-- switches with SET LOCAL ROLE also issues SET LOCAL statement_timeout.
ALTER ROLE dinsii_system SET statement_timeout = '15s';

-- 2. The public schema belongs to the platform; these grants must come from
--    the administrator. Alembic grants everything inside it. If the
--    administrator lacks the grant option these are WARNING-only no-ops, so
--    the assertion block re-checks the resulting privileges.
GRANT USAGE, CREATE ON SCHEMA public TO dinsii_migrator;
GRANT USAGE ON SCHEMA public TO dinsii_api, dinsii_system;

-- 3. Schema "app" holds the helper functions, owned by the migrator. Migration
--    000 only verifies it, so the migrator never needs CREATE on the database.
--    CREATE SCHEMA ... AUTHORIZATION requires being able to SET ROLE to the
--    owner. Since PostgreSQL 16 the creator of a role holds ADMIN on it but not
--    SET, so a SET-only membership is taken for this one statement and given
--    back straight away. A superuser already can, and takes nothing.
DO $app_schema$
DECLARE
    took_set boolean := false;
BEGIN
    IF to_regnamespace('app') IS NULL THEN
        IF NOT pg_has_role(current_user, 'dinsii_migrator', 'SET') THEN
            GRANT dinsii_migrator TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
            took_set := true;
        END IF;
        CREATE SCHEMA app AUTHORIZATION dinsii_migrator;
        IF took_set THEN
            REVOKE dinsii_migrator FROM CURRENT_USER;
        END IF;
    END IF;
    -- An existing schema is never re-owned here: if its owner is wrong, the
    -- assertion block stops the run and a person decides.
END
$app_schema$;

-- 4. Clean-up of grants made by earlier versions of this script (local
--    databases only; on a fresh environment these find nothing to revoke).
DO $cleanup$
BEGIN
    IF has_database_privilege('dinsii_migrator', current_database(), 'CREATE') THEN
        EXECUTE format('REVOKE CREATE ON DATABASE %I FROM dinsii_migrator', current_database());
    END IF;
    IF to_regclass('auth.users') IS NOT NULL
       AND has_table_privilege('dinsii_migrator', 'auth.users', 'REFERENCES') THEN
        REVOKE ALL ON TABLE auth.users FROM dinsii_migrator;
    END IF;
    IF to_regnamespace('auth') IS NOT NULL
       AND has_schema_privilege('dinsii_migrator', 'auth', 'USAGE') THEN
        REVOKE ALL ON SCHEMA auth FROM dinsii_migrator;
    END IF;
END
$cleanup$;

-- 5. Identity anchor (docs/db/identity-anchor.md).
--    Supabase lets a custom role neither reach the auth schema nor reference
--    auth.users. This administrator-owned table carries the only foreign key
--    to auth.users; profiles references it instead (migration 001). Foreign-key
--    checks run as the referenced table's owner, so no Dinsii role needs any
--    privilege on auth, and the chain profiles -> anchor -> auth.users keeps
--    full referential integrity with ON DELETE RESTRICT at both steps.
--
--    Rights, and nothing else:
--      dinsii_migrator  USAGE on the schema, REFERENCES on the table (the FK).
--      dinsii_system    USAGE on the schema, INSERT (id) for the caller's own
--                       id only (policy below). No SELECT, UPDATE or DELETE.
--      dinsii_api       nothing.
--    No runtime role can delete or re-point an anchor, so no account can
--    delete any identity, its own included. Deletion is a lifecycle, not a
--    DELETE: see docs/db/identity-anchor.md.
CREATE SCHEMA IF NOT EXISTS identity_anchor;
CREATE TABLE IF NOT EXISTS identity_anchor.auth_users (
    id         uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE identity_anchor.auth_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_anchor.auth_users FORCE ROW LEVEL SECURITY;

DO $anchor_revoke$
DECLARE
    supabase_role text;
BEGIN
    REVOKE ALL ON SCHEMA identity_anchor FROM PUBLIC;
    REVOKE ALL ON TABLE identity_anchor.auth_users FROM PUBLIC;
    -- Supabase's API roles get nothing, whatever default privileges exist.
    FOREACH supabase_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
        IF to_regrole(supabase_role) IS NOT NULL THEN
            EXECUTE format('REVOKE ALL ON SCHEMA identity_anchor FROM %I', supabase_role);
            EXECUTE format('REVOKE ALL ON TABLE identity_anchor.auth_users FROM %I',
                           supabase_role);
        END IF;
    END LOOP;
END
$anchor_revoke$;

GRANT USAGE ON SCHEMA identity_anchor TO dinsii_migrator, dinsii_system;
GRANT REFERENCES ON TABLE identity_anchor.auth_users TO dinsii_migrator;
GRANT INSERT (id) ON TABLE identity_anchor.auth_users TO dinsii_system;

-- FORCE RLS applies to the owner too, so the administrator states its own
-- access explicitly. The system policy reads the request context directly
-- (the app helpers do not exist yet when this runs): an account may anchor
-- only its own verified id, never another account's.
DROP POLICY IF EXISTS auth_users_administrator ON identity_anchor.auth_users;
CREATE POLICY auth_users_administrator ON identity_anchor.auth_users
    FOR ALL TO CURRENT_USER USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS auth_users_system_insert_own ON identity_anchor.auth_users;
CREATE POLICY auth_users_system_insert_own ON identity_anchor.auth_users
    FOR INSERT TO dinsii_system
    WITH CHECK (id = nullif(current_setting('app.user_id', true), '')::uuid);

-- 6. Assertions. Every problem is collected and reported together; any
--    problem aborts the transaction, so a partial bootstrap cannot be committed.
DO $assert$
DECLARE
    problems text[] := '{}';
    r record;
    usable_by record;
    expected_acl text[];
    actual_acl text[];
    dinsii_roles constant oid[] := ARRAY['dinsii_migrator'::regrole, 'dinsii_api'::regrole,
                                         'dinsii_system'::regrole]::oid[];
BEGIN
    -- Role attributes. Existing roles are judged here, never altered.
    FOR r IN
        SELECT e.rolname, e.can_login, p.oid IS NOT NULL AS present, p.rolcanlogin,
               concat_ws(', ',
                         CASE WHEN p.rolsuper       THEN 'SUPERUSER'   END,
                         CASE WHEN p.rolbypassrls   THEN 'BYPASSRLS'   END,
                         CASE WHEN p.rolcreatedb    THEN 'CREATEDB'    END,
                         CASE WHEN p.rolcreaterole  THEN 'CREATEROLE'  END,
                         CASE WHEN p.rolreplication THEN 'REPLICATION' END,
                         CASE WHEN p.rolinherit     THEN 'INHERIT'     END) AS unsafe
        FROM (VALUES ('dinsii_migrator', true), ('dinsii_api', true),
                     ('dinsii_system', false)) AS e(rolname, can_login)
        LEFT JOIN pg_roles p ON p.rolname = e.rolname
    LOOP
        IF NOT r.present THEN
            problems := problems || format('role %s is missing', r.rolname);
            CONTINUE;
        END IF;
        IF r.unsafe <> '' THEN
            problems := problems || format('role %s has an unsafe attribute: %s',
                                           r.rolname, r.unsafe);
        END IF;
        IF r.rolcanlogin IS DISTINCT FROM r.can_login THEN
            problems := problems || format('role %s must be %s', r.rolname,
                                           CASE WHEN r.can_login THEN 'LOGIN' ELSE 'NOLOGIN' END);
        END IF;
    END LOOP;

    -- Memberships, in both directions. pg_auth_members holds one row per
    -- (role, member, grantor), and every row counts.
    --   Required:  dinsii_api -> dinsii_system with SET, and without INHERIT
    --              or ADMIN (ADMIN would let dinsii_api grant itself INHERIT).
    --   Permitted: ADMIN OPTION alone (no INHERIT, no SET) held by a role
    --              administrator (CREATEROLE or SUPERUSER) that is not a Dinsii
    --              role. PostgreSQL 16+ records the creator of a role this way,
    --              so Supabase's `postgres` necessarily holds it on all three
    --              roles; it is how the platform administrator manages them.
    --              It confers none of the role's privileges and no SET ROLE.
    --              Every role that could use that ADMIN OPTION (by inheriting
    --              from the holder, or by SET ROLE to a role that does) must be
    --              an administrator as well.
    --   Refused:   everything else. No role, the administrator included, may
    --              inherit or SET ROLE to dinsii_migrator, dinsii_api or
    --              dinsii_system, and no Dinsii role may be a member of any
    --              other role (predefined roles such as pg_read_all_data too).
    IF NOT EXISTS (SELECT 1 FROM pg_auth_members m
                   WHERE m.roleid = 'dinsii_system'::regrole
                     AND m.member = 'dinsii_api'::regrole) THEN
        problems := problems || 'dinsii_api is not a member of dinsii_system'::text;
    ELSIF EXISTS (SELECT 1 FROM pg_auth_members m
                  WHERE m.roleid = 'dinsii_system'::regrole
                    AND m.member = 'dinsii_api'::regrole
                    AND (NOT m.set_option OR m.inherit_option OR m.admin_option)) THEN
        problems := problems ||
            'dinsii_api must hold dinsii_system with SET only (no INHERIT, no ADMIN)'::text;
    END IF;
    FOR r IN
        SELECT m.member::regrole::text AS holder, m.roleid::regrole::text AS granted,
               m.member AS holder_oid,
               m.member = ANY (dinsii_roles) AS holder_is_dinsii,
               m.roleid = ANY (dinsii_roles) AS granted_is_dinsii,
               m.admin_option, m.inherit_option, m.set_option,
               (p.rolcreaterole OR p.rolsuper) AS administrator
        FROM pg_auth_members m
        JOIN pg_roles p ON p.oid = m.member
        WHERE (m.member = ANY (dinsii_roles) OR m.roleid = ANY (dinsii_roles))
          AND NOT (m.roleid = 'dinsii_system'::regrole AND m.member = 'dinsii_api'::regrole)
        ORDER BY 1, 2
    LOOP
        IF r.holder_is_dinsii OR NOT r.granted_is_dinsii THEN
            problems := problems || format('unexpected membership: %s is a member of %s',
                                           r.holder, r.granted);
        ELSIF r.inherit_option OR r.set_option THEN
            problems := problems || format(
                'unexpected membership: %s holds %s with %s; only ADMIN OPTION alone is '
                'permitted', r.holder, r.granted,
                concat_ws(' and ', CASE WHEN r.inherit_option THEN 'INHERIT' END,
                                   CASE WHEN r.set_option THEN 'SET' END));
        ELSIF NOT (r.admin_option AND r.administrator) THEN
            problems := problems || format(
                'unexpected membership: %s is a member of %s; only a CREATEROLE or '
                'SUPERUSER administrator may hold ADMIN OPTION alone', r.holder, r.granted);
        ELSE
            -- An ADMIN OPTION can also be used by any role that inherits the
            -- holder's privileges, or that can SET ROLE to a role that does.
            -- Every such role must be an administrator too; otherwise it could
            -- grant itself SET on the Dinsii role.
            FOR usable_by IN
                SELECT p.rolname
                FROM pg_roles p
                WHERE p.oid <> r.holder_oid
                  AND NOT (p.rolcreaterole OR p.rolsuper)
                  AND EXISTS (SELECT 1 FROM pg_roles y
                              WHERE pg_has_role(p.oid, y.oid, 'SET')
                                AND pg_has_role(y.oid, r.holder_oid, 'USAGE'))
                ORDER BY 1
            LOOP
                problems := problems || format(
                    'unexpected membership: %s can use the ADMIN OPTION that %s holds on %s; '
                    'only a CREATEROLE or SUPERUSER administrator may',
                    usable_by.rolname, r.holder, r.granted);
            END LOOP;
        END IF;
    END LOOP;

    -- Role settings.
    IF (SELECT count(*) FROM pg_db_role_setting s, unnest(s.setconfig) AS c(setting)
        WHERE s.setrole = 'dinsii_api'::regrole AND s.setdatabase = 0
          AND c.setting IN ('statement_timeout=5s', 'lock_timeout=3s',
                            'idle_in_transaction_session_timeout=10s')) <> 3 THEN
        problems := problems || 'dinsii_api role timeouts are missing'::text;
    END IF;

    -- Schema public.
    -- (A list such as 'USAGE, CREATE' would mean "either"; check each one.)
    IF NOT has_schema_privilege('dinsii_migrator', 'public', 'USAGE')
       OR NOT has_schema_privilege('dinsii_migrator', 'public', 'CREATE') THEN
        problems := problems || ('dinsii_migrator lacks USAGE and CREATE on schema public '
                                 '(does the administrator hold them WITH GRANT OPTION?)')::text;
    END IF;
    IF NOT has_schema_privilege('dinsii_api', 'public', 'USAGE')
       OR NOT has_schema_privilege('dinsii_system', 'public', 'USAGE') THEN
        problems := problems || 'dinsii_api or dinsii_system lacks USAGE on schema public'::text;
    END IF;

    -- Schema app.
    IF to_regnamespace('app') IS NULL THEN
        problems := problems || 'schema app is missing'::text;
    ELSIF (SELECT nspowner FROM pg_namespace WHERE nspname = 'app')
          <> 'dinsii_migrator'::regrole THEN
        problems := problems || 'schema app is not owned by dinsii_migrator'::text;
    ELSIF EXISTS (SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) a
                  WHERE n.nspname = 'app' AND a.grantee = 0) THEN
        problems := problems || 'PUBLIC holds a privilege on schema app'::text;
    END IF;

    -- No database-level CREATE for any Dinsii role.
    IF has_database_privilege('dinsii_migrator', current_database(), 'CREATE')
       OR has_database_privilege('dinsii_api', current_database(), 'CREATE')
       OR has_database_privilege('dinsii_system', current_database(), 'CREATE') THEN
        problems := problems || 'a dinsii role holds CREATE on the database'::text;
    END IF;

    -- No Dinsii role reaches Supabase's auth schema.
    IF to_regnamespace('auth') IS NULL OR to_regclass('auth.users') IS NULL THEN
        problems := problems || 'auth.users is missing (on plain PostgreSQL run the stubs first)'::text;
    ELSIF has_schema_privilege('dinsii_migrator', 'auth', 'USAGE')
          OR has_schema_privilege('dinsii_api', 'auth', 'USAGE')
          OR has_schema_privilege('dinsii_system', 'auth', 'USAGE') THEN
        problems := problems || 'a dinsii role holds USAGE on schema auth'::text;
    END IF;

    -- Identity anchor: ownership, RLS, foreign key, exact grants, exact policies.
    IF to_regclass('identity_anchor.auth_users') IS NULL THEN
        problems := problems || 'identity_anchor.auth_users is missing'::text;
    ELSE
        IF (SELECT nspowner FROM pg_namespace WHERE nspname = 'identity_anchor')
               <> to_regrole(current_user)
           OR (SELECT relowner FROM pg_class
               WHERE oid = 'identity_anchor.auth_users'::regclass) <> to_regrole(current_user) THEN
            problems := problems || ('identity_anchor and its table must be owned by the '
                                     'administrator running this script')::text;
        END IF;
        IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
                WHERE oid = 'identity_anchor.auth_users'::regclass) THEN
            problems := problems || 'identity_anchor.auth_users must have forced RLS'::text;
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint c
            WHERE c.conrelid = 'identity_anchor.auth_users'::regclass AND c.contype = 'f'
              AND c.confrelid = to_regclass('auth.users') AND c.confdeltype = 'r'
        ) THEN
            problems := problems || ('identity_anchor.auth_users must reference auth.users '
                                     'ON DELETE RESTRICT')::text;
        END IF;

        expected_acl := ARRAY['dinsii_migrator:USAGE', 'dinsii_system:USAGE'];
        SELECT coalesce(array_agg(a.grantee_name || ':' || a.privilege_type ORDER BY 1), '{}')
          INTO actual_acl
        FROM (SELECT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END
                     AS grantee_name, x.privilege_type
              FROM pg_namespace n, aclexplode(n.nspacl) x
              WHERE n.nspname = 'identity_anchor' AND x.grantee <> n.nspowner) a;
        IF actual_acl IS DISTINCT FROM expected_acl THEN
            problems := problems || format('schema identity_anchor grants %s, expected %s',
                                           actual_acl, expected_acl);
        END IF;

        expected_acl := ARRAY['dinsii_migrator:REFERENCES'];
        SELECT coalesce(array_agg(a.grantee_name || ':' || a.privilege_type ORDER BY 1), '{}')
          INTO actual_acl
        FROM (SELECT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END
                     AS grantee_name, x.privilege_type
              FROM pg_class c, aclexplode(c.relacl) x
              WHERE c.oid = 'identity_anchor.auth_users'::regclass
                AND x.grantee <> c.relowner) a;
        IF actual_acl IS DISTINCT FROM expected_acl THEN
            problems := problems || format('identity_anchor.auth_users grants %s, expected %s',
                                           actual_acl, expected_acl);
        END IF;

        expected_acl := ARRAY['id:dinsii_system:INSERT'];
        SELECT coalesce(array_agg(a.attname || ':' || a.grantee_name || ':' || a.privilege_type
                                  ORDER BY 1), '{}')
          INTO actual_acl
        FROM (SELECT att.attname,
                     CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END
                     AS grantee_name, x.privilege_type
              FROM pg_attribute att, aclexplode(att.attacl) x
              WHERE att.attrelid = 'identity_anchor.auth_users'::regclass
                AND att.attacl IS NOT NULL) a;
        IF actual_acl IS DISTINCT FROM expected_acl THEN
            problems := problems || format('identity_anchor.auth_users column grants %s, '
                                           'expected %s', actual_acl, expected_acl);
        END IF;

        SELECT coalesce(array_agg(polname::text ORDER BY 1), '{}') INTO actual_acl
        FROM pg_policy WHERE polrelid = 'identity_anchor.auth_users'::regclass;
        IF actual_acl IS DISTINCT FROM
           ARRAY['auth_users_administrator', 'auth_users_system_insert_own'] THEN
            problems := problems || format('identity_anchor.auth_users has policies %s',
                                           actual_acl);
        END IF;
    END IF;

    IF cardinality(problems) > 0 THEN
        RAISE EXCEPTION 'bootstrap verification failed; nothing was committed'
            USING DETAIL = array_to_string(problems, E'\n');
    END IF;
END
$assert$;

COMMIT;
