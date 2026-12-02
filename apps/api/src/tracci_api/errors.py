from __future__ import annotations

import logging
import uuid
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("tracci_api.errors")


class ApiIssue(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    code: str
    severity: str = "error"
    message: str
    node_id: str | None = Field(default=None, alias="nodeId")
    goal_id: str | None = Field(default=None, alias="goalId")
    cycle_path: list[str] | None = Field(default=None, alias="cyclePath")


class ApiErrorDetail(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    code: str
    message: str
    node_id: str | None = Field(default=None, alias="nodeId")
    goal_id: str | None = Field(default=None, alias="goalId")


class ApiErrorResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    ok: bool = False
    error: ApiErrorDetail
    issues: list[ApiIssue] | None = None
    request_id: str = Field(alias="requestId")
    server_revision: int | None = Field(default=None, alias="serverRevision")


class AppError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        node_id: str | None = None,
        goal_id: str | None = None,
        issues: list[dict[str, Any]] | None = None,
        server_revision: int | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.node_id = node_id
        self.goal_id = goal_id
        self.issues = issues
        self.server_revision = server_revision


def _request_id(request: Request) -> str:
    return getattr(request.state, "request_id", None) or str(uuid.uuid4())


def install_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        payload = ApiErrorResponse(
            error=ApiErrorDetail(
                code=exc.code,
                message=exc.message,
                nodeId=exc.node_id,
                goalId=exc.goal_id,
            ),
            issues=[ApiIssue.model_validate(item) for item in exc.issues] if exc.issues else None,
            requestId=_request_id(request),
            serverRevision=exc.server_revision,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=payload.model_dump(by_alias=True, exclude_none=True),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else None
        loc = ".".join(str(part) for part in (first.get("loc", ()) if first else ()))
        detail_msg = first.get("msg", "Request validation failed.") if first else "Request validation failed."
        safe_message = f"Invalid request input ({loc}): {detail_msg}" if loc else detail_msg
        payload = ApiErrorResponse(
            error=ApiErrorDetail(code="REQUEST_VALIDATION_FAILED", message=safe_message),
            requestId=_request_id(request),
        )
        return JSONResponse(
            status_code=422,
            content=payload.model_dump(by_alias=True, exclude_none=True),
        )

    @app.exception_handler(HTTPException)
    async def handle_http_exception(request: Request, exc: HTTPException) -> JSONResponse:
        code = "UNAUTHORIZED" if exc.status_code == 401 else "FORBIDDEN" if exc.status_code == 403 else "HTTP_ERROR"
        message = str(exc.detail) if isinstance(exc.detail, str) else "Request failed."
        payload = ApiErrorResponse(
            error=ApiErrorDetail(code=code, message=message),
            requestId=_request_id(request),
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=payload.model_dump(by_alias=True, exclude_none=True),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        req_id = _request_id(request)
        # Never expose internal exception messages, SQL traces, or credentials to API callers.
        logger.exception("Unhandled exception [request_id=%s]: %s", req_id, type(exc).__name__)
        payload = ApiErrorResponse(
            error=ApiErrorDetail(
                code="INTERNAL_SERVER_ERROR",
                message="An unexpected server error occurred. Please retry.",
            ),
            requestId=req_id,
        )
        return JSONResponse(
            status_code=500,
            content=payload.model_dump(by_alias=True, exclude_none=True),
        )
