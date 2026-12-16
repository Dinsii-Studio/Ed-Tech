-- Dinsii database verification queries (Manual §8.7, extended).
--
-- EVERY CHECK MUST RETURN ZERO ROWS. Any row is a finding.
-- The one exception is marked "-- info:" instead of "-- check:". It lists
-- objects that are not Dinsii's and is for review only: rows there are expected
-- on a shared Supabase database and are not findings.
-- Run it as dinsii_migrator, and only as dinsii_migrator, after
-- `alembic upgrade head`:
--   psql "$DINSII_DATABASE_URL_MIGRATOR" -v ON_ERROR_STOP=1 -f docs/db-checks.sql
-- Do not run it as postgres or another administrator. The checks are written
-- and tested for the migrator's view of the catalogs. dinsii_migrator can create
-- objects in schema public, so an administrator session must not execute
-- anything that role controls, and this file does not claim to rule that out.
--
-- Safety. The two statements below open a READ ONLY transaction and pin
-- search_path for it to pg_catalog, pg_temp; the file ends with ROLLBACK. So:
--   * nothing is written: any write is refused by the server;
--   * an operator, function or cast planted in public (for example
--     =(oid, regrole), which would otherwise win over the catalog operator in
--     the many '...'::regrole comparisons) is never resolved, and pg_temp comes
--     last so a temporary object cannot shadow a catalog;
--   * every non-catalog name below is schema-qualified, so the pin changes no
--     result.
-- The pin covers name resolution only. With ON_ERROR_STOP an error ends the run
-- and the transaction is discarded.
--
-- CI runs each block separately: tests/integration/test_catalog_checks.py splits
-- this file on the "-- check:" and "-- info:" markers and runs every block after
-- the two statements below, then the final ROLLBACK. Keep one statement per
-- block, and no statements between the end of this header and the first marker
-- except those two.
--
-- Scope. On Supabase, schema public is shared with objects Dinsii did not
-- create (for example the legacy attendance tables). Checks that scan public
-- are therefore limited to Dinsii relations, defined by the dinsii_rel CTE that
-- each of them repeats verbatim:
--   a relation in public that is owned by a Dinsii role, OR whose table (the
--   relation itself, the table an index is on, the table that owns a sequence,
--   or the root of a partition tree) is on the explicit Dinsii table list.
-- Either condition is enough. A Dinsii object with the wrong owner is still
-- caught by the list, and a new Dinsii table missing from the list is still
-- caught by its owner (the migrator creates everything). The list must match
-- the tables the migrations create plus alembic_version;
-- tests/unit/test_db_checks_static.py enforces that and that every copy is
-- identical.
--
-- The role, membership and ownership checks (dinsii_roles_missing_or_privileged,
-- system_role_can_log_in, api_system_membership_not_set_only,
-- unexpected_dinsii_role_memberships, runtime_roles_own_objects) are NOT
-- scoped that way: they look at the Dinsii roles themselves, so nothing they
-- find can belong to another application. docs/db/supabase-provisioning.md §5a
-- explains each one.

BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path = pg_catalog, pg_temp;

-- check: tables_without_forced_rls
-- Every Dinsii table and partition in public has RLS enabled AND forced.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT c.relname
FROM pg_class c
WHERE c.oid IN (SELECT oid FROM dinsii_rel)
  AND c.relkind IN ('r', 'p')
  AND c.relname <> 'alembic_version'
  AND NOT (c.relrowsecurity AND c.relforcerowsecurity);

-- check: tables_without_policies
-- RLS with no policy denies everything; that is only intended for partitions,
-- which are reached through their parent.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT c.relname
FROM pg_class c
WHERE c.oid IN (SELECT oid FROM dinsii_rel)
  AND c.relkind IN ('r', 'p')
  AND NOT c.relispartition
  AND c.relname <> 'alembic_version'
  AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid);

-- check: supabase_api_roles_hold_table_rights
-- anon, authenticated, service_role and PUBLIC (grantee 0) hold no rights on
-- Dinsii tables, views or materialized views (the view learner_concept_progress,
-- migration 007, is exposed to the Supabase Data API like a table would be).
-- Read from the ACLs: information_schema only lists grants involving roles the
-- current user belongs to, so it can miss these when run as an administrator.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT c.relname, CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END,
       a.privilege_type
FROM pg_class c
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE c.oid IN (SELECT oid FROM dinsii_rel)
  AND c.relkind IN ('r', 'p', 'v', 'm')
  AND (a.grantee = 0
       OR a.grantee IN (SELECT oid FROM pg_roles
                        WHERE rolname IN ('anon', 'authenticated', 'service_role')));

