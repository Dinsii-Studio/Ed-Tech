import logging
import re
import traceback
from collections.abc import Iterator, Mapping
from typing import Any

import asyncpg
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.db.session import ProfileSuspendedError
from app.domain.errors import DomainError
from app.schemas.errors import ErrorDetail, ErrorResponse

logger = logging.getLogger(__name__)

HTTP_ERROR_CODES = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "content_too_large",
    422: "validation_error",
    429: "rate_limited",
    502: "bad_gateway",
    503: "service_unavailable",
}

HTTP_ERROR_MESSAGES = {
    400: "The request could not be processed.",
    401: "Authentication is required.",
    403: "You do not have permission to perform this action.",
    404: "The requested resource was not found.",
    405: "The HTTP method is not allowed for this resource.",
    409: "The request conflicts with the current state of the resource.",
    413: "The request body is too large.",
    422: "Request validation failed.",
    429: "Too many requests. Please try again later.",
    502: "An upstream service returned an invalid response.",
    503: "The service is temporarily unavailable.",
}


class AppError(Exception):
    """Base exception for predictable, client-facing application errors."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status_code: int = 400,
        details: list[dict[str, Any]] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details
        self.headers = headers


def _error_response(
    status_code: int,
    code: str,
    message: str,
    *,
    details: list[dict[str, Any]] | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    payload = ErrorResponse(error=ErrorDetail(code=code, message=message, details=details))
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(mode="json"),
        headers=headers,
    )


# --- Database errors in logs ------------------------------------------------------
#
# hide_parameters=True keeps bound values out of SQLAlchemy's messages, but the
# server's own text still reaches str(exc): asyncpg appends DETAIL (for example
# "Key (lower(email))=(...)" or "Failing row contains (...)"), and messages such
# as "invalid input syntax" quote the rejected value. So when a database error
# is anywhere in an exception's chain, only safe metadata is logged: exception
# class names, the SQLSTATE and the code location (file, line, function, source
# line), never an exception message, DETAIL, CONTEXT, HINT or parameters.

DATABASE_ERROR_TYPES: tuple[type[BaseException], ...] = (DBAPIError, asyncpg.PostgresError)
_REQUEST_ID_PATTERN = re.compile(r"[A-Za-z0-9._:-]{1,128}")
_INTERNAL_ERROR = ("internal_error", "An unexpected error occurred.")


def _exception_chain(exc: BaseException) -> Iterator[BaseException]:
    seen: set[int] = set()
    current: BaseException | None = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        yield current
        current = current.__cause__ or current.__context__


def is_database_error(exc: BaseException) -> bool:
    """True if a database error is the exception or anywhere in its chain."""
    return any(isinstance(item, DATABASE_ERROR_TYPES) for item in _exception_chain(exc))


def database_error_sqlstate(exc: BaseException) -> str | None:
    """The five-character SQLSTATE from the chain, if the driver reported one."""
    for item in _exception_chain(exc):
        for candidate in (item, getattr(item, "orig", None)):
            for attribute in ("sqlstate", "pgcode"):
                value = getattr(candidate, attribute, None)
                if isinstance(value, str) and re.fullmatch(r"[0-9A-Z]{5}", value):
                    return value
    return None


def _safe_request_id(request: Request) -> str | None:
    value = request.headers.get("x-request-id")
    if value is not None and _REQUEST_ID_PATTERN.fullmatch(value):
        return value
    return None


def _code_location(exc: BaseException) -> str:
    """The stack of the outermost exception: code only, no runtime values."""
    return "".join(traceback.format_list(traceback.extract_tb(exc.__traceback__))).rstrip()


def log_unhandled_error(request: Request, exc: BaseException) -> None:
    """Log an unhandled error; database errors are reduced to safe metadata."""
    if not is_database_error(exc):
        logger.error(
            "Unhandled error while processing %s %s",
            request.method,
            request.url.path,
            exc_info=(type(exc), exc, exc.__traceback__),
        )
        return
    exception_types = " <- ".join(
        f"{type(item).__module__}.{type(item).__qualname__}" for item in _exception_chain(exc)
    )
    sqlstate = database_error_sqlstate(exc)
    request_id = _safe_request_id(request)
    logger.error(
        "Unhandled database error while processing %s %s "
        "(sqlstate=%s, exception=%s, request_id=%s); "
        "message and diagnostics withheld\n%s",
        request.method,
        request.url.path,
        sqlstate or "unknown",
        exception_types,
        request_id or "-",
        _code_location(exc),
        extra={
            "db_sqlstate": sqlstate,
            "db_exception_types": exception_types,
            "request_id": request_id,
        },
    )


class DatabaseErrorGuard:
    """Answer database errors with the generic 500 and stop them propagating.

    Starlette's ServerErrorMiddleware always re-raises after the 500 handler
    runs, so the server (uvicorn) would log the full exception again, DETAIL
    included. This middleware sits inside it and handles database errors
    first. Other errors pass through unchanged.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        response_started = False

        async def tracking_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)
        except Exception as exc:
            if not is_database_error(exc):
                raise
            log_unhandled_error(Request(scope), exc)
            if not response_started:
                response = _error_response(500, *_INTERNAL_ERROR)
                await response(scope, receive, send)


def register_exception_handlers(app: FastAPI) -> None:
    """Install handlers that return the same error envelope for all failures."""

    # Added after the application's other middleware, so it is the outermost
    # of them: the 500 it sends is the same as the handler's below.
    app.add_middleware(DatabaseErrorGuard)

    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        return _error_response(
            exc.status_code,
            exc.code,
            exc.message,
            details=exc.details,
            headers=exc.headers,
        )

    @app.exception_handler(DomainError)
    async def handle_domain_error(_: Request, exc: DomainError) -> JSONResponse:
        return _error_response(
            exc.status_code,
            exc.code,
            exc.message,
            details=list(exc.details) if exc.details else None,
        )

    @app.exception_handler(ProfileSuspendedError)
    async def handle_profile_suspended(_: Request, __: ProfileSuspendedError) -> JSONResponse:
        # Manual §6.3 step 5: a profile that is not active is refused at once.
        return _error_response(403, "account_suspended", "This account is not active.")

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = [
            {
                "location": ".".join(str(part) for part in error["loc"]),
                "message": error["msg"],
            }
            for error in exc.errors()
        ]
        return _error_response(
            422,
            "validation_error",
            HTTP_ERROR_MESSAGES[422],
            details=details,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = (
            exc.detail.strip()
            if isinstance(exc.detail, str) and exc.detail.strip()
            else HTTP_ERROR_MESSAGES.get(exc.status_code, "Request failed.")
        )
        return _error_response(
            exc.status_code,
            HTTP_ERROR_CODES.get(exc.status_code, "http_error"),
            message,
            headers=exc.headers,
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        log_unhandled_error(request, exc)
        headers = (
            {"Cache-Control": "private, no-store"}
            if getattr(request.state, "private_response", False)
            else None
        )
        return _error_response(500, *_INTERNAL_ERROR, headers=headers)
