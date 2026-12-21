"""FastAPI application: Frontend -> API -> engine -> progress JSON.

Run:  python run_web.py   (or: python -m uvicorn dinsii.api:create_app --factory)

The engine is the single source of truth. The API never sends correct
answers or expected inputs before an answer is submitted.
"""

from __future__ import annotations

import logging
import re
import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config
from .attempts import SAVED, AttemptError, AttemptService
from .questions import FORMATS
from .schemas import (
    AnswerIn, AnswerOut, AttemptStarted, HintOut, JourneyStage, JourneyWorld,
    ProgressOut, QuestionOut, ResultsOut, StageInfo, StudentCreate,
    StudentCreated, StudentOut, STUDENT_ID_PATTERN,
)
from .stages import BASE_PATTERNS, LEARNING_STAGES, TOTAL_STAGES, stage_public
from .repository import open_repository
from .storage import ProfileInvalidError, StorageCorruptError, StorageError, StorageUnavailableError
from .validation import valid_history_entry

_ID_RE = re.compile(STUDENT_ID_PATTERN)
log = logging.getLogger("dinsii.api")

# At startup a progress file that is only BUSY (OneDrive upload, antivirus
# scan) is waited for instead of crashing. Corrupt or invalid files still
# stop startup immediately.
STARTUP_BUSY_WAIT_SECONDS = 120.0
STARTUP_BUSY_PAUSE_SECONDS = 2.0


def _load_at_startup(repo: Any) -> Any:
    deadline = time.monotonic() + STARTUP_BUSY_WAIT_SECONDS
    while True:
        try:
            return repo.load()
        except StorageUnavailableError as exc:
            if time.monotonic() >= deadline:
                raise StorageUnavailableError(
                    f"The progress file was still busy after {int(STARTUP_BUSY_WAIT_SECONDS)} seconds. "
                    "Close the program that has it open (or pause OneDrive sync) and start Dinsii again. "
                    f"Details: {exc}") from exc
            log.warning("Progress file is busy, retrying... (another program, such as OneDrive or "
                        "antivirus, has it open)")
            time.sleep(STARTUP_BUSY_PAUSE_SECONDS)


PROFILE_INVALID_MESSAGE = (
    "Dinsii found a problem in this player's saved progress, so it is being kept safe "
    "and can't be played right now. Please ask a grown-up to check it.")

CORRECT_MESSAGE = "Amazing! You got it!"
TRY_MESSAGE = "Good try! Let's learn together."


def _student_out(profile: dict[str, Any]) -> StudentOut:
    index = profile["stage_index"]
    all_done = index >= TOTAL_STAGES
    # Malformed history entries are skipped for display only (audit H5); the
    # stored history itself is never changed.
    history = [h for h in profile.get("attempt_history", []) if valid_history_entry(h)][-5:]
    return StudentOut(
        student_id=profile["student_id"],
        student_name=profile["student_name"],
        class_level=profile["class_level"],
        stage_number=index + 1,
        current_stage=None if all_done else StageInfo(**stage_public(index)),
        stage_progress=round(float(profile["stage_progress"]), 2),
        mastery_required=config.MASTERY_REQUIRED,
        attempts_in_stage=profile["attempts_in_stage"],
        total_attempts=profile["total_attempts"],
        completed_stages=profile["completed_stages"],
        total_stages=TOTAL_STAGES,
        all_completed=all_done,
        recent_attempts=[
            {k: h[k] for k in ("stage_number", "stage_label", "score", "total_questions",
                               "accuracy_percent", "mastery_gained", "completed_at")}
            for h in reversed(history)
        ],
    )


