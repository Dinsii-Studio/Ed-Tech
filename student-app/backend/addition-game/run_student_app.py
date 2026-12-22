"""Dinsii Student App + Addition Game, one process, one origin (development).

    python run_student_app.py            (from student-app/backend/addition-game)

Serves, on http://127.0.0.1:8000 (override with DINSII_PORT):

    /frontend/                         the Student App (student-app/frontend, unchanged)
    /supabase/functions/_shared/       browser-shared modules the Student App imports
    /api/cognitive-games/addition/...  the Addition Game API (dinsii.api)

Only those two folders are served (not the whole student-app/ folder as with
`python -m http.server`), so backend/ and the game's data/ are never reachable.

Both come from the same scheme, host and port, so the game's iframe and its
API calls are same-origin: no proxy, no CORS, no second port.

Progress is kept in a NEW, Git-ignored file: data/addition_progress.json
(created empty on first start). DINSII_PROGRESS_FILE may point elsewhere only
inside data/ or the system temporary folder (tests), never at a real student
progress file or backup.

LOCAL DEVELOPMENT ONLY, FICTIONAL STUDENTS ONLY. The Student App session is a
browser-side mock; this API does not authenticate callers. See README.md.
"""

from __future__ import annotations

import mimetypes
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STUDENT_APP_DIR = ROOT.parent.parent  # student-app/
FRONTEND_DIR = STUDENT_APP_DIR / "frontend"
# The Student App frontend imports these shared modules from outside frontend/
# (features/learn/content-data.js, services/api/mock-adapter.js).
SHARED_DIR = STUDENT_APP_DIR / "supabase" / "functions" / "_shared"
DATA_DIR = ROOT / "data"
DEFAULT_PROGRESS_FILE = DATA_DIR / "addition_progress.json"
API_PREFIX = "/api/cognitive-games/addition"
HOST = "127.0.0.1"
DEFAULT_PORT = 8000

# Windows can map .js to text/plain through the registry; browsers refuse to
# run ES modules served that way.
for _type, _ext in (("text/javascript", ".js"), ("text/javascript", ".mjs"), ("text/css", ".css"),
                    ("image/svg+xml", ".svg"), ("image/webp", ".webp"), ("application/json", ".json")):
    mimetypes.add_type(_type, _ext)


class UnsafeProgressFile(ValueError):
    """DINSII_PROGRESS_FILE points outside the allowed development folders."""


def _inside(path: Path, folder: Path) -> bool:
    try:
        path.resolve().relative_to(folder.resolve())
        return True
    except ValueError:
        return False


def resolve_progress_file(environ: dict[str, str] | None = None) -> Path:
    """The progress file to use: data/addition_progress.json by default.
    An override must stay inside data/ or the system temporary folder, so the
    launcher can never open the standalone game's real progress file or backups."""
    value = (environ if environ is not None else os.environ).get("DINSII_PROGRESS_FILE", "").strip()
    if not value:
        return DEFAULT_PROGRESS_FILE
    path = Path(value)
    if not (_inside(path, DATA_DIR) or _inside(path, Path(tempfile.gettempdir()))):
        raise UnsafeProgressFile(
            "DINSII_PROGRESS_FILE must be inside student-app/backend/addition-game/data/ "
            "or the system temporary folder.")
    return path


def ensure_progress_file(path: Path) -> None:
    """Create a new, empty progress file if none exists. The empty file is
    written by the engine's own store (one unchanged transaction), so its
    format is exactly the engine's."""
    if path.exists():
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    from dinsii.storage import ProgressStore
    with ProgressStore(path).transaction():
        pass


def create_launcher_app(progress_path: Path | None = None, *, backup_on_start: bool = True):
    """The Student App frontend and the Addition Game API on one origin."""
    from fastapi import FastAPI
    from fastapi.responses import RedirectResponse
    from fastapi.staticfiles import StaticFiles

    from dinsii.api import create_app

    path = progress_path or resolve_progress_file()
    ensure_progress_file(path)
    game = create_app(path, backup_on_start=backup_on_start, api_prefix="", serve_frontend=False)

    app = FastAPI(title="Dinsii Student App (development)", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.game = game
    app.state.progress_file = path

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/frontend/")

    app.mount(API_PREFIX, game, name="addition-game")
    app.mount("/supabase/functions/_shared", StaticFiles(directory=SHARED_DIR), name="student-app-shared")
    app.mount("/frontend", StaticFiles(directory=FRONTEND_DIR, html=True), name="student-app")
    return app


def main() -> int:
    import uvicorn

    try:
        path = resolve_progress_file()
    except UnsafeProgressFile as exc:
        print(f"Not started: {exc}", file=sys.stderr)
        return 2
    os.environ["DINSII_PROGRESS_FILE"] = str(path)
    port = int(os.environ.get("DINSII_PORT", str(DEFAULT_PORT)))
    app = create_launcher_app(path)
    # Use this exact URL: localhost and 127.0.0.1 are different origins with
    # different (mock) sessions.
    print(f"Dinsii Student App: http://{HOST}:{port}/frontend/")
    print("Local development only, fictional students only. Press Ctrl+C to stop.")
    # access_log off: request paths contain (hashed) student IDs.
    uvicorn.run(app, host=HOST, port=port, log_level="warning", access_log=False)
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT))
    raise SystemExit(main())
