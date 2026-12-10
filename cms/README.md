# Dinsii Studio CMS

Static staff portal (HTML, CSS, vanilla JS) for the Dinsii learning platform. For the
30 December MVP it is a **review-and-publish console**: staff sign in with Supabase,
the FastAPI backend decides their role, and they preview, submit, approve, reject and
publish concepts. Content enters through the backend's import script, not through
editor screens (those come after the pilot).

## Modes

The CMS reads `frontend/js/config.js` (git-ignored; copy `config.example.js`).
Without it, the CMS runs in **demo** mode with built-in sample data.

| Mode | Data | Sign-in |
|---|---|---|
| `demo` | Built-in sample data (all views) | Simulated |
| `mock` | In-memory API that follows the FastAPI contract (synthetic) | `editor@`, `publisher@`, `admin@` or `parent@example.test`, with any 8+ character password |
| `live` | Dinsii FastAPI backend (`/api/v1`) | Supabase Auth email + password; the role comes from `GET /me` |

Only the Supabase **anon / publishable** key may go in `config.js`. The client refuses
to start if it finds a service-role or secret key.

## What live mode does

| Feature | Backend call |
|---|---|
| Sign in (email + password) | Supabase `POST /auth/v1/token?grant_type=password` |
| Role and workspace | `GET /api/v1/me` (`super_admin`, `content_publisher`, `content_editor`; anyone else is refused) |
| Concept list and review queue | `GET /api/v1/cms/concepts` (paged) |
| Lesson preview (title, video, key points, questions with the correct option) | `GET /api/v1/cms/concepts/{id}` |
| Staff list (super admin only; names and roles, no contacts) | `GET /api/v1/cms/staff` |
| All Students (super admin only; display name, board, class, status; paged, every page audited) | `GET /api/v1/cms/students` |
| Submit, approve, reject (note ≥ 5 chars), publish | `POST /api/v1/cms/content/concepts/{id}/transitions` |
| Sign out (revokes the refresh token) | Supabase `POST /auth/v1/logout?scope=local` |
| Forgot password / set new password | Supabase `POST /auth/v1/recover`, `PUT /auth/v1/user` |

In live mode only the Dashboard, Curriculum (concept list) and Publishing & Reviews
views are shown, plus the read-only Staff and All Students lists for a super admin
(no contact, invite or demo data in them). Batches, attendance, analytics, parents,
media and question-bank views are sample data with no backend yet, so they are hidden. Create,
edit, upload and delete actions are refused with a message, not simulated.

The preview shows only what the server sends. A video whose id is the import
placeholder `REPLACE_ME` (any case) is shown as not ready, as the backend's publish
check refuses it.

## Run locally

```bash
cd cms
npm test                     # unit tests (Node 20+, no dependencies)
npm run serve                # http://127.0.0.1:8000/auth.html
node tests/e2e/cms_backend_flow.js <tokens.json>   # against backend/tests/e2e/local_stack.py
```

For live mode locally, copy `frontend/js/config.example.js` to `frontend/js/config.js`,
set `mode: 'live'`, and add `http://127.0.0.1:8000` to the backend's `DINSII_CORS_ORIGINS`.

## Deploy (Vercel)

Create a Vercel project with **Root Directory** `cms`. `vercel.json` sets the build
command, output directory and security headers (CSP, no framing, no referrer).

Set these environment variables in Vercel. `scripts/write-config.js` turns them into
`js/config.js` at build time and fails the build if one is missing or is a secret key:

| Variable | Example |
|---|---|
| `CMS_MODE` | `live` |
| `CMS_API_BASE_URL` | `https://<api>.onrender.com` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | the anon / publishable key |

Also needed outside this folder:

- Backend: add the Vercel origin to `DINSII_CORS_ORIGINS`.
- Supabase: Authentication → URL Configuration → add `https://<cms-domain>/auth.html`
  to the redirect URLs (password reset), keep sign-ups disabled, and use asymmetric
  JWT signing keys (the backend refuses HS256 tokens).
- The CSP allows API calls to `*.supabase.co` and `*.onrender.com`. If the API is
  hosted elsewhere, edit `connect-src` in `vercel.json`.

## Security notes

- Authorization is decided by the backend (roles from `GET /me`, RLS in PostgreSQL).
  The UI only hides what the server would refuse.
- The session lives in `sessionStorage` and is cleared when the tab closes.
- Never commit `frontend/js/config.js`, `.env` files or any key. CI checks that
  `config.js` is not tracked.
