# Addition Game (Cognitive Games → Math Games → Addition)

The approved standalone Addition Game, integrated into the Dinsii Student App.
The Python engine in `dinsii/` is the source of truth for questions, answer
checking, hints, scoring, mastery and stage unlocking. It is unchanged; only
`dinsii/api.py` gained two parameters (`api_prefix`, `serve_frontend`) that move
the routes and switch off the standalone static mount.

> **Local development with fictional students only.** The Student App session
> is a browser-side mock and this API does not authenticate callers. Do not use
> real student data until the production requirements below are met.

## Run

```bash
cd student-app/backend/addition-game
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt     # Windows
.venv\Scripts\python run_student_app.py
```

Open the URL it prints, `http://127.0.0.1:8000/frontend/`, and always use that
exact address: `localhost` and `127.0.0.1` are different origins with different
mock sessions. Sign in as a student, then Cognitive → Math Games → Addition.

One process serves one origin:

| Path | Serves |
|---|---|
| `/frontend/` | the Student App (`student-app/frontend`) |
| `/supabase/functions/_shared/` | the shared modules the Student App imports |
| `/api/cognitive-games/addition/` | the Addition Game API |

Nothing else under `student-app/` is served (not `backend/`, not `data/`). The
game iframe and its API calls are same-origin: no proxy, no CORS, no second port.
With `python -m http.server` instead, the Student App works but Addition shows
"Back to Cognitive Games" (its API is not on that origin).

Progress is saved in `data/addition_progress.json`, created empty on first start
and Git-ignored (with its `backups/` and `.attempts.json` journal).
`DINSII_PROGRESS_FILE` may only point inside `data/` or the system temporary
folder. Run one process: rounds in progress are held in memory (see the
strict-xfail tests for the multi-process limits).

## How the student is identified

`student-app/frontend/src/features/games/addition/js/studio-session.js` reads the
signed-in student through the Student App's own `mockSession`, never from the
URL, a form or the game's localStorage. It accepts only the Student App's ID
formats (`^[6-9]\d{9}$` for a student's mobile, `parent-<mobile>-child` for a
child account a parent created) and sends the game a pseudonymous ID:

```
"m" + first 31 hex of SHA-256("dinsii-addition:mock-v1:" + accountId)   (mock sessions)
"u" + first 31 hex of SHA-256("dinsii-addition:uuid-v1:" + uuid)        (reserved, future UUIDs)
```

32 characters, within the game's unchanged `^[A-Za-z0-9_-]{1,32}$` rule; stable
for the same account; separate namespaces. It is not anonymous: an unkeyed hash
of a mobile number can be reversed by trying every number.

## Security: prototype vs production

**Today (local prototype).** The game API takes the student ID from the URL
(`/students/{id}...`) and the request body (`POST /students`) and checks only its
format. Round calls (`/attempts/{attempt_id}/...`) need only the server-generated
round ID. There is no authentication or authorization: anyone who can reach the
API can read or play any ID. Students are kept apart only by the browser-side
adapter. The launcher listens on 127.0.0.1 only and keeps the access log off.

**Required before real students use the game** (none of this needs engine changes):

1. **Verified identity.** The Student App uses real Supabase Auth and sends its
   access token on every game API call. A layer in front of the game API
   verifies the token's signature, issuer, audience and expiry (reuse the
   backend's `SupabaseAuthService`).
2. **Server-derived student.** Look up the `students` record for the verified
   user; require the student role, an active student and active consent.
   Derive the game ID on the server with a secret key (HMAC-SHA-256, the `u`
   namespace). Ignore or reject (403) any student ID sent by the browser.
3. **Round ownership.** Every `/attempts/{attempt_id}` call must belong to the
   caller's student (otherwise 404).
4. **Parents.** No gameplay access; any progress view goes through the
   backend's parent-link and consent checks.
5. **Transport and limits.** HTTPS; a path-based reverse proxy routing
   `/api/cognitive-games/addition/*` on the Student App's public origin; CORS
   limited to that origin; rate and body-size limits; logs without identifiers.
6. **Storage.** The PostgreSQL backend (`dinsii/pg`, `alembic.ini`,
   `dinsii/migrate.py`) instead of a local JSON file; one writer or the
   multi-process defects resolved; retention, backups, and deletion when
   consent is revoked.
7. **Profile data.** Name and class from the server-side profile, not the browser.

## Tests

```bash
.venv\Scripts\python -m pytest                      # engine, API and launcher tests
.venv\Scripts\python tests\e2e\run_student_app_e2e.py   # browser: the 5 integration scenarios, screenshots
.venv\Scripts\python tests\e2e\run_frontend_audit.py    # browser: the original 12-format audit, in the Student App
```

The browser tests need Node 18+ and Chrome or Edge (`CHROME_PATH`). All tests use
temporary copies of the regression seed (`tests/fixtures/regression_seed.json`)
or fictional students; they never read a real progress file or backup.

The regression seed is generated, fictional data. Its two students (IDs `7316`
and `83`, "Noor" and "Kiran") and their classes, attempt histories, mastery
values and timestamps were invented and produced with the engine's own
mastery rules. The standalone project's seed, described there as sanitised,
kept real progress records with only names and classes changed, so it was
not reused here.

Deliberate differences from the standalone suite:

- The terminal CLI (`dinsii_addition_game_FIXED.py`) is not part of the
  integration and is not copied. Its six tests skip with the reason and the
  web-path tests that cover the same engine behaviour.
  `test_pg_concurrency.py::test_concurrent_writers_with_a_full_web_round_never_lose_updates`
  replaces the CLI round in the PostgreSQL concurrency test.
- `test_api.py::test_frontend_is_served` skips: the launcher serves the
  frontend now (`tests/test_student_app_launcher.py`).
- `tests/e2e/frontend_audit.mjs` signs in through the Student App and runs its
  checks inside the game frame; its H5 step reopens Addition from Cognitive
  Games instead of typing an ID into the removed game login.
