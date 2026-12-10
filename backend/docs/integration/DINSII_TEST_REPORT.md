# Dinsii test report

Run date: 2026-12-09, on Windows 11, Python 3.13.2, Node 22.23.0, and Docker `postgres:17` on loopback.

## Results

| Suite | Passed | Failed | Skipped | Not run or blocked |
|---|---|---|---|---|
| Backend, full (`pytest`, with database) | **1158** | 0 | 5 | — |
| … of which new: `tests/integration/test_cms_api.py` | 22 | 0 | 0 | — |
| … of which new: `tests/unit/test_cms_rules.py` | 10 | 0 | 0 | — |
| Backend lint and format (`ruff check`, `ruff format --check`) | clean | — | — | — |
| Backend types (`mypy`, 49 files) | clean | — | — | — |
| CMS (`npm test`, `node --test`) | **21** | 0 | 0 | — |
| End to end: CMS client → FastAPI → PG17 (`tests/e2e/cms_backend_flow.js`) | **16** | 0 | 0 | — |
| CMS pages, JavaScript syntax (`node --check` on every script and inline block) | 7 of 7 | 0 | — | — |
| CMS in a real browser (clicking through the UI) | — | — | — | **Not run**: no browser automation was available in this session |
| Main app API tests | — | — | — | **Blocked**: repository not available |
| Hosted Supabase smoke test (`tests/supabase_smoke`) | — | — | 1 | **Blocked**: execution gate not satisfied |

The 5 skipped backend tests are all opt-in by design:
- `supabase_smoke`, which needs `DINSII_SUPABASE_SMOKE=1`;
- three tests in `test_live_supabase` against the legacy project;
- the destructive local migration test (`test_postgres_migrations`), which has its own opt-in.

Baseline before any change: 772 passed and 359 skipped without a database; the
database suite alone passed 357 of 357. Nothing regressed.

## End-to-end data flow (task Phase 6, checks 1–8)

| # | Check | Result |
|---|---|---|
| 1 | CMS requests concepts from FastAPI (editor token, real `api.js`) | PASS |
| 2–3 | FastAPI reads the seeded rows; staff see drafts; placements are correct | PASS |
| — | CMS role comes from `/me` (editor → `ce`, cannot publish) | PASS |
| 4–5 | Main-app contract read (student): the same code, difficulty and minutes as the CMS; no drafts | PASS* |
| — | Editor submits; publisher approves and publishes through the CMS client | PASS |
| — | The published change appears in the student read | PASS |
| 6 | No token → 401; tampered token → 401; parent or student on `/cms` → 403; self-approval → 403 | PASS |
| 7 | Unknown action → 422; reject without note → 422; bad UUID → 422; unknown id → 404 | PASS |
| 8 | Publishing a draft → 409 `invalid_transition` (state constraint); database constraints covered by `test_constraints.py` | PASS |
| — | CORS: CMS origin allowed, another origin refused | PASS |
| — | `/health`, `/readyz`, `/openapi.json` (new paths present), `/docs` | PASS |

\* Because the main app repository is missing, check 4–5 calls the endpoint
the main app will use, with a synthetic student token. It verifies the
contract, not the app.

Database state after the run: six `audit_log` rows matching the six
successful transitions (submit, approve, publish, archive, restore, submit),
each with a request id. Refused attempts wrote no rows.

## How to reproduce

```bash
# Backend: full suite (loopback PostgreSQL only; any superuser URL works)
export DINSII_TEST_PG_ADMIN_URL=postgresql://<superuser>:<pw>@127.0.0.1:55432/postgres
python -m pytest -q
# The current Ed-Tech_Backend/.env breaks import (see security review F3).
# Until it is fixed, prefix the command with blank Supabase settings:
#   DINSII_SUPABASE_URL= DINSII_SUPABASE_ANON_KEY= DINSII_SUPABASE_SERVICE_ROLE_KEY= DINSII_ENVIRONMENT=test

# End to end
python -m tests.e2e.local_stack --port 8765 --tokens /tmp/tokens.json --cors-origin http://127.0.0.1:8000
# in Ed-Tech_CMS:
npm test
node tests/e2e/cms_backend_flow.js /tmp/tokens.json
```

## Git state (nothing committed or pushed)

- **Backend:** the new and edited files are listed in the audit §4. They sit
  on top of the 126 paths already staged or modified on
  `feat/dinsii-six-step-database-foundation`. Review them with `git status`
  and `git diff`. The new files are untracked.
- **CMS:** branch `feat/fastapi-integration`; all changes are uncommitted.