-- check: column_grants_to_api_roles_or_public
-- Column-level grants on Dinsii relations to the Supabase API roles or PUBLIC
-- (none expected).
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT c.relname, att.attname, a.privilege_type
FROM pg_attribute att
JOIN pg_class c ON c.oid = att.attrelid
CROSS JOIN LATERAL aclexplode(att.attacl) a
WHERE c.oid IN (SELECT oid FROM dinsii_rel)
  AND att.attacl IS NOT NULL
  AND (a.grantee = 0
       OR a.grantee IN (SELECT oid FROM pg_roles
                        WHERE rolname IN ('anon', 'authenticated', 'service_role')));

-- check: partitions_with_direct_grants
-- Nothing is granted on Dinsii partitions directly; access goes through the parent.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT c.relname, CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END,
       a.privilege_type
FROM pg_class c
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE c.oid IN (SELECT oid FROM dinsii_rel) AND c.relispartition AND a.grantee <> c.relowner;

-- check: dinsii_roles_missing_or_privileged
-- Expected: exactly three dinsii_ roles (Manual §8.2; Blueprint §14.7 test 3),
-- each NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION and
-- NOINHERIT, as scripts/db_bootstrap.sql creates and asserts them. One row per
-- role, naming every unsafe attribute. LOGIN is checked by the next block:
-- only dinsii_system must be NOLOGIN (the API and Alembic log in).
SELECT expected.rolname,
       CASE WHEN r.oid IS NULL THEN 'missing'
            ELSE 'unsafe attributes: ' || concat_ws(', ',
                   CASE WHEN r.rolsuper       THEN 'SUPERUSER'   END,
                   CASE WHEN r.rolbypassrls   THEN 'BYPASSRLS'   END,
                   CASE WHEN r.rolcreatedb    THEN 'CREATEDB'    END,
                   CASE WHEN r.rolcreaterole  THEN 'CREATEROLE'  END,
                   CASE WHEN r.rolreplication THEN 'REPLICATION' END,
                   CASE WHEN r.rolinherit     THEN 'INHERIT'     END)
       END AS problem
FROM (VALUES ('dinsii_migrator'), ('dinsii_api'), ('dinsii_system')) AS expected(rolname)
LEFT JOIN pg_roles r ON r.rolname = expected.rolname
WHERE r.oid IS NULL OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb
   OR r.rolreplication OR r.rolinherit
UNION ALL
SELECT r.rolname, 'unexpected dinsii_ role'
FROM pg_roles r
WHERE r.rolname LIKE 'dinsii\_%'
  AND r.rolname NOT IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system');

-- check: system_role_can_log_in
SELECT rolname FROM pg_roles WHERE rolname = 'dinsii_system' AND rolcanlogin;

-- check: api_system_membership_not_set_only
-- dinsii_api may SET ROLE dinsii_system, but must neither inherit its rights
-- nor hold ADMIN OPTION on it (ADMIN would let dinsii_api grant itself
-- INHERIT). pg_auth_members holds one row per grantor and every row counts.
-- No membership at all is a finding too: the API could not enter the role.
SELECT 'missing: dinsii_api is not a member of dinsii_system' AS problem, NULL::text AS grantor
WHERE NOT EXISTS (
  SELECT 1 FROM pg_auth_members m
  WHERE m.roleid = 'dinsii_system'::regrole AND m.member = 'dinsii_api'::regrole)
UNION ALL
SELECT 'options must be SET only, found: ' || concat_ws(', ',
         CASE WHEN m.inherit_option   THEN 'INHERIT'  END,
         CASE WHEN NOT m.set_option   THEN 'no SET'   END,
         CASE WHEN m.admin_option     THEN 'ADMIN'    END),
       m.grantor::regrole::text
FROM pg_auth_members m
WHERE m.roleid = 'dinsii_system'::regrole
  AND m.member = 'dinsii_api'::regrole
  AND (m.inherit_option OR NOT m.set_option OR m.admin_option);

