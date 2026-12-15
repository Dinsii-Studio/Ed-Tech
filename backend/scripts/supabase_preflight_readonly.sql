-- Dinsii: Supabase provisioning preflight. READ-ONLY.
--
-- Paste into the Supabase Dashboard SQL Editor of the DEVELOPMENT project and
-- run it as the default `postgres` role. It is ONE SELECT statement: it reads
-- the system catalogs and privilege functions only, writes nothing, creates
-- nothing, grants nothing, and calls no function with side effects. (A single
-- statement also suits the SQL Editor, which shows the last result only.)
--
-- Paste the result table back for review. It contains role names, object
-- names and privilege flags only: no passwords, keys or row data.
--
-- Each row answers a question from the preflight audit:
--   who is running this and with which attributes      (rows 01-06)
--   can the bootstrap create and grant what it needs   (rows 07-12)
--   does the identity anchor's foreign key work         (rows 13-17)
--   is statement logging on (credential hygiene)       (row 18)
--   would anything collide with existing objects        (rows 19-24)
--   what already runs on auth.users or lives in public  (rows 25-26)
--   who could use the administrator's ADMIN OPTION     (rows 27-29)
--   which preload libraries shape the administrator    (row 30)
-- Expected values for a clean run are in docs/db/supabase-provisioning.md.

