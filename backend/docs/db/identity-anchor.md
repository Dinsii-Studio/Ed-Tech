# Identity anchor and account deletion

Audience: engineers and reviewers working on the Dinsii database and API.
Status as of 2026-12-09: implemented and tested on local PostgreSQL 17.12, with
the bootstrap run as a non-superuser to mirror Supabase. Not applied to Supabase.

## Why the anchor exists

The Blueprint links each Dinsii profile to its Supabase Auth user:
`profiles.id REFERENCES auth.users(id) ON DELETE RESTRICT`. On Supabase, the
migrator cannot create that link:

- Supabase owns the `auth` schema and its tables. Its `postgres` administrator
  holds `USAGE` on `auth` without the grant option, so it cannot pass access on
  to a custom role.
- Supabase states that a table owned by a custom role cannot have a foreign key
  to `auth.users`.
- In the local emulation, migration 001 failed with
  `permission denied for schema auth`.

## Design

```
auth.users (Supabase)  <-- RESTRICT --  identity_anchor.auth_users  <-- RESTRICT --  public.profiles
owner: supabase_auth_admin              owner: the administrator             owner: dinsii_migrator
```

- **Anchor table:** `scripts/db_bootstrap.sql` creates
  `identity_anchor.auth_users (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT, created_at)`.
  - It is owned by the administrator that runs the bootstrap (`postgres` on Supabase).
  - It is the only foreign key into `auth`.
- **Profiles:** migration 001 defines `profiles.id` as a reference to
  `identity_anchor.auth_users(id) ON DELETE RESTRICT`. Before creating anything,
  migration 001 refuses to run if the anchor is missing, is owned by a Dinsii role, or
  does not reference `auth.users` with RESTRICT.
- **No privilege on `auth`:** PostgreSQL checks a foreign key as the owner of the
  referenced table, so no Dinsii role needs any privilege on `auth`. The
  migrator cannot even resolve the name `auth.users`; the checks therefore find
  it through the system catalogs.
- **Integrity:** referential integrity is the same as in the Blueprint. A profile cannot exist
  without an anchor, and an anchor cannot exist without a real auth user.
- **No shortcuts:** the design needs no SECURITY DEFINER function, no BYPASSRLS, and no
  membership in any Supabase role.

### Rights on the anchor (complete list)

| Role | Schema `identity_anchor` | Table `identity_anchor.auth_users` |
|---|---|---|
| administrator (owner) | owner | owner; FORCE RLS applies, and the policy `auth_users_administrator` grants it access |
| `dinsii_migrator` | USAGE | REFERENCES (for the profiles foreign key) |
| `dinsii_system` | USAGE | INSERT on column `id` only. Policy `auth_users_system_insert_own`: the new `id` must equal the verified `app.user_id` |
| `dinsii_api` | none | none |
| PUBLIC, `anon`, `authenticated`, `service_role` | none (revoked explicitly) | none (revoked explicitly) |

The bootstrap's assertion block fails if the grants differ from this list. So do
`docs/db-checks.sql` (`identity_anchor_unexpected_grants`) and the integration tests.

### Writing the anchor

`POST /me/bootstrap` (`app/domain/identity/service.py`) writes the anchor and
then the profile. Both writes happen in the same transaction, as `dinsii_system`,
with the caller's verified `sub` as the context.

The anchor insert uses `ON CONFLICT DO NOTHING` without a conflict target, because
naming a target would need SELECT, which `dinsii_system` deliberately lacks.

## Account deletion lifecycle

**No runtime role can delete an identity, including its own.**
- Neither `dinsii_api` nor `dinsii_system` holds DELETE, UPDATE, SELECT or TRUNCATE on the anchor.
- Neither holds DELETE or TRUNCATE on `profiles`.
- Neither has any access to `auth`.

Account deletion is therefore a **soft delete**: the identity rows stay in place,
stripped of personal data. This keeps the consent and audit records that point to
them valid, which retention requires.

### What happens when both the profile and the anchor row exist

| Step | Who | What | Database boundary |
|---|---|---|---|
| 1. Deactivate | The account itself, through an API request (endpoint not built yet; see "Not built yet") | One transaction as `dinsii_system`: `UPDATE profiles SET status = 'deleted', full_name = 'Deleted account', email = NULL, mobile = NULL, whatsapp_opt_in = false WHERE id = <caller>`, plus an `audit_log` row | Restrictive policy `profiles_system_deletion_own_only` (migration 003) and column-level grants; see "Profile update rules" below. |
| 2. Disable sign-in | Back office, outside the database roles | Supabase Auth admin API `deleteUser(id, shouldSoftDelete = true)`. Supabase keeps the `auth.users` row, sets `deleted_at` and disables the account. | The row stays, so the RESTRICT chain is satisfied. |
| 3. Retain | No action | The anchor and the pseudonymised profile remain, so consents, audit rows and links still resolve. | None needed. |

### Profile update rules (migration 003)

```sql
GRANT SELECT ON TABLE profiles TO dinsii_api;
GRANT SELECT, INSERT ON TABLE profiles TO dinsii_system;
GRANT UPDATE (status, full_name, email, mobile, whatsapp_opt_in) ON TABLE profiles TO dinsii_system;

CREATE POLICY profiles_system ON profiles
  FOR ALL TO dinsii_system USING (true) WITH CHECK (true);              -- permissive
CREATE POLICY profiles_system_deletion_own_only ON profiles
  AS RESTRICTIVE FOR UPDATE TO dinsii_system
  USING (status <> 'deleted')
  WITH CHECK (status <> 'deleted' OR id = (SELECT app.current_user_id()));
```