-- check: unexpected_dinsii_role_memberships
-- The bootstrap's membership rules, re-checked after provisioning
-- (docs/db/supabase-provisioning.md §3). Every row of pg_auth_members that
-- involves a Dinsii role, in either direction, other than dinsii_api ->
-- dinsii_system (previous block), must be ADMIN OPTION alone (no INHERIT, no
-- SET) held by a role administrator (CREATEROLE or SUPERUSER) that is not a
-- Dinsii role. PostgreSQL 16+ records a role's creator that way, so Supabase's
-- postgres holds it on all three roles; it confers no privilege and no SET ROLE
-- and is not a finding. Everything else is:
--   * any role that inherits or can SET ROLE to a Dinsii role;
--   * any Dinsii role that is a member of another role (pg_read_all_data and
--     the other predefined roles included);
--   * a non-administrator that can use an administrator's ADMIN OPTION, by
--     inheriting from it or by SET ROLE to a role that does; it could grant
--     itself SET on the Dinsii role.
WITH dinsii AS (
  SELECT oid FROM pg_roles WHERE rolname IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
), membership AS (
  SELECT m.roleid, m.member, m.grantor, m.admin_option, m.inherit_option, m.set_option,
         m.member IN (SELECT oid FROM dinsii) AS member_is_dinsii,
         m.roleid IN (SELECT oid FROM dinsii) AS role_is_dinsii,
         (p.rolcreaterole OR p.rolsuper) AS administrator
  FROM pg_auth_members m
  JOIN pg_roles p ON p.oid = m.member
  WHERE (m.member IN (SELECT oid FROM dinsii) OR m.roleid IN (SELECT oid FROM dinsii))
    AND NOT (m.roleid = 'dinsii_system'::regrole AND m.member = 'dinsii_api'::regrole)
)
SELECT DISTINCT member, role, grantor, problem
FROM (
  SELECT m.member::regrole::text AS member, m.roleid::regrole::text AS role,
         m.grantor::regrole::text AS grantor,
         CASE
           WHEN m.member_is_dinsii OR NOT m.role_is_dinsii
             THEN 'a Dinsii role may be a member of no other role'
           WHEN m.inherit_option OR m.set_option
             THEN 'holds ' || concat_ws(' and ', CASE WHEN m.inherit_option THEN 'INHERIT' END,
                                                 CASE WHEN m.set_option THEN 'SET' END)
                  || '; only ADMIN OPTION alone is permitted'
           WHEN NOT (m.admin_option AND m.administrator)
             THEN 'only a CREATEROLE or SUPERUSER administrator may hold ADMIN OPTION alone'
         END AS problem
  FROM membership m
  UNION ALL
  SELECT u.rolname::text, m.roleid::regrole::text, NULL,
         'can use the ADMIN OPTION that ' || m.member::regrole::text
         || ' holds; only a CREATEROLE or SUPERUSER administrator may'
  FROM membership m
  JOIN pg_roles u ON u.oid <> m.member AND NOT (u.rolcreaterole OR u.rolsuper)
  WHERE m.role_is_dinsii AND NOT m.member_is_dinsii
    AND m.admin_option AND m.administrator AND NOT (m.inherit_option OR m.set_option)
    AND EXISTS (SELECT 1 FROM pg_roles y
                WHERE pg_has_role(u.oid, y.oid, 'SET')
                  AND pg_has_role(y.oid, m.member, 'USAGE'))
) findings
WHERE problem IS NOT NULL
ORDER BY 1, 2, 3;

-- check: api_role_timeouts_missing
-- Manual T10: statement 5 s, lock 3 s, idle-in-transaction 10 s.
SELECT expected.setting
FROM (VALUES ('statement_timeout=5s'), ('lock_timeout=3s'),
             ('idle_in_transaction_session_timeout=10s')) AS expected(setting)
WHERE NOT EXISTS (
  SELECT 1 FROM pg_db_role_setting s
  WHERE s.setrole = 'dinsii_api'::regrole AND s.setdatabase = 0
    AND expected.setting = ANY (s.setconfig)
);

-- check: application_objects_not_owned_by_migrator
-- Dinsii relations (tables, partitions, indexes, sequences, views) are owned by
-- dinsii_migrator. Ownership is what this check verifies, so here the list
-- half of dinsii_rel does the work; the owner half adds dinsii_api and
-- dinsii_system, which must never own anything.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT c.relname, pg_get_userbyid(c.relowner) AS owner
FROM pg_class c
WHERE c.oid IN (SELECT oid FROM dinsii_rel)
  AND c.relkind IN ('r', 'p', 'i', 'S', 'v', 'm')
  AND c.relname NOT LIKE 'alembic_version%'
  AND pg_get_userbyid(c.relowner) <> 'dinsii_migrator';

