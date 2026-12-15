# Dinsii database: schema notes (migrations 000–005)

Audience: engineers and reviewers working on the database foundation.
Status as of 2026-12-09: verified on local PostgreSQL 17.12 and 16.16 (all 356 integration
tests pass on each), with the bootstrap run by a non-superuser that mirrors Supabase's
`postgres`. Nothing has been applied to Supabase; see "Verification status" below.

Sources, in order of precedence:

1. Manual: `Dinsii_MVP_Execution_Manual_December_2026.pdf`. Its `[DC]` design changes override the Blueprint.
2. Blueprint: `Dinsii_Production_Architecture_Blueprint.md`, §10.5 (table catalogue) and §10.6 (SQL).
3. Database Execution Plan: `Dinsii_Database_Execution_Plan.md`, for scope and ordering.

Labels used below:

- **[spec]**: copied from the §10.6 SQL or the Manual.
- **[legend]**: applied from the §10.5 legend, for tables that have no SQL.
- **[inferred]**: decided here. Each one is listed in "Additions beyond the spec".

Open specification gaps S1–S11 are in [INITIAL_AUDIT.md](INITIAL_AUDIT.md).

## Roles

| Role | Login | Purpose | Notes |
|---|---|---|---|
| `dinsii_migrator` | yes | Runs Alembic and owns every application object. | It is not a superuser and does not have BYPASSRLS. `migrations/env.py` refuses to run as a privileged role. It holds **no** `CREATE` on the database: the bootstrap creates schema `app` for it, and migration 000 only verifies the schema and its owner. |
| `dinsii_api` | yes | The only role the API connects as. | Role timeouts: statement 5 s, lock 3 s, idle in transaction 10 s. |
| `dinsii_system` | **no** | Narrow system writes (Manual §8.5a). | `dinsii_api` reaches it only through `SET LOCAL ROLE`. It is granted `WITH INHERIT FALSE, SET TRUE`, so `dinsii_api` holds none of its rights by default. |

All three roles are NOINHERIT, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION and NOBYPASSRLS.

The roles are created once per environment by `scripts/db_bootstrap.sql`, not by a migration, because migrations must never contain credentials. The bootstrap:

- needs PostgreSQL 16 or later;
- takes SCRAM-SHA-256 verifiers, never plaintext;
- runs as one transaction that ends in an assertion block, with name resolution pinned to `pg_catalog`;
- is written for Supabase's non-superuser `postgres`;
- refuses, and never repairs, an existing role with a wrong attribute or an unexpected membership. The only membership in a Dinsii role it accepts besides `dinsii_api` → `dinsii_system` is the ADMIN OPTION alone that an administrator holds as the role's creator.

See [supabase-provisioning.md](supabase-provisioning.md).

No Dinsii role has any privilege on Supabase's `auth` schema. Profiles reach `auth.users` through the administrator-owned `identity_anchor.auth_users`; see [identity-anchor.md](identity-anchor.md).

`anon`, `authenticated`, `service_role` and `PUBLIC` hold no rights on any application table or `app` function. This is checked by `docs/db-checks.sql`.

## Request context and helpers (schema `app`, all SECURITY INVOKER)

Each request runs in one transaction, which starts with:

```sql
SELECT set_config('app.user_id', '<verified JWT sub>', true)
```

The setting is transaction-local, so it never leaks across pooled connections. The value is the verified `sub` claim only, and the API rejects any `sub` that is not a UUID.

| Function | Returns |
|---|---|
| `current_user_id()` | `app.user_id` as a uuid, or NULL. A malformed value raises an error, so the request fails closed. |
| `current_org_ids()` | The caller's organization ids, from `user_roles`. |
| `has_role(text)` | Whether the caller holds the role. |
| `is_content_staff()` | Whether the caller is an editor, publisher or super_admin. |
| `is_publisher()` | Whether the caller is a publisher or super_admin. |
| `is_guardian_of(uuid)` | Whether the caller has an **active** guardian link to the student. |
| `is_mentor_of(uuid)` | Always false until mentor assignment exists (Manual). |
| `set_updated_at()` | Trigger function that maintains `updated_at`. |
| `forbid_change()` | Trigger function that rejects writes to append-only tables, raising error 42501. |
| `create_activity_log_partition(date)` | Creates one monthly partition, then enables and forces RLS on it. |

Policies call these helpers as `(SELECT app.fn())`, so each is evaluated once per statement. The policy graph is acyclic: helpers read `user_roles` and `parent_student_links`, and the policies on those two tables use only `current_user_id()`.

## Tables

