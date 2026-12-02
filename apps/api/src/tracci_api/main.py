from __future__ import annotations

import logging
import uuid

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from tracci_api.config import Settings
from tracci_api.errors import install_exception_handlers
from tracci_api.routes.auth_profile import router as account_router
from tracci_api.routes.goals import router as goals_router
from tracci_api.routes.health import router as health_router
from tracci_api.routes.workspace import router as workspace_router
from tracci_api.security import JwtVerifier, RedactingLogFilter, SlidingWindowRateLimiter
from tracci_api.storage.sqlite_store import SqliteWorkspaceStore
from tracci_api.storage.supabase_store import SupabaseWorkspaceStore


def _configure_safe_logging() -> None:
    root_logger = logging.getLogger("tracci_api")
    if not any(isinstance(f, RedactingLogFilter) for f in root_logger.filters):
        root_logger.addFilter(RedactingLogFilter())


def create_app(settings: Settings | None = None) -> FastAPI:
    _configure_safe_logging()
    resolved = settings or Settings.from_env()
    resolved.validate_runtime_constraints()

    app = FastAPI(
        title="TRACCI API",
        version="1.0.0",
        description="Authoritative backend API and Goal Engine for TRACCI V1.",
    )
    app.state.settings = resolved
    app.state.jwt_verifier = JwtVerifier(resolved)
    app.state.rate_limiter = SlidingWindowRateLimiter(
        resolved.rate_limit_requests,
        resolved.rate_limit_window_seconds,
    )
    app.state.store = (
        SupabaseWorkspaceStore(resolved)
        if resolved.storage_backend == "supabase"
        else SqliteWorkspaceStore(resolved.sqlite_path)
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    )

    @app.middleware("http")
    async def attach_security_and_request_headers(request: Request, call_next) -> Response:
        request.state.request_id = request.headers.get("X-Request-Id") or str(uuid.uuid4())
        response: Response = await call_next(request)
        response.headers["X-Request-Id"] = request.state.request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
        return response

    install_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(account_router)
    app.include_router(workspace_router)
    app.include_router(goals_router)
    return app


app = create_app()