-- check: runtime_roles_own_objects
-- dinsii_api and dinsii_system own nothing, in ANY schema of this database
-- (public, app, identity_anchor or another): no table, partition, view,
-- sequence, function or procedure (SECURITY DEFINER or not), type, domain or
-- schema, and not the database itself. An owner is exempt from RLS unless it
-- is forced, can grant itself every privilege on the object, and can replace a
-- function that other roles and triggers then run as themselves.
-- Read from pg_shdepend, which records the owner of every object (deptype 'o')
-- except implicit row and array types and indexes, whose owner is their
-- table's. Objects of other databases are excluded: run this file in each
-- database. Shared objects (dbid 0: databases, tablespaces) are included.
SELECT pg_get_userbyid(d.refobjid) AS owner,
       pg_describe_object(d.classid, d.objid, d.objsubid) AS object
FROM pg_shdepend d
WHERE d.deptype = 'o'
  AND d.refclassid = 'pg_authid'::regclass
  AND d.refobjid IN (SELECT oid FROM pg_roles WHERE rolname IN ('dinsii_api', 'dinsii_system'))
  AND d.dbid IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
ORDER BY 1, 2;

-- check: security_definer_functions
-- Manual §8.3: helpers are SECURITY INVOKER. Dinsii functions are those in
-- schema app, those owned by a Dinsii role (in any schema, public included),
-- and any function that a trigger on a Dinsii relation runs. Functions in
-- public owned by someone else are not Dinsii's; see unrelated_public_objects.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT p.oid::regprocedure
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.prosecdef
  AND (n.nspname = 'app'
       OR pg_get_userbyid(p.proowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
       OR p.oid IN (SELECT t.tgfoid FROM pg_trigger t
                    WHERE t.tgrelid IN (SELECT oid FROM dinsii_rel)));

-- check: app_functions_executable_by_public
SELECT p.oid::regprocedure
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
WHERE n.nspname = 'app' AND a.grantee = 0 AND a.privilege_type = 'EXECUTE';

-- check: api_can_delete_or_truncate
-- dinsii_api never deletes application rows, except re-ordering chapter_concepts and
-- editing the parts of a draft lesson (concept_key_points, question_options;
-- migration 005).
SELECT c.relname, a.privilege_type
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE n.nspname = 'public'
  AND a.grantee = 'dinsii_api'::regrole
  AND (a.privilege_type = 'TRUNCATE'
       OR (a.privilege_type = 'DELETE'
           AND c.relname NOT IN ('chapter_concepts', 'concept_key_points',
                                 'question_options')));

-- check: append_only_tables_writable
-- Manual §8.4: audit_log and activity_log accept no UPDATE, DELETE or TRUNCATE grants;
-- nor do quiz_attempts and quiz_attempt_answers (migration 007).
SELECT c.relname, a.grantee::regrole, a.privilege_type
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE n.nspname = 'public'
  AND c.relname IN ('audit_log', 'activity_log', 'quiz_attempts', 'quiz_attempt_answers')
  AND a.privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE')
  AND a.grantee IN ('dinsii_api'::regrole, 'dinsii_system'::regrole);

-- check: append_only_triggers_missing
SELECT expected.tbl, expected.tgname
FROM (VALUES ('audit_log', 'audit_log_append_only'),
             ('audit_log', 'audit_log_no_truncate'),
             ('activity_log', 'activity_log_append_only'),
             ('quiz_attempts', 'quiz_attempts_append_only'),
             ('quiz_attempts', 'quiz_attempts_no_truncate'),
             ('quiz_attempt_answers', 'quiz_attempt_answers_append_only'),
             ('quiz_attempt_answers', 'quiz_attempt_answers_no_truncate'))
       AS expected(tbl, tgname)
WHERE NOT EXISTS (
  SELECT 1 FROM pg_trigger t
  WHERE t.tgrelid = ('public.' || expected.tbl)::regclass
    AND t.tgname = expected.tgname AND NOT t.tgisinternal
);

-- check: activity_log_partitions_missing
-- Manual Day 4: December 2026 to June 2027, seven partitions.
SELECT expected.part
FROM (VALUES ('activity_log_2026_12'), ('activity_log_2027_01'), ('activity_log_2027_02'),
             ('activity_log_2027_03'), ('activity_log_2027_04'), ('activity_log_2027_05'),
             ('activity_log_2027_06')) AS expected(part)
WHERE to_regclass('public.' || expected.part) IS NULL;

-- check: required_indexes_missing
SELECT expected.idx
FROM (VALUES ('organizations_one_platform'), ('profiles_mobile_uq'), ('profiles_email_uq'),
             ('students_username_uq'), ('students_org_grade_xp'), ('one_primary_guardian'),
             ('parent_student_links_student'), ('invitations_student'),
             ('invitations_expires'), ('audit_entity'), ('audit_actor'),
             ('idempotency_expires'), ('config_items_key_scope'), ('one_active_config'),
             ('activity_log_student_time'), ('chapters_subject_grade_order'),
             ('chapter_concepts_by_concept'), ('question_options_one_correct'),
             ('quiz_attempts_student_concept'))
       AS expected(idx)
WHERE to_regclass('public.' || expected.idx) IS NULL;

-- check: learning_tables_rls_not_forced
-- Migration 007: both quiz tables exist and have RLS enabled AND forced. Unlike
-- tables_without_forced_rls, a missing table is a finding too.
SELECT expected.tbl
FROM (VALUES ('quiz_attempts'), ('quiz_attempt_answers')) AS expected(tbl)
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || expected.tbl)
WHERE c.oid IS NULL OR NOT (c.relrowsecurity AND c.relforcerowsecurity);

