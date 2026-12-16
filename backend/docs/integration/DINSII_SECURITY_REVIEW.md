# Dinsii security review (integration scope)

Date: 2026-12-09. Covers the new code in both repositories and the
configuration around it. No secret values appear in this document.

## Findings

| # | Severity | Finding | Action |
|---|---|---|---|
| F1 | **High** | `Ed-Tech_Backend/.env` contains `DINSII_SUPABASE_SERVICE_ROLE_KEY` and the anon key for project `fipatjxw…`. The file is git-ignored but sits in a **OneDrive-synced** folder, so it is copied to the cloud and to every synced device. A local gitleaks run also flagged it (`gitleaks-report.json`, git-ignored). The API never uses the service-role key. | Remove the service-role key from this `.env`. Rotate it in Supabase (API settings). Move the project out of OneDrive, or exclude `.env`. **Rotation is your decision. Not done.** |
| F2 | **High** | An earlier admin database DSN was reported exposed in a OneDrive `.env`. It is not in the current `.env` (key names checked only) and not in git history. | Before any hosted step, confirm that the `postgres` database password was reset in Supabase after the exposure. Do not reuse the old DSN anywhere. |
| F3 | Medium | `.env` sets `DINSII_SUPABASE_URL` to a value without `https://`, which makes the app fail at import (`Supabase URL must use the http or https URL scheme`). It fails closed, but it means the local backend does not start with this `.env`. | Correct the value to `https://<ref>.supabase.co`, or blank it for local work. |
| F4 | Medium | The hosted dashboard labels the project **PRODUCTION**, while the code and docs treat it as a dev project. | Owner confirmation before any write (see the runbook gate). |
| F5 | Low | CMS live mode stores the Supabase access and refresh tokens in `sessionStorage`. Any XSS in the CMS could read them. | Server data is cleaned before reaching the legacy `innerHTML` templates (`live.js: plain()`, tested), and existing templates use `esc()`. Add a Content-Security-Policy when the CMS is hosted. Consider a backend-for-frontend cookie later. |
| F6 | Low | The super-admin dashboard in live mode still shows generated student and mentor figures. They are labelled "Demo data", but someone could still mistake them for real figures. | Hide or replace them once student and attendance endpoints exist. |
| F7 | Info | `bootstrap-review.txt`, `db-checks-review.txt`, `docs-review.txt`, `integration-review.txt` and `claude-hardening.patch` are untracked in the backend root. | Decide whether to keep them; do not commit them by accident. |

### Status of F1 and F2 (2026-12-16)

The owner states that the existing development credentials are now
restricted to the owner's access. That limits who can read them today. It
does not show that they were not copied while the `.env` was synced, and it
is not rotation. F1 and F2 therefore stay open: **rotation not recorded**.
The checklists are in `DINSII_DEPLOYMENT_RUNBOOK.md` §5. F1 and F2
concern development's credentials; their workstation items apply to both
projects. Staging (`lpopjhjlsunmpwuvlylh`) must use its own, independently
generated credentials (runbook §5a); that is a requirement, not yet a
recorded fact.

## What was checked and found sound

- **Token verification:** JWKS with asymmetric algorithms only, HS* and `none`
  refused at configuration time, issuer and audience pinned, anonymous tokens
  refused, `sub` must be a UUID.
- **Authorization layers for the new endpoints:**
  1. FastAPI policy (`can_manage_content`, `can_publish_content`);
  2. the four-eyes rule in the service;
  3. PostgreSQL RLS (`STAFF_WRITE_CHECK`, staff-only SELECT on drafts);
  4. `audit_log` written only through `dinsii_system`.

  Tests cover each refusal path: parent, student, stranger, editor-approve,
  self-approve, wrong state, missing note, extra body fields and unknown types.
- **SQL injection:** all new SQL uses bound parameters through `sqlalchemy.text`. No string formatting of input.
- **Input validation:** Pydantic `Literal` types for status, action and content
  type; `extra="forbid"` on the transition body; length limits on `note` and
  `after`; UUID path parameters; `limit` between 1 and 100.
- **Error responses:** one envelope. Database errors are reduced to SQLSTATE in
  the logs and answered with a generic 500. The new `details` field carries
  only fixed check names and messages.
- **Request id:** stored only if it matches `[A-Za-z0-9._:-]{1,128}`.
- **CORS:** explicit origins, no wildcard (enforced). The E2E run confirmed that
  the CMS origin is allowed and `https://evil.example` is not.
- **Frontend credentials:** the only key the CMS can hold is the anon
  (publishable) key, in a git-ignored `js/config.js`. A test fails if any
  frontend file contains a database URL, a JWT or a secret-key pattern.
  `fetch` uses `credentials: 'omit'`. Supabase sign-in errors are replaced by
  one generic message, so the form does not reveal whether an account exists.
- **No direct frontend database access:** the CMS has no PostgREST or Supabase
  data calls, and the migrations revoke `anon`, `authenticated` and
  `service_role` on Dinsii tables.
- **Git history:** in both repositories, secret-like patterns appear only in test
  fixtures (placeholder passwords on `example.com` hosts). No real credentials were found.

## Not changed, and why

The following were left untouched because each is a policy decision that
needs approval (task section 15): child authentication, consent recording,
student creation, Auth settings, JWT keys, RLS policies, and `auth.users`
triggers.