All 23 tables have RLS **enabled and forced**, including every `activity_log` partition.

"API" means `dinsii_api`. "system" means `dinsii_system`, reached by `SET LOCAL ROLE`.

### 001 identity (11 tables)

| Table | Source | Written by | Read rule (API) |
|---|---|---|---|
| organizations | [spec] | migration seed (platform org) | Member organizations only. System: all, which bootstrap needs. |
| profiles | [spec]; `id` references `identity_anchor.auth_users` (not `auth.users` directly, a Supabase constraint) | system: INSERT (bootstrap); UPDATE only `status`, `full_name`, `email`, `mobile` and `whatsapp_opt_in`. Soft deletion is one-way and own-profile only | Own row only. |
| user_roles | [spec] | system (bootstrap) | Own rows only. |
| boards, grades, languages | [legend] | content staff (API) | Published rows when signed in. Staff see every row. Only a publisher may set `published`. |
| students | [spec] and Manual: fillfactor 80, unique lower(username), org/grade/xp index | system | Own record, or a child of an active guardian link (mentor reserved). |
| parent_student_links | [spec] | system | The caller's own links. A revoked link grants nothing. |
| invitations | [spec] | system (future) | Invitations the caller sent. |
| consent_documents | [legend]; unique (kind, version, language) | super_admin (API) | Published rows when signed in. super_admin sees every row. |
| consents | [spec] | system | Guardian of the student. Only `withdrawn_at` can be updated (column grant). |

### 002 platform (7 tables)

| Table | Source | Written by | Read rule (API) |
|---|---|---|---|
| audit_log | [spec] | system, INSERT only | super_admin. **Append-only**: an UPDATE, DELETE or TRUNCATE trigger raises, even for a superuser. |
| idempotency_keys | Manual §8.4 | system | None. System only. |
| config_items | [spec] | (CMS, later) | Signed-in users. |
| config_versions | [spec] | (CMS, later) | The active version when signed in. super_admin sees every row. |
| config_epoch | Manual (single row, no sequence) | system | Signed-in users. |
| activity_log | [spec]; partitioned by month, December 2026 to June 2027 | system, INSERT only | Guardian of the student. **Append-only.** Payload is under 4 KiB. |
| login_attempts | Manual §8.4; UNLOGGED | system | None. System only. |

### 004 curriculum (5 tables)

| Table | Source | Written by | Read rule (API) |
|---|---|---|---|
| subjects | [legend] | content staff | Published rows when signed in. Staff see every row. |
| chapters | [spec] | content staff | Published, signed in, and either platform content (`organization_id IS NULL`) or one of the caller's organizations. |
| concepts | [spec] | content staff | As for chapters. |
| chapter_concepts | [spec] | content staff (API DELETE grant, used for re-ordering) | Visible when both the chapter and the concept are visible. |
| concept_prerequisites | [legend]; no self-reference; unique pair | content staff | Published, with both concepts visible. Staff see every row. |

### 005 lesson content (4 tables, 3 columns) [inferred]

English-only stand-ins for the deferred translation, media and question tables (task BE-03). Adds `chapters.title_en`, `concepts.title_en` and `concepts.summary_en` (nullable).

| Table | Source | Written by | Read rule (API) |
|---|---|---|---|
| concept_videos | [legend]; one per concept; provider `youtube` or `vimeo` | content staff | Row published and its concept published, signed in. Staff see every row. |
| concept_key_points | ordered; unique (concept, order_no) | content staff (DELETE: editing a draft) | Concept published, signed in. Staff see every row. |
| questions | [legend]; ordered; unique (concept, order_no) | content staff | Row published and its concept published, signed in. Staff see every row. |
| question_options | ordered; at most one `is_correct` per question (`question_options_one_correct`) | content staff (DELETE: editing a draft) | Question and concept published, signed in. Staff see every row. **`is_correct` is not readable by `dinsii_api` at all** (see below). |

- **Approval lock.** A non-publisher cannot change lesson rows while their concept is `approved` or `published`: INSERT raises, and UPDATE or DELETE match no rows. On `concepts` itself the same lock is the trigger `concepts_lock_after_approval`, which checks the old row. A RESTRICTIVE policy was not used because `SELECT ... FOR UPDATE` also applies UPDATE policies, so it would hide the row from the CMS service's lock and turn a 409 into a 404.
- **Publishing.** The CMS `publish` transition also publishes the concept's non-archived video and questions.
- **Answer key.** Learners and staff share `dinsii_api`, so RLS cannot hide one column from one of them. `dinsii_api` gets column-level SELECT on `question_options` without `is_correct`, and INSERT and UPDATE including it (writes need no SELECT). Staff read the key as `dinsii_system`, which has `SELECT (id, question_id, is_correct)` and the policy `question_options_answer_key_staff` (caller holds a content-staff role, read from `user_roles`). This is the only `dinsii_system` right outside Manual §8.5a. It is read-only, three columns, and staff-gated. A future learner quiz must grade on the server.