SELECT item, value
FROM (VALUES
  ('01 server_version', current_setting('server_version')),
  ('02 current_user', current_user::text),
  ('03 current_database', current_database()::text),
  ('04 current_user attributes',
   (SELECT format('superuser=%s createrole=%s createdb=%s bypassrls=%s replication=%s inherit=%s',
                  r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolbypassrls,
                  r.rolreplication, r.rolinherit)
    FROM pg_roles r WHERE r.rolname = current_user)),
  ('05 createrole_self_grant', coalesce(nullif(current_setting('createrole_self_grant', true), ''), '(empty)')),
  ('06 password_encryption', current_setting('password_encryption')),

  ('07 database owner',
   (SELECT pg_get_userbyid(d.datdba) FROM pg_database d WHERE d.datname = current_database())),
  ('08 database CREATE (to create schemas app, identity_anchor)',
   has_database_privilege(current_database(), 'CREATE')::text),
  ('09 schema public owner',
   (SELECT pg_get_userbyid(n.nspowner) FROM pg_namespace n WHERE n.nspname = 'public')),
  ('10 public USAGE WITH GRANT OPTION',
   has_schema_privilege('public', 'USAGE WITH GRANT OPTION')::text),
  ('11 public CREATE WITH GRANT OPTION',
   has_schema_privilege('public', 'CREATE WITH GRANT OPTION')::text),
  ('12 default privileges that could apply to new objects',
   coalesce((SELECT string_agg(format('%s %s in %s: %s', pg_get_userbyid(a.defaclrole),
                                      a.defaclobjtype,
                                      CASE WHEN a.defaclnamespace = 0 THEN 'ALL SCHEMAS'
                                           ELSE a.defaclnamespace::regnamespace::text END,
                                      a.defaclacl::text), '; ' ORDER BY 1)
             FROM pg_default_acl a
             WHERE a.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)),
            'none')),

  ('13 schema auth owner',
   coalesce((SELECT pg_get_userbyid(n.nspowner) FROM pg_namespace n WHERE n.nspname = 'auth'),
            'MISSING')),
  ('14 table auth.users owner',
   coalesce((SELECT pg_get_userbyid(c.relowner) FROM pg_class c
             WHERE c.oid = to_regclass('auth.users')), 'MISSING')),
  ('15 auth USAGE', coalesce(has_schema_privilege(to_regnamespace('auth')::oid, 'USAGE')::text,
                             'MISSING')),
  ('16 auth.users REFERENCES (needed for the anchor foreign key)',
   coalesce(has_table_privilege(to_regclass('auth.users'), 'REFERENCES')::text, 'MISSING')),
  ('17 auth.users owner has USAGE on auth (foreign-key checks run as the owner)',
   coalesce((SELECT has_schema_privilege(c.relowner, to_regnamespace('auth')::oid, 'USAGE')::text
             FROM pg_class c WHERE c.oid = to_regclass('auth.users')), 'MISSING')),
  ('18 log_statement (statement logging; visible to this role?)',
   coalesce((SELECT s.setting FROM pg_settings s WHERE s.name = 'log_statement'), 'not visible')),

  ('19 existing dinsii roles',
   coalesce((SELECT string_agg(format('%s(login=%s super=%s bypassrls=%s)', r.rolname,
                                      r.rolcanlogin, r.rolsuper, r.rolbypassrls), ', '
                               ORDER BY r.rolname)
             FROM pg_roles r WHERE r.rolname LIKE 'dinsii%'), 'none')),
  ('20 existing schemas app / identity_anchor',
   coalesce((SELECT string_agg(format('%s(owner=%s)', n.nspname, pg_get_userbyid(n.nspowner)),
                               ', ' ORDER BY n.nspname)
             FROM pg_namespace n WHERE n.nspname IN ('app', 'identity_anchor')), 'none')),
  ('21 public relations whose names Dinsii migrations use',
   coalesce((SELECT string_agg(format('%s(kind=%s owner=%s)', c.relname, c.relkind,
                                      pg_get_userbyid(c.relowner)), ', ' ORDER BY c.relname)
             FROM pg_class c
             WHERE c.relnamespace = 'public'::regnamespace
               AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
               AND c.relname IN ('organizations', 'profiles', 'user_roles', 'boards', 'grades',
                                 'languages', 'students', 'parent_student_links', 'invitations',
                                 'consent_documents', 'consents', 'audit_log', 'idempotency_keys',
                                 'config_items', 'config_versions', 'config_epoch', 'activity_log',
                                 'login_attempts', 'subjects', 'chapters', 'concepts',
                                 'chapter_concepts', 'concept_prerequisites', 'concept_videos',
                                 'concept_key_points', 'questions', 'question_options',
                                 'quiz_attempts', 'quiz_attempt_answers',
                                 'alembic_version')),
            'none')),
  ('22 public tables (all, for the legacy attendance check)',
   coalesce((SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
             FROM pg_class c
             WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')),
            'none')),
  ('23 foreign keys from public to auth.users',
   coalesce((SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname, ', '
                               ORDER BY 1)
             FROM pg_constraint k
             WHERE k.contype = 'f' AND k.confrelid = to_regclass('auth.users')
               AND k.connamespace = 'public'::regnamespace), 'none')),
  ('24 event triggers',
   coalesce((SELECT string_agg(format('%s(%s, owner=%s, enabled=%s)', e.evtname, e.evtevent,
                                      pg_get_userbyid(e.evtowner), e.evtenabled), ', '
                               ORDER BY e.evtname)
             FROM pg_event_trigger e), 'none')),

  -- Rows 25-26 look objects up by name in the catalogs (never to_regclass or a
  -- ::regnamespace cast), so a missing auth.users or public schema, or a schema
  -- this role cannot use, yields MISSING or none instead of an error.
  ('25 non-internal triggers on auth.users',
   CASE WHEN NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = 'auth' AND c.relname = 'users' AND c.relkind IN ('r', 'p'))
        THEN 'MISSING'
        ELSE coalesce((SELECT string_agg(format('%s(enabled=%s function=%s secdef=%s owner=%s)',
                                                t.tgname, t.tgenabled, t.tgfoid::regprocedure,
                                                p.prosecdef, pg_get_userbyid(p.proowner)),
                                         ', ' ORDER BY t.tgname)
                       FROM pg_trigger t
                       JOIN pg_class c ON c.oid = t.tgrelid
                       JOIN pg_namespace n ON n.oid = c.relnamespace
                       JOIN pg_proc p ON p.oid = t.tgfoid
                       WHERE n.nspname = 'auth' AND c.relname = 'users' AND NOT t.tgisinternal),
                      'none') END),
  ('26 functions defined in schema public',
   coalesce((SELECT string_agg(format('%s(kind=%s owner=%s secdef=%s extension=%s)',
                                      p.oid::regprocedure, p.prokind, pg_get_userbyid(p.proowner),
                                      p.prosecdef, coalesce(x.extname, 'none')),
                               ', ' ORDER BY p.oid::regprocedure::text)
             FROM pg_proc p
             JOIN pg_namespace n ON n.oid = p.pronamespace
             LEFT JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid
                                  AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'
             LEFT JOIN pg_extension x ON x.oid = d.refobjid
             WHERE n.nspname = 'public'), 'none')),

  -- Rows 27-29: the bootstrap's membership rule. PostgreSQL 16+ records the
  -- creator of each Dinsii role (this administrator) as a member WITH ADMIN
  -- OPTION. Any role without CREATEROLE or SUPERUSER that can use this
  -- administrator's rights (by inheriting them, or by SET ROLE to a role that
  -- does) could use that ADMIN OPTION, so the bootstrap refuses to finish.
  -- Row 27 applies exactly the bootstrap's test and must be 'none'. It uses
  -- the PostgreSQL 16 'SET' privilege, so on 15 or older it reports n/a
  -- instead of failing (row 01 already shows the version is unsupported).
  ('27 roles without CREATEROLE or SUPERUSER that can use the rights of the current user',
   CASE WHEN current_setting('server_version_num')::int < 160000
        THEN 'n/a (PostgreSQL older than 16)'
        ELSE coalesce((SELECT string_agg(p.rolname::text, ', ' ORDER BY p.rolname)
                       FROM pg_roles p
                       WHERE p.rolname <> current_user
                         AND NOT (p.rolcreaterole OR p.rolsuper)
                         AND EXISTS (SELECT 1 FROM pg_roles y
                                     WHERE pg_has_role(p.oid, y.oid, 'SET')
                                       AND pg_has_role(y.oid,
                                                       (SELECT r.oid FROM pg_roles r
                                                        WHERE r.rolname = current_user),
                                                       'USAGE'))),
                      'none') END),
  ('28 direct members of the current user',
   coalesce((SELECT string_agg(format('%s(admin=%s createrole=%s superuser=%s grantor=%s)',
                                      p.rolname, m.admin_option, p.rolcreaterole, p.rolsuper,
                                      pg_get_userbyid(m.grantor)),
                               ', ' ORDER BY p.rolname)
             FROM pg_auth_members m
             JOIN pg_roles p ON p.oid = m.member
             WHERE m.roleid = (SELECT r.oid FROM pg_roles r WHERE r.rolname = current_user)),
            'none')),
  ('29 existing memberships involving dinsii roles',
   coalesce((SELECT string_agg(format('%s in %s(admin=%s grantor=%s)', pm.rolname, pr.rolname,
                                      m.admin_option, pg_get_userbyid(m.grantor)),
                               ', ' ORDER BY pm.rolname, pr.rolname)
             FROM pg_auth_members m
             JOIN pg_roles pm ON pm.oid = m.member
             JOIN pg_roles pr ON pr.oid = m.roleid
             WHERE pm.rolname LIKE 'dinsii%' OR pr.rolname LIKE 'dinsii%'),
            'none')),
  -- Row 30: Supabase's supautils extension changes what its privileged role
  -- may do (for example role creation). pg_settings hides rows this role may
  -- not read, so this reports 'not visible' instead of failing.
  ('30 shared_preload_libraries',
   coalesce((SELECT nullif(s.setting, '') FROM pg_settings s
             WHERE s.name = 'shared_preload_libraries'), 'not visible or empty'))
) AS preflight(item, value)
ORDER BY item;
