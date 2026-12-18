"""Request-body size limit, as a pure ASGI middleware.

Why not FastAPI's/Starlette's built-in ``max_body_size``: when Content-Length
is over the limit but the endpoint never reads the body, the built-in runs the
endpoint to the end (side effects included) and only then swaps its response
for a plain-text 413, outside CORS and outside the API's error envelope.

This middleware instead:

* answers 413 *before* the application runs when Content-Length is over the
  limit, and 400 when Content-Length is not a valid single decimal number
  (RFC 9110 §8.6), so a request is never processed on an ambiguous length;
* counts the bytes of every ``http.request`` message the application actually
  receives, so a body without Content-Length (chunked) is limited too. The
  first message that crosses the limit raises :class:`RequestBodyTooLarge`
  instead of being returned: nothing is truncated, and at most one message
  beyond the limit is ever held. ``http.disconnect`` passes through unchanged;
* uses the API's error envelope for both answers. When the endpoint reads the
  body, the 413 is an ``HTTPException``, so the application's own handler
  renders it; if it escapes before a response started, this middleware renders
  the same 413. After a response has started it is re-raised (never hidden).

Registered inside CORS (app/main.py), so error responses keep CORS headers.
"""

from __future__ import annotations

import re

from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import HTTP_ERROR_CODES, HTTP_ERROR_MESSAGES, _error_response

_DECIMAL = re.compile(r"[0-9]+")
INVALID_CONTENT_LENGTH_MESSAGE = "The Content-Length header is invalid."


class RequestBodyTooLarge(HTTPException):
    """The request body is larger than the configured limit."""

    def __init__(self) -> None:
        super().__init__(status_code=413, detail=HTTP_ERROR_MESSAGES[413])


class _InvalidContentLength(Exception):
    pass


def declared_content_length(scope: Scope) -> int | None:
    """Content-Length from the raw headers; None if absent.

    Several Content-Length headers are accepted only if they are identical.
    Anything but one decimal number (signs, spaces, lists, underscores, empty)
    raises :class:`_InvalidContentLength`.
    """
    values = {
        value.decode("latin-1").strip()
        for name, value in scope.get("headers", [])
        if name.lower() == b"content-length"
    }
    if not values:
        return None
    if len(values) != 1:
        raise _InvalidContentLength
    (value,) = values
    if not _DECIMAL.fullmatch(value):
        raise _InvalidContentLength
    return int(value)


class RequestBodyLimitMiddleware:
    """Refuse HTTP request bodies larger than ``max_body_bytes`` with a 413."""

    def __init__(self, app: ASGIApp, *, max_body_bytes: int) -> None:
        if isinstance(max_body_bytes, bool) or max_body_bytes < 1:
            raise ValueError("max_body_bytes must be a positive integer")
        self.app = app
        self.max_body_bytes = max_body_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        try:
            declared = declared_content_length(scope)
        except _InvalidContentLength:
            await _reply(scope, receive, send, 400, INVALID_CONTENT_LENGTH_MESSAGE)
            return
        if declared is not None and declared > self.max_body_bytes:
            await _reply(scope, receive, send, 413, HTTP_ERROR_MESSAGES[413])
            return

        limit = self.max_body_bytes
        received = 0
        response_started = False

        async def limited_receive() -> Message:
            nonlocal received
            if received > limit:  # the application asked again after the 413 signal
                raise RequestBodyTooLarge()
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise RequestBodyTooLarge()
            return message

        async def tracking_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, tracking_send)
        except RequestBodyTooLarge:
            if response_started:
                raise
            await _reply(scope, receive, send, 413, HTTP_ERROR_MESSAGES[413])


async def _reply(scope: Scope, receive: Receive, send: Send, status: int, message: str) -> None:
    response = _error_response(status, HTTP_ERROR_CODES[status], message)
    await response(scope, receive, send)
