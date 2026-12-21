"""Central configuration for Dinsii.

All tunable values live here so the CLI, the API and the tests share them.
The learning rules (session size, mastery points) are the original engine's
values and must not be changed without a curriculum decision.
"""

from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent

# --- Learning rules (unchanged from the original CLI engine) -------------
SESSION_SIZE = 12
PASS_POINTS_PER_PERFECT_ATTEMPT = 50.0
MASTERY_REQUIRED = 100.0
# Mastery accumulates in steps of 50/12, so float sums such as
# 45.833 + 54.166 can land a hair under 100. Treat that as 100.
MASTERY_EPSILON = 1e-6

# --- Persistence -----------------------------------------------------------
DEFAULT_PROGRESS_FILE = PROJECT_ROOT / "dinsii_student_progress.json"
MAX_AUTO_BACKUPS = 20
# Windows sharing violations (another process, OneDrive, antivirus) are
# retried for this long before an operation is reported as unavailable.
READ_RETRY_SECONDS = 3.0
WRITE_RETRY_SECONDS = 5.0
LOCK_TIMEOUT_SECONDS = 15.0


def progress_file() -> Path:
    """Progress database path. Override with DINSII_PROGRESS_FILE (tests do)."""
    override = os.environ.get("DINSII_PROGRESS_FILE")
    return Path(override) if override else DEFAULT_PROGRESS_FILE


# --- Web server --------------------------------------------------------------
WEB_DIR = PROJECT_ROOT / "web"
HOST = os.environ.get("DINSII_HOST", "127.0.0.1")
PORT = int(os.environ.get("DINSII_PORT", "8000"))

# Attempts are kept in memory and in the attempt journal (audit H3).
# Unfinished rounds expire after this long WITHOUT ACTIVITY (start/resume or
# an answer resets the clock); rounds waiting to be saved never expire.
ATTEMPT_TTL_SECONDS = 4 * 60 * 60
# Finished rounds' results stay available (e.g. after a restart) this long.
# Permanent learning history lives in the progress file and never expires.
RESULT_TTL_SECONDS = 24 * 60 * 60
