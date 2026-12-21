"""Run the browser audit of all 12 formats at phone/tablet/desktop sizes.

    python tests/e2e/run_frontend_audit.py

Student App integration: the audit now starts the Student App launcher
(run_student_app.py) and plays inside Cognitive Games -> Addition, signed in
through the Student App's mock session. Each seeded audit student has a
fictional Student App account; its progress is stored under the adapter's
hashed game ID (studio-session.js). Chrome or Edge is used (CHROME_PATH).

Needs Node 18+ and Google Chrome (set CHROME_PATH if not in the default
location). Works on a temporary copy of the data: the real progress file is
never touched. Not part of `pytest` because it needs a browser.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "tests" / "fixtures" / "regression_seed.json"  # generated fictional data; never real files
PORT = "8766"
API = "/api/cognitive-games/addition"
BROWSERS = ("C:/Program Files/Google/Chrome/Application/chrome.exe",
            "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
AUDIT_SIDS = ("hi1", "hi2", "hi3", "xss", "kb", "save1", "rs1", "rs2", "al1", "al2", "al3", "badq")
# Fictional Student App accounts (10-digit mock mobile numbers), one per audit student.
ACCOUNTS = {sid: f"91000000{n:02d}" for n, sid in enumerate(AUDIT_SIDS, start=1)}


def gid(sid: str) -> str:
    """The game ID the Student App adapter derives for this audit student."""
    return "m" + hashlib.sha256(f"dinsii-addition:mock-v1:{ACCOUNTS[sid]}".encode()).hexdigest()[:31]


def check_displayed(path: Path) -> bool:
    """H1: every expression the browser showed must be a pair the stage allows."""
    sys.path.insert(0, str(ROOT))
    from dinsii.stages import LEARNING_STAGES, stage_accepts
    if not path.exists():
        print("[H1] no displayed-expression record")
        return False
    seen = json.loads(path.read_text(encoding="utf-8"))
    bad, count, formats = [], 0, {}
    for q in seen:
        stage = LEARNING_STAGES[q["stage"] - 1]
        pairs = [tuple(p) for p in q["dom"]]
        d = q["display"]
        if q["format"] == "Balance Scale":  # the right pan shows "k + ?"
            pairs.append((d["right_known"], sum(d["left_pan"]) - d["right_known"]))
        if q["format"] == "Compare":
            pairs += [tuple(d["left"]), tuple(d["right"])]
        formats.setdefault(q["stage"], set()).add(q["format"])
        for a, b in pairs:
            count += 1
            if not stage_accepts(stage, a, b):
                bad.append((q["stage"], q["format"], a, b))
    all_formats = all(len(f) == 12 for f in formats.values()) and len(formats) == 4
    print(f"[H1] {count} displayed expressions checked across {len(seen)} questions "
          f"(all 12 formats at each stage: {all_formats}); outside the stage objective: {len(bad)} {bad[:5]}")
    return not bad and all_formats


def main() -> int:
    work = Path(tempfile.mkdtemp(prefix="dinsii-audit-"))
    db = work / "db.json"
    data = json.loads(SEED.read_text(encoding="utf-8"))
    # Audit students start fresh at their stage: no history, no attempts, 0 mastery
    # (the H3 checks count exactly one saved round). The fictional seed student
    # supplies only the profile shape.
    base = {**data["students"]["7316"], "stage_progress": 0.0, "attempts_in_stage": 0,
            "total_attempts": 0, "attempt_history": []}
    for sid, name, idx in [("hi1", "Top", 59), ("hi2", "Top2", 59), ("hi3", "Top3", 59),
                           ("xss", "<img src=x onerror=window.__xss=1>", 0),
                           ("kb", "Keys", 0), ("save1", "Saver", 0),
                           ("rs1", "Restart", 0), ("rs2", "Pending", 0),
                           ("al1", "Align1", 0), ("al2", "Align2", 1), ("al3", "Align3", 2)]:
        data["students"][gid(sid)] = {**base, "student_id": gid(sid), "student_name": name,
                                      "stage_index": idx, "completed_stages": idx}
    # H5: an invalid profile must be quarantined while everyone else plays.
    data["students"][gid("badq")] = {**base, "student_id": gid("badq"), "student_name": "Broken", "stage_index": -1}
    db.write_text(json.dumps(data), encoding="utf-8")
    names = {sid: data["students"][gid(sid)]["student_name"] for sid in AUDIT_SIDS}
    accounts = {sid: {"accountId": ACCOUNTS[sid], "gameId": gid(sid), "name": names[sid]} for sid in AUDIT_SIDS}

    chrome = os.environ.get("CHROME_PATH") or next((b for b in BROWSERS if Path(b).exists()), BROWSERS[0])
    env = {**os.environ, "DINSII_PROGRESS_FILE": str(db), "DINSII_PORT": PORT, "DINSII_AUDIT_OUT": str(work),
           "DINSII_AUDIT_URL": f"http://127.0.0.1:{PORT}/", "DINSII_PYTHON": sys.executable,
           "DINSII_AUDIT_ACCOUNTS": json.dumps(accounts), "CHROME_PATH": chrome}
    def start_server() -> subprocess.Popen:
        proc = subprocess.Popen([sys.executable, str(ROOT / "run_student_app.py")], cwd=ROOT, env=env,
                                stdout=subprocess.DEVNULL)
        for _ in range(300):  # up to 60 s: startup retries pending saves
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}{API}/health", timeout=1)
                break
            except OSError:
                time.sleep(0.2)
        return proc

    # Restart handshake (audit H3 scenarios): the browser script writes
    # restart.req; the server is killed (no clean shutdown) and started again
    # on the same files, then restart.done is written.
    state = {"server": start_server()}
    stop = threading.Event()

    def watch_restarts() -> None:
        req, done = work / "restart.req", work / "restart.done"
        while not stop.is_set():
            if req.exists():
                req.unlink()
                state["server"].kill()
                state["server"].wait(timeout=10)
                state["server"] = start_server()
                done.write_text("ok", encoding="utf-8")
            time.sleep(0.1)

    watcher = threading.Thread(target=watch_restarts, daemon=True)
    watcher.start()
    try:
        code = subprocess.run(["node", str(Path(__file__).with_name("frontend_audit.mjs"))], env=env, timeout=900).returncode
        final = json.loads(db.read_text(encoding="utf-8"))["students"]
        same = final[gid("badq")] == data["students"][gid("badq")]
        print(f"[H5] quarantined profile kept byte-for-byte in value: {same}")
        once = True
        for sid in ("rs1", "rs2"):
            history = final[gid(sid)]["attempt_history"]
            ids = [h.get("attempt_id") for h in history]
            ok = len(history) == 1 and final[gid(sid)]["total_attempts"] == 1 and all(ids) and len(set(ids)) == len(ids)
            print(f"[H3] {sid}: {len(history)} history entr{'y' if len(history) == 1 else 'ies'}, "
                  f"total_attempts={final[gid(sid)]['total_attempts']}, attempt_id recorded={all(ids)} -> "
                  f"{'applied exactly once' if ok else 'WRONG'}")
            once = once and ok
        aligned = check_displayed(work / "displayed.json")
        return code if same and once and aligned else 1
    finally:
        stop.set()
        watcher.join(timeout=5)
        state["server"].terminate()
        state["server"].wait(timeout=10)
        shutil.rmtree(work / "profile", ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