- **Deletion is one-way.** A profile whose status is `deleted` is frozen for
  every runtime role, its owner included. An UPDATE simply matches no row, so
  no runtime role can reactivate an account.
- **Reactivation** needs a separately authorized administrative procedure. None
  exists yet, and none may be added without review.
- **Only self-deletion.** Only the account itself can set its own profile to
  `deleted`. Another account's attempt, or one with no request context, fails
  with SQLSTATE 42501.
- **Narrow columns.** `dinsii_system` may update only the five granted columns,
  and each has a current use: self-deactivation sets `status` and clears the
  personal fields. It may never update `id`, `created_at`, `updated_at` or
  `last_login_at`; nothing writes `last_login_at` yet. The `updated_at` trigger
  still sets the column, because column privileges are checked only for
  columns the statement itself sets.
- **`dinsii_api`** cannot update `profiles` at all.
- **Authorization model otherwise unchanged.** Apart from deletion, the existing
  model stands. `dinsii_system` is a trusted role, and which profile a request
  may change is decided in the service code. Today the only profile write is
  `POST /me/bootstrap`, for the caller's own id.

**If someone tries a hard delete of an anchored user** (Supabase dashboard
"Delete user", or `deleteUser` without soft delete), it fails with a foreign-key
violation and nothing is deleted. This is intended: a profile can never point at
a missing auth user. An auth user with no Dinsii identity (never bootstrapped)
can still be hard-deleted normally.

**Hard erasure** (removing the profile, then the anchor, then the auth user) is
not available. If a legal requirement ever needs it, it must be a separately
approved and audited procedure:
- a migration-defined purge path for the profile and the rows that reference it;
- then the administrator deletes the anchor row (its owner policy allows this);
- then Supabase deletes the auth user.

The RESTRICT keys force that order: even the anchor's owner cannot remove an
anchor while a profile uses it (tested).

### Authorization boundaries (all tested)

`tests/integration/test_identity_anchor.py` connects as the real `dinsii_api`
role and switches to `dinsii_system` exactly as the API does. It shows:

| Boundary | Test |
|---|---|
| An account can anchor its own id, idempotently, without SELECT | `test_an_account_may_anchor_its_own_id` |
| An account cannot anchor another account's id, and neither can a request with no context | `test_an_account_cannot_anchor_another_accounts_id` |
| `dinsii_api` has no access to the anchor at all | `test_the_api_role_itself_has_no_access_to_the_anchor` |
| No runtime role can DELETE, UPDATE, SELECT or TRUNCATE any anchor, its own or another's | `test_no_runtime_role_can_delete_or_change_an_anchor[own/other]` |
| No runtime role can DELETE or TRUNCATE any profile, as api or as system, own or another's | `test_no_runtime_role_can_delete_a_profile[...]` |
| No runtime role can read or delete `auth.users` | `test_no_runtime_role_can_reach_auth_users[...]` |
| The intended self-deactivation works and keeps the anchor | `test_self_deactivation_still_works` |
| An account cannot delete (soft or hard) another account's profile | `test_an_account_cannot_delete_another_accounts_profile` |
| Without a request context, nothing can be deleted | `test_without_a_request_context_nothing_can_be_deleted` |
| An account cannot undelete, or change any column of, its own deleted profile | `test_an_account_cannot_undelete_its_own_deleted_profile` |
| Another account cannot undelete a deleted profile | `test_another_account_cannot_undelete_a_deleted_profile` |
| Neither runtime role can modify `id` or `created_at`, own or another's | `test_runtime_roles_cannot_modify_id_or_created_at[...]` (8 cases) |
| `dinsii_system` can update the five granted columns and no other column | `test_system_can_update_only_the_granted_columns` |
| `updated_at` is set by the trigger and cannot be set directly | `test_updated_at_is_maintained_by_the_trigger` |
| `dinsii_api` cannot update any profile column, own or another's | `test_the_api_role_still_cannot_update_profiles[...]` (10 cases) |
| The grants and the policy match exactly, read from the catalogs | `test_catalog_checks.py::test_profile_update_grants_are_column_level_and_exact`, `::test_deletion_policy_is_one_way_and_self_only`; `docs/db-checks.sql`: `profiles_update_columns_unexpected`, `profile_deletion_not_one_way_and_self_only` |
| A hard delete of an anchored auth user, run as `supabase_auth_admin`, is blocked | `test_supabase_cannot_hard_delete_an_anchored_auth_user` |
| An auth user without a Dinsii identity can still be deleted | `test_an_auth_user_without_a_dinsii_identity_can_still_be_deleted` |
| The anchor's owner cannot orphan a profile | `test_even_the_anchor_owner_cannot_orphan_a_profile` |

### Not built yet

- **The deletion endpoint and the back-office call to Supabase Auth.** The
  database boundary for them is in place and tested.
- **Guardian and staff profile editing.** These workflows are not
  implemented, and no grant or policy anticipates them. Adding them is a
  separate, reviewed change.
- **Reactivating a deleted account.** This is administrator-only and has no
  procedure yet.
- **Guardian-initiated deletion of a child's login.** The restrictive policy
  allows only self-deletion. When child accounts are built (gap S6), extending
  the policy, for example to an active guardian of the child, is a separate,
  reviewed change.
- **Child account creation by a parent.** It would anchor an id other than the
  caller's, which the anchor policy refuses today. It needs the same kind of
  reviewed extension.
- **Supabase soft-delete behaviour.** This design relies on Supabase's
  documented behaviour (the row is kept and `deleted_at` is set). It has not been
  exercised against the development project.