-- check: learning_relations_writable_by_api
-- Migration 007: dinsii_api only reads the quiz tables and the progress view.
-- Any other privilege it holds on them, at table or column level, is a finding
-- (attempts are written by dinsii_system inside the submit transaction only).
SELECT c.relname::text AS relation, a.privilege_type, 'table' AS level
FROM pg_class c
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE c.oid IN (to_regclass('public.quiz_attempts'), to_regclass('public.quiz_attempt_answers'),
                to_regclass('public.learner_concept_progress'))
  AND a.grantee = 'dinsii_api'::regrole
  AND a.privilege_type <> 'SELECT'
UNION ALL
SELECT c.relname || '.' || att.attname, a.privilege_type, 'column'
FROM pg_class c
JOIN pg_attribute att ON att.attrelid = c.oid
CROSS JOIN LATERAL aclexplode(att.attacl) a
WHERE c.oid IN (to_regclass('public.quiz_attempts'), to_regclass('public.quiz_attempt_answers'),
                to_regclass('public.learner_concept_progress'))
  AND att.attacl IS NOT NULL
  AND a.grantee = 'dinsii_api'::regrole
  AND a.privilege_type <> 'SELECT';

-- check: quiz_attempt_guards_missing
-- Migration 007: the database grades every answer and checks every attempt's
-- totals at commit. Like config_epoch_not_single_row, this verifies that
-- construction from the catalog and deliberately does NOT count rows: both
-- tables have FORCE ROW LEVEL SECURITY and no policy for the migrator, so it
-- correctly sees zero attempts. "Every attempt's counts match its answers" is
-- enforced at commit by quiz_attempts_check_totals and, for answers added to an
-- attempt later, quiz_attempt_answers_check_totals (listed here, enabled,
-- deferred) and the deferred composite foreign key, and is verified on data by
-- tests/integration/test_learning_grading.py.
-- It also checks that the grading flag is bound to the transaction (A1): the
-- answer-key grading policy and app.grade_answer() must both compare
-- app.grading with pg_current_xact_id_if_assigned(). A version that accepts a
-- fixed value such as 'on' would let a session-level value left on a pooled
-- connection open the key, and is a finding.
SELECT expected.tbl, expected.name
FROM (VALUES ('quiz_attempt_answers', 'quiz_attempt_answers_grade', 'app.grade_answer()', false),
             ('quiz_attempts', 'quiz_attempts_check_totals', 'app.check_attempt_totals()', true),
             ('quiz_attempt_answers', 'quiz_attempt_answers_check_totals',
              'app.check_attempt_totals()', true))
       AS expected(tbl, name, func, is_deferred)
WHERE NOT EXISTS (
  SELECT 1 FROM pg_trigger t
  WHERE t.tgrelid = to_regclass('public.' || expected.tbl)
    AND t.tgname = expected.name AND NOT t.tgisinternal
    AND t.tgenabled = 'O'
    AND t.tgfoid = to_regprocedure(expected.func)::oid
    AND t.tgdeferrable = expected.is_deferred
    AND t.tginitdeferred = expected.is_deferred
)
UNION ALL
SELECT 'quiz_attempt_answers', 'quiz_attempt_answers_attempt_fkey'
WHERE NOT EXISTS (
  SELECT 1 FROM pg_constraint c
  WHERE c.conrelid = to_regclass('public.quiz_attempt_answers')
    AND c.conname = 'quiz_attempt_answers_attempt_fkey'
    AND c.contype = 'f' AND c.condeferrable AND c.condeferred AND c.convalidated
    AND c.confrelid = to_regclass('public.quiz_attempts')
)
UNION ALL
SELECT 'question_options', 'question_options_answer_key_grading'
WHERE NOT EXISTS (
  SELECT 1 FROM pg_policy p
  WHERE p.polrelid = to_regclass('public.question_options')
    AND p.polname = 'question_options_answer_key_grading'
    AND strpos(pg_get_expr(p.polqual, p.polrelid), 'app.grading') > 0
    AND strpos(pg_get_expr(p.polqual, p.polrelid), 'pg_current_xact_id_if_assigned()') > 0
)
UNION ALL
SELECT 'quiz_attempt_answers', 'app.grade_answer()'
WHERE NOT EXISTS (
  SELECT 1 FROM pg_proc f
  WHERE f.oid = to_regprocedure('app.grade_answer()')
    AND strpos(f.prosrc, 'app.grading') > 0
    AND strpos(f.prosrc, 'pg_current_xact_id_if_assigned()') > 0
);

