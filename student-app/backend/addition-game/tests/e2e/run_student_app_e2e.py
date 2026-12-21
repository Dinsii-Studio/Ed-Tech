"""Run the Student App integration browser test (Cognitive Games → Addition).

    python tests/e2e/run_student_app_e2e.py      (from student-app/backend/addition-game)

Starts the single-process launcher (run_student_app.py) on a NEW temporary,
empty progress file, then drives headless Chrome or Edge through the five
integration scenarios and takes screenshots at 375, 820 and 1280 px.
Fictional students only; the real progress file is never touched.
Needs Node 18+ and Chrome or Edge (set CHROME_PATH to choose).
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PORT = os.environ.get("DINSII_E2E_PORT", "8767")
BROWSERS = ("C:/Program Files/Google/Chrome/Application/chrome.exe",
            "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
            "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
            "C:/Program Files/Microsoft/Edge/Application/msedge.exe")


def browser() -> str:
    if os.environ.get("CHROME_PATH"):
        return os.environ["CHROME_PATH"]
    for candidate in BROWSERS:
        if Path(candidate).exists():
            return candidate
    raise SystemExit("No Chrome or Edge found: set CHROME_PATH.")


def main() -> int:
    work = Path(os.environ.get("DINSII_E2E_OUT") or tempfile.mkdtemp(prefix="dinsii-studio-e2e-"))
    work.mkdir(parents=True, exist_ok=True)
    data = Path(tempfile.mkdtemp(prefix="dinsii-studio-e2e-data-"))
    progress = data / "addition_progress.json"  # new and empty: created by the launcher
    env = {**os.environ, "DINSII_PROGRESS_FILE": str(progress), "DINSII_PORT": PORT,
           "DINSII_E2E_OUT": str(work), "DINSII_E2E_URL": f"http://127.0.0.1:{PORT}",
           "CHROME_PATH": browser()}
    server = subprocess.Popen([sys.executable, str(ROOT / "run_student_app.py")], cwd=ROOT, env=env,
                              stdout=subprocess.DEVNULL)
    try:
        for _ in range(150):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/cognitive-games/addition/health", timeout=1)
                break
            except OSError:
                time.sleep(0.2)
        code = subprocess.run(["node", str(Path(__file__).with_name("student_app_e2e.mjs"))],
                              env=env, timeout=900).returncode
        return code
    finally:
        server.terminate()
        server.wait(timeout=10)
        shutil.rmtree(work / "profile", ignore_errors=True)
        shutil.rmtree(data, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
