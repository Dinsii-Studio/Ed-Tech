"""Read-only student lessons."""

from uuid import UUID

from fastapi import APIRouter, Depends
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.deps import get_database, get_user_id
from app.db.session import Database
from app.domain.curriculum.learner import chapter_lessons, lesson_detail
from app.schemas.learn import ChapterLessons, LearnerError, LearnerLesson

router = APIRouter(
    prefix="/learn",
    responses={
        status: {"model": LearnerError} for status in (401, 403, 404, 405, 413, 422, 500, 503)
    },
)


class LearnerCachePolicy:
    """Keep learner and guardian identity responses private, including errors."""

    def __init__(self, app: ASGIApp, prefix: str) -> None:
        self.identity_paths = {prefix + "/me", prefix + "/parents/children"}
        self.app = app
        self.prefix = prefix + "/learn/"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope["path"].removeprefix(scope.get("root_path", ""))
        if path not in self.identity_paths and not path.startswith(self.prefix):
            await self.app(scope, receive, send)
            return

        # Starlette emits unhandled 500s outside application middleware.
        scope.setdefault("state", {})["private_response"] = True

        async def private(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "private, no-store"
            await send(message)

        await self.app(scope, receive, private)


@router.get("/chapters/{chapter_id}/concepts")
async def list_chapter_concepts(
    chapter_id: UUID,
    user_id: UUID = Depends(get_user_id),
    database: Database = Depends(get_database),
) -> ChapterLessons:
    return await chapter_lessons(database, user_id, chapter_id)


@router.get("/concepts/{concept_id}")
async def get_lesson(
    concept_id: UUID,
    user_id: UUID = Depends(get_user_id),
    database: Database = Depends(get_database),
) -> LearnerLesson:
    return await lesson_detail(database, user_id, concept_id)
