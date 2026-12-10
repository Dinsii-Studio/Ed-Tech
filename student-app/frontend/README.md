# Dinsii Frontend

The app uses native browser JavaScript modules, HTML, and CSS; no frontend framework
or build tool is present. Start a static file server at the repository root and open
`/frontend/`.

The existing login prototype design is used for student and parent authentication.
Student signup continues into a focused onboarding form; parent login/signup continues
into the provisional child-link and consent flow. Both use the forced mock adapter,
not any configured remote API. Mock data is never persisted.
The student-first onboarding flow can issue a temporary mock link code for a parent;
after linking and draft consent, a parent can prepare a second-parent invitation.
No invite message is sent and no account or relationship is persisted.

Student and parent hash routes render separate app shells. The student app is a
gamified dashboard in the login page's light sky-blue and orange theme: Today (mission,
buddy, brain teaser, daily spin, daily chest), Learn (chapter trail + catalog),
Cognitive games, Ranks, Progress, Shop, Profile and Subscription. A mock student
login now opens `#/student/today` directly; parent flows still go through
parent setup and open the parent app.

Student state (XP, level, diamonds, streak, subject/chapter progress, cart,
plan) lives in `src/shared/state/student-store.js`. It is in-memory only and
resets on reload; every reward, purchase and plan change is simulated and is
labelled as demo in the UI. Shared UI primitives (sheets, toasts, quick quiz,
celebrations, subject/chapter pickers) are in `src/shared/components/`, the
theme in `src/shared/styles/student-theme.css`, and each feature keeps its own
data, page and CSS files. The four parent routes keep their reusable
loading/empty/error states. The Learn route preserves the board → class → subject →
chapter → concept/lesson navigation and published-only mock catalog. The login
prototype keeps its visual design with the added account flows; the original
standalone onboarding prototype remains unchanged:

- `src/features/auth/login-ui.html`
- `src/features/onboarding/get-detailes-ui.html`

The API client defaults to a mock adapter. The browser does not load `.env` files; deployment can inject public values through
`globalThis.DINSII_CONFIG`. Never put service-role keys or other secrets in browser
configuration.

The read-only content API DTOs and provisional authentication/onboarding request
shapes are listed in `../docs/api/contracts.md`. Mock learning responses include
sample CBSE Class 8 Mathematics content and are never persisted. Hindi content
translations and video playback are placeholders. The content Edge Function validates
GET requests and returns `API_CONTRACT_PENDING`; it does not connect to Supabase.
Authentication and onboarding Edge Functions likewise do not perform authentication
or persist user data.