def create_app(progress_path: Path | None = None, web_dir: Path | None = None,
               backup_on_start: bool = True, repository: Any = None,
               api_prefix: str = "/api", serve_frontend: bool = True) -> FastAPI:
    # Student App integration: `api_prefix` only changes where the routes are
    # registered (the Student App launcher mounts this app under
    # /api/cognitive-games/addition with api_prefix=""), and `serve_frontend`
    # only switches the static mount off (the launcher serves the frontend).
    # The defaults keep the standalone routes and static mount unchanged.
    # Phase 3a: storage goes through a repository. Default (no repository,
    # DINSII_STORAGE unset): the JSON progress file, exactly as before.
    repo = repository if repository is not None else open_repository(progress_path)
    store = getattr(repo, "store", None)  # the ProgressStore in JSON mode
    service = AttemptService(repo)
    web_dir = web_dir or config.WEB_DIR

    app = FastAPI(title="Dinsii — Cognitive Maths API", version="1.0.0")
    app.state.repo = repo
    app.state.store = store
    app.state.attempts = service
    if repo.kind != "json":
        log.warning("Storage backend: %s (Phase 3a test/rehearsal mode; JSON remains the default).", repo.kind)

    # Refuse to start on a corrupt progress file (raises StorageError),
    # then keep a safety copy of the data the server starts from.
    data = _load_at_startup(repo)
    for student_id, report in data.reports.items():
        if report.quarantined:
            log.error("Student profile %r is quarantined (kept unchanged, not playable): %s",
                      student_id, "; ".join(report.errors))
        for warning in report.warnings:
            log.warning("Student profile %r: %s", student_id, warning)
    if backup_on_start:
        try:
            repo.backup("auto")
        except (StorageError, OSError) as exc:
            # The safety copy is a convenience: the data was just read and
            # validated, so a failed copy must not stop the game.
            log.warning("Startup backup could not be made (%s). Dinsii continues; "
                        "the next start will try again.", exc)
    # Audit H3: resume unfinished rounds and retry saves pending at shutdown.
    service.recover()

    @app.exception_handler(AttemptError)
    async def attempt_error_handler(_: Request, exc: AttemptError) -> JSONResponse:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "detail": str(exc)})

    @app.exception_handler(ProfileInvalidError)
    async def profile_invalid_handler(_: Request, exc: ProfileInvalidError) -> JSONResponse:
        # The details go to the server log, not to the (unauthenticated) client.
        log.error("Refused request for quarantined profile: %s", exc)
        return JSONResponse(status_code=409, content={"code": "profile_invalid",
                                                      "detail": PROFILE_INVALID_MESSAGE})

    @app.exception_handler(StorageError)
    async def storage_error_handler(_: Request, exc: StorageError) -> JSONResponse:
        # Temporary contention and confirmed corruption are different things
        # and are reported differently (audit H2). Both are 503 with a code
        # the frontend uses to pick a child-friendly message.
        if isinstance(exc, StorageCorruptError):
            return JSONResponse(status_code=503, content={
                "code": "storage_corrupt",
                "detail": "Dinsii can't open its progress book. Please ask a grown-up to check the server."})
        return JSONResponse(status_code=503, headers={"Retry-After": "2"}, content={
            "code": "storage_busy",
            "detail": "Dinsii is busy for a moment. Please try again."})

    def require_valid_id(student_id: str) -> None:
        if not _ID_RE.match(student_id):
            raise HTTPException(status_code=422, detail="Invalid student ID.")

    def require_student(student_id: str) -> dict[str, Any]:
        require_valid_id(student_id)
        profile = repo.get_student(student_id)
        if profile is None:
            raise HTTPException(status_code=404, detail="Student not found.")
        return profile

    # -- meta -------------------------------------------------------------
    @app.get(f"{api_prefix}/health")
    def health() -> dict[str, Any]:
        data = repo.load()
        pending = sum(1 for a in service.snapshot().values() if a.save_status == "pending_save")
        return {"status": "ok", "stages": TOTAL_STAGES, "formats": len(FORMATS),
                "quarantined_profiles": len(data.quarantined), "pending_saves": pending}

    @app.get(f"{api_prefix}/stages", response_model=list[StageInfo])
    def stages() -> list[StageInfo]:
        return [StageInfo(**stage_public(i)) for i in range(TOTAL_STAGES)]

    # -- students -----------------------------------------------------------
    @app.post(f"{api_prefix}/students", response_model=StudentCreated)
    def create_student(body: StudentCreate) -> StudentCreated:
        profile, is_new = repo.get_or_create_student(body.student_id, body.student_name, body.class_level)
        return StudentCreated(is_new=is_new, student=_student_out(profile))

    @app.get(f"{api_prefix}/students/{{student_id}}", response_model=StudentOut)
    def get_student(student_id: str) -> StudentOut:
        return _student_out(require_student(student_id))

    @app.get(f"{api_prefix}/students/{{student_id}}/progress", response_model=ProgressOut)
    def get_progress(student_id: str) -> ProgressOut:
        profile = require_student(student_id)
        current = profile["stage_index"]
        worlds = []
        for p, (pattern, da, db) in enumerate(BASE_PATTERNS):
            stage_list = []
            for s in range(4):
                index = p * 4 + s
                stage = LEARNING_STAGES[index]
                status = "completed" if index < current else "current" if index == current else "locked"
                stage_list.append(JourneyStage(number=index + 1, label=stage["label"], tier=stage["tier"],
                                               carry_required=stage["carry_required"], status=status))
            worlds.append(JourneyWorld(pattern=pattern, digits_a=da, digits_b=db, stages=stage_list))
        return ProgressOut(student=_student_out(profile), worlds=worlds)

    # -- attempts ---------------------------------------------------------
    @app.post(f"{api_prefix}/students/{{student_id}}/attempts", response_model=AttemptStarted)
    def start_attempt(student_id: str) -> AttemptStarted:
        require_student(student_id)
        attempt, resumed = service.start(student_id)
        return AttemptStarted(
            attempt_id=attempt.attempt_id,
            resumed=resumed,
            stage=StageInfo(**stage_public(attempt.stage_index)),
            total_questions=len(attempt.questions),
            current_question=attempt.current + 1,
            score_so_far=attempt.score,
        )

    @app.get(f"{api_prefix}/attempts/{{attempt_id}}/question", response_model=QuestionOut)
    def get_question(attempt_id: str) -> QuestionOut:
        attempt, question = service.current_question(attempt_id)
        public = question.public_dict()
        return QuestionOut(
            attempt_id=attempt.attempt_id,
            question_number=attempt.current + 1,
            total_questions=len(attempt.questions),
            format_name=public["format_name"],
            instruction=public["instruction"],
            display=public["display"],
            stage=StageInfo(**stage_public(attempt.stage_index)),
        )

    @app.get(f"{api_prefix}/attempts/{{attempt_id}}/hint", response_model=HintOut)
    def get_hint(attempt_id: str) -> HintOut:
        return HintOut(hint=service.hint(attempt_id))

    @app.post(f"{api_prefix}/attempts/{{attempt_id}}/answer", response_model=AnswerOut)
    def submit_answer(attempt_id: str, body: AnswerIn) -> AnswerOut:
        attempt, question, correct = service.submit(attempt_id, body.question_number, body.answer)
        return AnswerOut(
            question_number=body.question_number,
            correct=correct,
            message=CORRECT_MESSAGE if correct else TRY_MESSAGE,
            explanation=question.explanation,
            score_so_far=attempt.score,
            finished=attempt.finished,
            next_question=None if attempt.finished else attempt.current + 1,
            save_status=attempt.save_status if attempt.finished else None,
        )

    def results_out(attempt) -> ResultsOut:
        """Build results. Mastery and unlock data are included ONLY when the
        round was saved to disk (audit C1)."""
        n = len(attempt.questions)
        score = attempt.score
        avg = round(sum(attempt.response_times) / n, 2) if attempt.response_times else 0.0
        question_results = [
            {"question_number": i + 1, "format_name": q.format_name, "correct": attempt.results[i]}
            for i, q in enumerate(attempt.questions[: len(attempt.results)])
        ]
        o = attempt.outcome if attempt.save_status == SAVED else None
        return ResultsOut(
            attempt_id=attempt.attempt_id, saved=o is not None, save_status=attempt.save_status,
            note=attempt.outcome_note, score=score, total_questions=n,
            accuracy_percent=round(score / n * 100, 2), average_response_seconds=avg,
            mastery_before=o.mastery_before if o else None,
            mastery_gained=o.mastery_gained if o else None,
            mastery_after=o.mastery_after if o else None,
            mastery_remaining=o.mastery_remaining if o else None,
            stage=StageInfo(**stage_public(attempt.stage_index)),
            stage_completed=bool(o and o.stage_completed),
            all_stages_completed=bool(o and o.all_stages_completed),
            next_stage=StageInfo(**stage_public(o.next_stage_number - 1)) if o and o.next_stage_number else None,
            question_results=question_results,
        )

    @app.post(f"{api_prefix}/attempts/{{attempt_id}}/finalize", response_model=ResultsOut)
    def finalize_attempt(attempt_id: str) -> ResultsOut:
        """Save a finished round if its save is still pending (idempotent), then
        return its results. 503 (storage_busy) means: not saved yet, retry."""
        return results_out(service.finalize(attempt_id))

    @app.get(f"{api_prefix}/attempts/{{attempt_id}}/results", response_model=ResultsOut)
    def get_results(attempt_id: str) -> ResultsOut:
        """Read-only. 409 save_pending while the round is not saved yet."""
        return results_out(service.results(attempt_id))

    # -- frontend -----------------------------------------------------------
    if serve_frontend and web_dir.exists():
        app.mount("/static", StaticFiles(directory=web_dir), name="static")

        @app.get("/", include_in_schema=False)
        def index() -> FileResponse:
            return FileResponse(web_dir / "index.html")

    return app