-- check: config_epoch_not_single_row
-- config_epoch holds exactly one row (Manual §8.4, R-4). "At most one" is
-- guaranteed by construction: PRIMARY KEY (id) plus CHECK (id = 1) admit only
-- the row id = 1. This check verifies that construction from the catalog.
--
-- It deliberately does NOT count rows. The table has FORCE ROW LEVEL SECURITY
-- and policies only for dinsii_api and dinsii_system, so the migrator (its
-- owner) correctly sees zero rows; counting would need BYPASSRLS, a superuser,
-- or a new policy for the migrator, all of which would weaken the model.
-- "At least one" (the row seeded by migration 002) is verified through the
-- intended read path, as dinsii_api with a request context, by
-- tests/integration/test_catalog_checks.py::test_config_epoch_has_its_single_row.
SELECT expected.definition
FROM (VALUES ('p', 'PRIMARY KEY (id)'), ('c', 'CHECK ((id = 1))')) AS expected(contype, definition)
WHERE NOT EXISTS (
  SELECT 1 FROM pg_constraint c
  WHERE c.conrelid = 'public.config_epoch'::regclass
    AND c.contype = expected.contype::"char"
    AND pg_get_constraintdef(c.oid) = expected.definition
);

-- check: dinsii_roles_hold_database_create
-- Schema app is created by the bootstrap and only verified by migration 000,
-- so no Dinsii role needs (or may hold) CREATE on the database.
SELECT r.rolname
FROM pg_roles r
WHERE r.rolname IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
  AND has_database_privilege(r.oid, current_database(), 'CREATE');

-- check: app_schema_not_owned_by_migrator
SELECT expected.nspname, pg_get_userbyid(n.nspowner) AS owner
FROM (VALUES ('app')) AS expected(nspname)
LEFT JOIN pg_namespace n ON n.nspname = expected.nspname
WHERE n.oid IS NULL OR pg_get_userbyid(n.nspowner) <> 'dinsii_migrator';

-- check: dinsii_roles_reach_auth_schema
-- Supabase's auth schema is reached only through the identity anchor's
-- foreign key (checked as the referenced table's owner), never by a Dinsii role.
SELECT r.rolname
FROM pg_roles r
WHERE r.rolname IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
  AND to_regnamespace('auth') IS NOT NULL
  AND has_schema_privilege(r.oid, 'auth', 'USAGE');

-- check: identity_anchor_misconfigured
-- docs/db/identity-anchor.md: administrator-owned (never a Dinsii role), RLS
-- enabled and forced, and the only foreign key to auth.users, ON DELETE RESTRICT.
-- auth.users is found through the catalogs: the migrator, which runs these
-- checks, has no USAGE on schema auth, so to_regclass('auth.users') is denied.
SELECT 'identity_anchor.auth_users' AS object, problem
FROM (
  SELECT 'missing' AS problem
  WHERE to_regclass('identity_anchor.auth_users') IS NULL
  UNION ALL
  SELECT 'owned by ' || pg_get_userbyid(c.relowner)
  FROM pg_class c
  WHERE c.oid = to_regclass('identity_anchor.auth_users')
    AND pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
  UNION ALL
  SELECT 'RLS not enabled and forced'
  FROM pg_class c
  WHERE c.oid = to_regclass('identity_anchor.auth_users')
    AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
  UNION ALL
  SELECT 'no ON DELETE RESTRICT foreign key to auth.users'
  WHERE to_regclass('identity_anchor.auth_users') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM pg_constraint k
      WHERE k.conrelid = to_regclass('identity_anchor.auth_users') AND k.contype = 'f'
        AND k.confrelid = (SELECT r.oid FROM pg_class r WHERE r.relname = 'users'
                           AND r.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'auth')) AND k.confdeltype = 'r')
) problems;