### 006 people administration (no tables) [inferred]

- `students_super_admin_select`: `dinsii_api` reads every student row when the caller holds `super_admin`. `GET /api/v1/cms/students` relies on it and selects only id, display name, board, grade, status and created_at; each call writes one `audit_log` row (`students.list`, count and cursor, no names).
- The staff list (`GET /api/v1/cms/staff`) adds no grant. It reads `profiles` and `user_roles` as `dinsii_system`, through the existing §8.5a SELECT, after the service checks `super_admin`. A `dinsii_api` policy is not possible there: `app.has_role` reads `user_roles`, so a super_admin policy on `user_roles` would recurse. One on `profiles` would expose every parent's email and mobile to any super_admin query.
- `organizations_system_insert_institute` and `INSERT (name, slug, type)` for `dinsii_system`: only `type = 'institute'`, only when the caller holds `super_admin` (read from `user_roles` directly). Used by `scripts/seed_demo.py` for the synthetic demo school. The platform row stays the migration's.

**Status vocabulary for content-managed tables:**

```
draft, in_review, approved, published, archived
```

## Defence in depth for curriculum

RLS hides unpublished rows. The service queries also filter `status = 'published'` and join only published boards and grades, so staff never see drafts through the learner endpoints.

## Additions beyond the spec [inferred]

1. `dinsii_system` has SELECT on `organizations`. Bootstrap needs the platform organization's id.
2. Staff INSERT and UPDATE policies on the lookups (boards, grades, languages) and on the curriculum tables use `is_content_staff()`. A row may become `published` only for a publisher. The CMS will need these; they are not used by the API yet.
3. super_admin INSERT and UPDATE policies on `consent_documents`.
4. A child's "consent status only" view (Manual) is served through `students.status`, which the child can read. Children cannot read `consents`.
5. Legend columns on tables without §10.6 SQL: `status`, `created_by`, `updated_by`, `created_at` and `updated_at`. `created_by` and `updated_by` have no foreign key, because the spec names none.
6. Extra indexes: `parent_student_links_student`, `invitations_student`, `invitations_expires`, `chapters_subject_grade_order` and `chapter_concepts_by_concept`.
7. The identity anchor, `identity_anchor.auth_users`. It is owned by the administrator and created by the bootstrap, not by Alembic. It replaces the direct `profiles.id REFERENCES auth.users(id)`, which a custom role cannot create on Supabase. See [identity-anchor.md](identity-anchor.md).
8. The restrictive policy `profiles_system_deletion_own_only` on `profiles`, for `dinsii_system` UPDATE:
   - `USING (status <> 'deleted')`: a deleted profile is frozen for every runtime role, including its owner, so nobody can reactivate it.
   - `WITH CHECK (status <> 'deleted' OR id = caller)`: only the account itself can delete its profile.

   Reactivation needs a separately authorized administrative procedure.
9. Column-level UPDATE on `profiles` for `dinsii_system` (`status`, `full_name`, `email`, `mobile`, `whatsapp_opt_in`), replacing the table-level grant. `id`, `created_at`, `updated_at` and `last_login_at` are not granted. Guardian and staff profile editing are not implemented.
10. Migration 005 (all of it is inferred; the spec defers these tables): the lesson tables above, `dinsii_system` SELECT on `question_options (id, question_id, is_correct)` behind a staff-only policy, API DELETE on `concept_key_points` and `question_options`, the trigger function `app.concept_lock_after_approval()` (SECURITY INVOKER, no EXECUTE for PUBLIC), and the index `question_options_one_correct`.
11. Migration 006: `students_super_admin_select` (dinsii_api) and `organizations_system_insert_institute` with `INSERT (name, slug, type)` for `dinsii_system`. See "006 people administration" above.
12. Staff provisioning (`scripts/provision_staff.py`) anchors a new staff user's id by setting `app.user_id` to that id for the one anchor INSERT, then restoring the operator's context. This uses the existing `auth_users_system_insert_own` policy and adds no privilege: the script runs with the `dinsii_api` credential, which can already set any context. The foreign key to `auth.users` proves the Supabase user exists.

## API paths vs. the specification

