# Dinsii Student and Parent App

This repository contains the student and parent web application and Supabase Edge
Functions only. The CMS is a separate application and is not part of this repository.

## Phase 1 foundation

- Frontend: native browser JavaScript modules, HTML, and CSS. No framework or
  bundler is introduced. The existing sign-in prototype design is retained and has
  student/parent login and signup flows.
- Student onboarding collects name, class, education board, medium, preferred
  language, and interests. The student-first flow issues a mock parent-link code;
  the parent-first flow previews child linking, consent, and optional second-parent
  invitation.
- The student shell provides Today, Learn, Cognitive, Ranks, Progress, Profile, and
  Subscription routes. Learn contains the Step 2 mock catalog; the other pages use
  shared loading, empty, and error states. The parent shell remains separate.
- The Learn lesson detail includes a mock video-progress simulator, difficulty-based
  quizzes with one-question check/retry feedback, answer review, concept mastery, and
  recent learning activity. All learning state is in memory and resets when the mock
  runtime restarts.
- API: the existing JSON-envelope client is used with a forced mock adapter for
  these flows. Mock credentials are not checked; no account or session is saved.
  Learning attempts and video progress are held in memory only.
- Backend: Supabase Edge Functions live in `supabase/functions/`. Authentication,
  onboarding, student link-code, parent-access, and content-read handlers validate
  provisional contracts and return `API_CONTRACT_PENDING` (501). The learning Edge
  Function runs the same mock-backed quiz/progress business logic as the mock adapter;
  no function connects to a database.
- Database schema and migrations are intentionally not defined here.

## Run the frontend

From the repository root, start any static file server, for example:

```bash
python -m http.server 8000
```

Open `http://localhost:8000/frontend/` to go directly to the existing sign-in
prototype. Use **I’m a Child** to create or sign in as a student, or **I’m a Parent**
to log in or create a parent account. Use mock OTP `1234`.

To play **Cognitive → Math Games → Addition**, start the app with the Addition
Game launcher instead (it serves the Student App and the game's Python API on
one origin, `http://127.0.0.1:8000/frontend/`); see
`backend/addition-game/README.md`. Local development with fictional students only.

- **Child:** after signup or login OTP, a student who has not finished onboarding
  opens the original Get Details UI
  (`frontend/src/features/onboarding/get-detailes-ui.html`, connected by
  `get-details-flow.js`). Answers are saved as a draft after each step, so an
  unfinished onboarding resumes where it stopped. On the Results step,
  **Go to my dashboard** saves the profile, marks onboarding complete and opens
  `#/student/today`, which shows the saved name, class and avatar. A returning
  child whose onboarding is complete goes straight to Today.
- **Parent:** OTP login opens Get Details to set up a separate child account
  (its own id, linked to the parent). Finishing it switches the tab to that
  child's student session and opens `#/student/today`; a returning parent whose
  child is set up goes straight there. Password login opens the parent shell;
  signup continues to child linking and the draft consent interface.

Student account status is kept in `localStorage` (`dinsii.mock.student-accounts`,
keyed by mobile number) and the signed-in role in `sessionStorage`
(`dinsii.mock.session`). This is mock-only and not real authentication.

On completion, the mock flows can open the separate student or parent app shell.
The student Learn page preserves the Step 2 board → class → subject → chapter →
concept/lesson flow. Other student and parent routes are Phase 1 navigation shells,
not connected product features.

## Tests

With Node.js installed, run `npm test` for the frontend and backend foundation tests.
There are no third-party package dependencies.

## Environment and integration boundary

The frontend defaults to mock mode. `.env.example` lists public runtime settings only;
the static frontend does not load dotenv files. The browser runtime configuration is
provided through `globalThis.DINSII_CONFIG` when a non-mock API is approved. Never put
service-role keys or other secrets in frontend configuration.

The Learn demo uses sample CBSE Class 8 Mathematics content through the mock API only.
Its question difficulty assignments, answer checking, and mastery thresholds are
provisional and require academic/product review. The video player simulates playback;
it has no media asset.
It is marked pending academic review, is not persisted, and does not connect to the
Supabase database. Database schema, credentials, migrations, and live content
integration are deferred until the database owner approves the contract.