-- check: identity_anchor_unexpected_grants
-- Exactly: schema USAGE for dinsii_migrator and dinsii_system; table
-- REFERENCES for dinsii_migrator; column INSERT (id) for dinsii_system.
-- Anything else (PUBLIC, the Supabase API roles, SELECT, UPDATE, DELETE,
-- TRUNCATE, or any right for dinsii_api) is a finding.
SELECT 'schema' AS level, a.grantee::regrole::text AS grantee, a.privilege_type
FROM pg_namespace n
CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
WHERE n.nspname = 'identity_anchor' AND a.grantee <> n.nspowner
  AND (a.grantee, a.privilege_type) NOT IN (
        (to_regrole('dinsii_migrator'), 'USAGE'), (to_regrole('dinsii_system'), 'USAGE'))
UNION ALL
SELECT 'table', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END,
       a.privilege_type
FROM pg_class c
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE c.oid = to_regclass('identity_anchor.auth_users') AND a.grantee <> c.relowner
  AND (a.grantee, a.privilege_type) NOT IN ((to_regrole('dinsii_migrator'), 'REFERENCES'))
UNION ALL
SELECT 'column ' || att.attname,
       CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END,
       a.privilege_type
FROM pg_attribute att
CROSS JOIN LATERAL aclexplode(att.attacl) a
WHERE att.attrelid = to_regclass('identity_anchor.auth_users') AND att.attacl IS NOT NULL
  AND NOT (att.attname = 'id' AND a.grantee = to_regrole('dinsii_system')
           AND a.privilege_type = 'INSERT');

-- check: profiles_not_anchored
-- profiles.id must reference identity_anchor.auth_users ON DELETE RESTRICT
-- with a VALIDATED constraint (a NOT VALID key does not vouch for existing
-- rows), and no Dinsii relation may reference auth.users directly. Scoped with
-- dinsii_rel: other applications sharing schema public on Supabase may
-- legitimately reference auth.users, and are listed by unrelated_public_objects.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT 'profiles has no validated RESTRICT foreign key to the identity anchor' AS problem
WHERE NOT EXISTS (
  SELECT 1 FROM pg_constraint k
  WHERE k.conrelid = 'public.profiles'::regclass AND k.contype = 'f'
    AND k.confrelid = to_regclass('identity_anchor.auth_users') AND k.confdeltype = 'r'
    AND k.convalidated)
UNION ALL
SELECT 'profiles foreign key ' || k.conname || ' to the identity anchor is NOT VALID'
FROM pg_constraint k
WHERE k.conrelid = 'public.profiles'::regclass AND k.contype = 'f'
  AND k.confrelid = to_regclass('identity_anchor.auth_users') AND NOT k.convalidated
UNION ALL
SELECT k.conrelid::regclass::text || ' references auth.users directly'
FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
WHERE k.contype = 'f' AND c.oid IN (SELECT oid FROM dinsii_rel)
  AND k.confrelid = (SELECT r.oid FROM pg_class r WHERE r.relname = 'users'
                           AND r.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'auth'));

-- check: identity_rows_deletable_at_runtime
-- No runtime role may delete, truncate or (at table level) update profiles or
-- the identity anchor (deletion is a soft-delete lifecycle,
-- docs/db/identity-anchor.md). Profile updates are column-level only; see the
-- next check.
SELECT c.oid::regclass::text AS relation, a.grantee::regrole::text AS grantee,
       a.privilege_type
FROM pg_class c
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE c.oid IN ('public.profiles'::regclass, to_regclass('identity_anchor.auth_users'))
  AND a.privilege_type IN ('DELETE', 'TRUNCATE', 'UPDATE')
  AND a.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('dinsii_api', 'dinsii_system'));

-- check: profiles_update_columns_unexpected
-- Column-level UPDATE on profiles is exactly: dinsii_system on status,
-- full_name, email, mobile and whatsapp_opt_in (self-deactivation). Any other
-- column (id, created_at, updated_at, last_login_at, ...) or grantee, or a
-- missing expected grant, is a finding.
SELECT 'unexpected' AS finding, att.attname,
       CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee
FROM pg_attribute att
CROSS JOIN LATERAL aclexplode(att.attacl) a
WHERE att.attrelid = 'public.profiles'::regclass AND att.attacl IS NOT NULL
  AND a.privilege_type = 'UPDATE'
  AND NOT (a.grantee = 'dinsii_system'::regrole
           AND att.attname IN ('status', 'full_name', 'email', 'mobile', 'whatsapp_opt_in'))
