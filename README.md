# Dinsii Studio

Dinsii is an educational technology platform in development for students, families and educators. It brings together competency-based learning, cognitive practice and progress reporting.

A completed lesson tells a family what a student did. It can leave two questions open. **What can the student do independently? What should they practise next?** Our aim is to help students choose their next activity, help guardians understand progress and give educators a way to review the material behind each recommendation.

## What you can explore today

| Product | Current scope |
| --- | --- |
| Student App | Explore the learning hub, English activities and cognitive games such as Addition and Memory Sequence. The local preview uses simulated sign-in and includes sample learning data. |
| Parent Portal | Preview child linking and consent in the Student App’s parent flow. The backend supports listing linked children for authenticated parents. The preview does not establish a guardian relationship or show live academic reports. |
| Content management system (CMS) | Staff can preview concepts and move content through review and publication. Demo mode uses sample content. Live actions require an authorized staff account and a configured backend. |
| Backend | A versioned Python API handles identity, learning and content workflows. FastAPI validates Supabase Auth access tokens and applies access rules before returning protected data. |

## Run the previews

Start from the repository root in a fresh checkout with Python 3 and a modern browser. The previews need no database or account. Use fictional details throughout. For the full media assets and test suite, use a checkout populated by Git LFS.

Run each server in a separate terminal. Stop it with Ctrl+C.

**Student and parent** · Open `http://127.0.0.1:8080/` and choose a role.

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory student-app/frontend
```

**CMS** · Open `http://127.0.0.1:8000/`. Leave the optional local configuration file absent to use demo mode.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory cms/frontend
```

## How the pieces fit together

The browser interfaces use HTML, CSS and JavaScript. Local previews can run independently of the Python service. The diagram separates these preview paths from the configured CMS connection.

```mermaid
flowchart LR
    Student[Student and parent preview] --> Mock[Simulated session and sample data]
    CMS[Staff CMS] -->|Demo| Sample[Sample content]
    CMS -->|Live sign-in| Auth[Supabase Auth]
    CMS -->|Live requests with access token| API[FastAPI]
    API -->|Fetch signing keys| Auth
    API --> DB[(PostgreSQL)]
```

| Directory | Where to start |
| --- | --- |
| [student-app/](student-app/) | [Browser routes](student-app/frontend/src/app/routes.js), learning activities, games and supporting tests |
| [cms/](cms/) | [Staff workflows and configuration](cms/README.md) |
| [backend/](backend/) | [API development and testing](backend/README.md), application services and migrations |
| [.github/workflows/](.github/workflows/) | Automated checks for pull requests |

## Run the tests

Use Node.js 20 or later and npm. From the repository root, run the Student App’s frontend and supporting backend tests, followed by the CMS suite.

```sh
npm --prefix student-app ci
npm --prefix student-app test
npm --prefix cms test
```

The separate FastAPI suite has its own [backend setup](backend/README.md). Use only an approved isolated test environment for database work.

## Privacy and contributions

- Use synthetic records in tests, screenshots and bug reports. Keep credentials, private keys and personal information out of browser code and commits.
- Keep access decisions on the server. Preserve role, guardian relationship and consent checks when extending student data access.
- Discuss substantial changes with the maintainers first. Open a focused pull request with the user impact, test results and any privacy considerations. Include sanitized screenshots for interface changes. Resolve review feedback and wait for required checks and independent approval.

## Where we’re headed

We plan to connect more practice activities to verified learning records, refine adaptive recommendations and make progress easier for families to interpret. A key goal for family reporting is to distinguish missing evidence from a measured result of zero.

## Licensing

Licensing terms have not yet been established for this repository. Contact Dinsii Studio before reusing or redistributing code, content or media.