| Task prompt | Built as | Why |
|---|---|---|
| `GET /api/v1/me` | `GET /api/v1/me`, plus `POST /api/v1/me/bootstrap` | The Manual §12.1 bootstrap creates the profile and parent role. It does not store the token's email (no trustworthy confirmation claim; `supabase-provisioning.md` §4), and anonymous sessions are refused everywhere. |
| `GET /parents/children` | as asked | — |
| `POST /parents/children` | **not built** | Needs the Supabase Auth admin API to create the child's login, plus the avatar vocabulary (S6). |
| `GET /consent/documents` | `GET /api/v1/consent-documents/current` | This is the Manual's path. |
| `POST /consent` | **not built** | Which kinds are "required" is unspecified (S4), and so is the verification flow. |
| `POST /children/login` | **not built** | Needs Supabase Auth's password grant (S6). The database lockout counters exist and are tested. |
| `GET/PUT /children/onboarding` | **not built** | The table belongs to migration 005 (S1) and the allow-list is unspecified (S2). |
| `GET /curriculum/subjects`, `…/{id}/chapters` | as asked | Returns codes and ordering only. Titles live in the deferred translation tables (S3). |
| `GET /api/v1/cms/staff`, `GET /api/v1/cms/students` | as asked (super_admin only) | Read only, minimal fields, no contacts. Both return `{items}`; students also `next_cursor` (keyset on created_at, id). |

## Operations

**Adding activity_log partitions.** Before July 2027, a migration must call:

```sql
SELECT app.create_activity_log_partition(DATE 'YYYY-MM-01')
```

An insert with no matching partition fails with error 23514. The data is never silently dropped.

**Pruning.** `idempotency_keys` and `login_attempts` need periodic pruning by the system job, which is not built yet.

**Login-lockout key.** `login_attempts.bucket` holds `child:<hmac>` or `ip:<hmac>`:
HMAC-SHA256 of the normalised username or the client IP under
`DINSII_LOGIN_LOCKOUT_HMAC_KEY`, never the raw value or a plain hash (a plain hash
of an IPv4 address or a likely username can be reversed by trying them all).

* The key is a dedicated random secret of at least 32 characters, for example
  `python -c "import secrets; print(secrets.token_urlsafe(48))"`. It may not equal
  a Supabase key or the database password. In staging and production it must
  come from the process environment, never from `.env`.
* There is no unkeyed fallback. Without the key, `LoginLockout` refuses to start
  (`LockoutKeyError`), so the future login route fails closed.
* **Rotation** changes every bucket identifier. All counters start afresh: active
  lockouts (at most 15 minutes) and the current window's failures are forgotten,
  and rows under the old key are never matched again (pruning removes them).
  Rotate when no attack is in progress, or accept up to one window of reset
  counters. Treat the key as compromised if it leaks: with it, an attacker can
  test guesses of usernames or IPs against the stored buckets.

**Downgrades** drop tables and destroy their data. Use them locally only. Never downgrade a shared environment.

## Verification status

| What | Status | How |
|---|---|---|
| Static checks | pass | `tests/unit/test_migration_static.py` checks the migrations' SQL text: forced RLS, no SECURITY DEFINER, no rights for PUBLIC or the Supabase roles, wrapped helpers, `ANY` over a helper cast to `uuid[]`, append-only triggers, and real downgrades. |
| Live-database suite | pass (2026-12-09) | `tests/integration`, 356 tests on PostgreSQL 17.12 and again on 16.16, each in a throwaway Docker container, bootstrapped by the non-superuser `supabase_postgres_emu`. Covers the bootstrap's refusals, migrations up and down (including a missing or wrongly owned `app` schema and a missing anchor), constraints, RLS as the real roles, the identity anchor and deletion boundaries, `docs/db-checks.sql`, model drift, the API, lockout and idempotency. The scoping of `docs/db-checks.sql` is tested both ways: unrelated objects in `public` (no RLS, broad grants, a SECURITY DEFINER function, a foreign key to `auth.users`) produce no findings, and misconfigured Dinsii objects (unlisted but migrator-owned, listed but wrongly owned, a SECURITY DEFINER trigger function, a direct foreign key to `auth.users`) are still found. The profiles → identity anchor check requires a validated ON DELETE RESTRICT key: it fails if that key is dropped, changed to CASCADE or SET NULL, or recreated NOT VALID, and passes again once the key is validated. |
| Bootstrap and CLI | pass (2026-12-09) | `scripts/db_bootstrap.sql` runs through real `psql` as the non-superuser, twice (idempotent); a missing variable exits non-zero. `alembic upgrade head`, `downgrade base`, `upgrade head`, `downgrade -1` and `upgrade head` all succeed. All 30 checks in `docs/db-checks.sql` return zero rows as `dinsii_migrator` through real `psql` (on 17.12 and 16.16, re-run 2026-12-09 after the file was made to run inside its own `BEGIN TRANSACTION READ ONLY` … `ROLLBACK` with `search_path` pinned to `pg_catalog, pg_temp`; the tests run every block the same way and show that a planted `=(oid, regrole)` operator in `public` changes a finding unless the path is pinned), and so does the informational `unrelated_public_objects` block on a Dinsii-only database (re-run 2026-12-09 after the role, membership and ownership checks were added; see [supabase-provisioning.md](supabase-provisioning.md) §5a). |
| Supabase preflight script | pass, locally only | `scripts/supabase_preflight_readonly.sql` (30 rows) runs inside a READ ONLY transaction as the non-superuser, through asyncpg and through `psql` with `default_transaction_read_only=on`. Rows 25–26 are tested with a legacy sign-up trigger on `auth.users` and functions in `public`, and with no `auth` schema at all (reported as `MISSING`, no error). Rows 27–28 are tested with a non-administrator role that inherits the administrator's rights, which the bootstrap would refuse. Not yet run on Supabase. |
| Supabase | not applied | Requires separate approval. |