UNION ALL
SELECT 'missing', expected.attname, 'dinsii_system'
FROM (VALUES ('status'), ('full_name'), ('email'), ('mobile'), ('whatsapp_opt_in'))
     AS expected(attname)
WHERE NOT has_column_privilege('dinsii_system', 'public.profiles', expected.attname, 'UPDATE');

-- check: profile_deletion_not_one_way_and_self_only
-- The restrictive policy must exist with exactly these expressions:
--   USING (status <> 'deleted')       a deleted profile is frozen for every runtime role
--   WITH CHECK (status <> 'deleted' OR id = current user)   only self-deletion
SELECT 'profiles_system_deletion_own_only' AS policy, 'missing or changed' AS problem
WHERE NOT EXISTS (
  SELECT 1 FROM pg_policy p
  WHERE p.polrelid = 'public.profiles'::regclass
    AND p.polname = 'profiles_system_deletion_own_only'
    AND NOT p.polpermissive AND p.polcmd = 'w'
    AND p.polroles = ARRAY['dinsii_system'::regrole::oid]
    AND pg_get_expr(p.polqual, p.polrelid) = '(status <> ''deleted''::text)'
    AND pg_get_expr(p.polwithcheck, p.polrelid)
        = '((status <> ''deleted''::text) OR (id = ( SELECT app.current_user_id() AS current_user_id)))');

-- check: idle_in_transaction_sessions
-- Operational check (Manual §8.7): sessions stuck idle in a transaction.
SELECT pid, now() - state_change AS idle
FROM pg_stat_activity
WHERE state = 'idle in transaction' AND now() - state_change > interval '5 seconds';

-- info: unrelated_public_objects
-- INFORMATIONAL, NOT A CHECK: rows here are not findings. Relations and
-- functions in public that are not Dinsii's (outside dinsii_rel, or functions
-- not owned by a Dinsii role), such as legacy attendance tables or
-- Supabase-installed extensions. Review them; the checks above deliberately
-- ignore them. A Dinsii table listed here means its owner and its name are both
-- wrong, which is itself worth investigating.
WITH dinsii_rel AS (
  SELECT c.oid
  FROM pg_class c
  LEFT JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_depend d ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass
                       AND d.deptype IN ('a', 'i')
  JOIN pg_class base ON base.oid = coalesce(i.indrelid, d.refobjid, c.oid)
  JOIN pg_class root ON root.oid = coalesce(pg_partition_root(base.oid::regclass), base.oid)
  WHERE c.relnamespace = 'public'::regnamespace
    AND (pg_get_userbyid(c.relowner) IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
         OR root.relname IN ('organizations', 'profiles', 'user_roles', 'boards',
                                  'grades', 'languages', 'students', 'parent_student_links',
                                  'invitations', 'consent_documents', 'consents', 'audit_log',
                                  'idempotency_keys', 'config_items', 'config_versions',
                                  'config_epoch', 'activity_log', 'login_attempts', 'subjects',
                                  'chapters', 'concepts', 'chapter_concepts',
                                  'concept_prerequisites', 'concept_videos',
                                  'concept_key_points', 'questions', 'question_options',
                                  'quiz_attempts', 'quiz_attempt_answers',
                                  'alembic_version'))
)
SELECT 'relation' AS object_type, c.relname::text AS name, c.relkind::text AS kind,
       pg_get_userbyid(c.relowner) AS owner, coalesce(x.extname::text, '') AS extension
FROM pg_class c
LEFT JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = c.oid
                     AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
LEFT JOIN pg_extension x ON x.oid = d.refobjid
WHERE c.relnamespace = 'public'::regnamespace
  AND c.oid NOT IN (SELECT oid FROM dinsii_rel)
UNION ALL
SELECT 'function', p.oid::regprocedure::text, p.prokind::text, pg_get_userbyid(p.proowner),
       coalesce(x.extname::text, '')
FROM pg_proc p
LEFT JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid
                     AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
LEFT JOIN pg_extension x ON x.oid = d.refobjid
WHERE p.pronamespace = 'public'::regnamespace
  AND pg_get_userbyid(p.proowner) NOT IN ('dinsii_migrator', 'dinsii_api', 'dinsii_system')
ORDER BY 1, 2;

-- Deferred until migration 005 creates xp_events (Manual §8.7 ledger check):
-- SELECT s.id FROM students s
-- LEFT JOIN (SELECT student_id, sum(amount) t FROM xp_events GROUP BY 1) x
--   ON x.student_id = s.id
-- WHERE s.xp_total <> coalesce(x.t, 0);

ROLLBACK;
