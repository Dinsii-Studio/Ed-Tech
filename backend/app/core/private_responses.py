from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class PrivateResponsePolicy:
    """Cover validation failures, authentication and guarded database errors too."""

    def __init__(self, app: ASGIApp, prefix: str) -> None:
        self.app = app
        self.learner_prefix = prefix + "/learn/"
        self.identity_paths = {prefix + "/me", prefix + "/parents/children"}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope["path"].removeprefix(scope.get("root_path", ""))
        if path not in self.identity_paths and not path.startswith(self.learner_prefix):
            await self.app(scope, receive, send)
            return

        # Starlette emits unhandled 500s outside application middleware.
        scope.setdefault("state", {})["private_response"] = True

        async def private(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "private, no-store"
            await send(message)

        await self.app(scope, receive, private)
