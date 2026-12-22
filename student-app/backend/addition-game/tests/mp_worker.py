"""A separate OS process playing the role of one Dinsii server worker.

Used by tests/test_multiprocess_attempts.py. Reads one JSON command per line
on stdin and answers one JSON line on stdout. Storage is chosen like the app
does it: DINSII_STORAGE / DINSII_DATABASE_URL / DINSII_PROGRESS_FILE.
Test-only; synthetic data only.
"""

from __future__ import annotations

import json
import sys

from dinsii import config
from dinsii.attempts import AttemptError, AttemptService
from dinsii.repository import open_repository


def main() -> None:
    service = AttemptService(open_repository(config.progress_file()))
    for line in sys.stdin:
        cmd = json.loads(line)
        op = cmd["op"]
        try:
            if op == "recover":
                out = {"ok": True, "counts": service.recover()}
            elif op == "start":
                attempt, resumed = service.start(cmd["student"])
                out = {"ok": True, "attempt_id": attempt.attempt_id, "resumed": resumed,
                       "current": attempt.current}
            elif op == "serve":
                attempt, _question = service.current_question(cmd["attempt_id"])
                out = {"ok": True, "question_number": attempt.current + 1}
            elif op == "answer":
                attempt = service.get(cmd["attempt_id"])
                question = attempt.questions[cmd["question_number"] - 1]
                _a, _q, correct = service.submit(cmd["attempt_id"], cmd["question_number"],
                                                 question.expected_input)
                out = {"ok": True, "correct": correct, "current": attempt.current}
            elif op == "quit":
                print(json.dumps({"ok": True}), flush=True)
                return
            else:
                out = {"ok": False, "error": f"unknown op {op}"}
        except AttemptError as exc:
            out = {"ok": False, "error": type(exc).__name__, "detail": str(exc)}
        print(json.dumps(out), flush=True)


if __name__ == "__main__":
    main()