### Fixes found by the first live run (2026-12-09)

1. **Bootstrap grant** (superseded the same day, see below). `GRANT CREATE ON DATABASE <current database> TO dinsii_migrator`. PostgreSQL checks the database CREATE privilege before `IF NOT EXISTS`.
2. **Policies in 003 and 004.**

   ```sql
   = ANY ((SELECT app.current_org_ids())::uuid[])
   ```

   The uncast form was parsed as `ANY (subquery)` and failed with `uuid = uuid[]`. The cast keeps one InitPlan per statement.
3. **`config_epoch_not_single_row` check.** It now verifies the one-row construction from the catalog: `PRIMARY KEY (id)` and `CHECK (id = 1)`. The row's presence is tested as `dinsii_api`, because forced RLS correctly hides the row from its owner, the migrator.

### Changes from the Supabase preflight audit (2026-12-09)

The first suite ran the bootstrap as a true superuser, which hid three failures and up to four silent no-ops that would occur on Supabase. The changes:

1. **Bootstrap rewritten for a non-superuser administrator.**
   - Roles are created with explicit safe attributes. The `ALTER ROLE … NOSUPERUSER` statements, which a non-superuser may not run, are replaced by assertions.
   - A temporary SET membership lets the administrator create `app` with the migrator as owner.
   - The script takes SCRAM verifiers only, so no password is echoed or logged.
   - It runs in one transaction that ends with an assertion block.
2. **No database-level CREATE.** That grant is removed and revoked if an earlier version left it in place. Migration 000 verifies schema `app` and its owner and never runs CREATE SCHEMA.
3. **Identity anchor.** `profiles` references `identity_anchor.auth_users`, which in turn references `auth.users`, so no Dinsii role touches `auth`. The deletion lifecycle and its tests are described in [identity-anchor.md](identity-anchor.md).
4. **Permanent Supabase-like CI.** The harness and a CI step bootstrap as the non-superuser `supabase_postgres_emu` (see [supabase-provisioning.md](supabase-provisioning.md)).

### Bootstrap hardening (2026-12-09)

Verified locally on PostgreSQL 17.12 and 16.16; not run on Supabase.

1. **Name resolution pinned.** `SET LOCAL search_path = pg_catalog, pg_temp` comes first. Before this, an operator `dinsii_migrator` planted in `public` ran as the administrator on a re-run.
2. **Memberships checked in both directions, every row.** Any other role that can inherit or `SET ROLE` to a Dinsii role is refused. The only exception is an administrator's ADMIN OPTION alone, and only when no non-administrator can use it indirectly.
3. **No silent repair.** `dinsii_api` → `dinsii_system` is granted only when absent. Re-granting had rewritten an unsafe existing membership into a safe one.
4. **NOINHERIT is asserted**, and `createrole_self_grant` is cleared for the run.

The rules and refusal messages are in [supabase-provisioning.md](supabase-provisioning.md) §3 and §3a.

`docs/db-checks.sql` re-checks the same rules after provisioning, so later drift is found too: role attributes including NOINHERIT and NOREPLICATION, the exact `dinsii_api` → `dinsii_system` options (no ADMIN, membership present), every other membership in either direction with the same administrator exception, and anything owned by `dinsii_api` or `dinsii_system` in any schema (§5a).
