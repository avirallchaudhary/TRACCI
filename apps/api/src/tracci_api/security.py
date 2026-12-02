from __future__ import annotations

import logging
import re
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import Depends, Header, Request

from tracci_api.config import Settings
from tracci_api.errors import AppError

_SENSITIVE_PATTERN = re.compile(
    r"(Bearer\s+[A-Za-z0-9\-_\.]+|service_role[^\s,;]*|sb_secret_[^\s,;]*|password[\"'\s:=]+[^\s,;]+)",
    re.IGNORECASE,
)


def redact_sensitive_text(text: str) -> str:
    return _SENSITIVE_PATTERN.sub("[REDACTED]", text)


class RedactingLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_sensitive_text(record.msg)
        if record.args:
            safe_args = tuple(
                redact_sensitive_text(arg) if isinstance(arg, str) else arg
                for arg in (record.args if isinstance(record.args, tuple) else (record.args,))
            )
            record.args = safe_args
        return True


@dataclass(frozen=True)
class AuthenticatedUser:
    user_id: str
    email: str | None
    display_name: str | None
    role: str
    access_token: str


class JwtVerifier:
    """Verifies Supabase Auth or test HS256/JWKS JWT access tokens without trusting client claims."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._jwks_client: jwt.PyJWKClient | None = (
            jwt.PyJWKClient(settings.supabase_jwks_url)
            if settings.supabase_jwks_url and not settings.supabase_jwt_secret
            else None
        )

    def verify_bearer_token(self, token: str) -> AuthenticatedUser:
        cleaned = token.strip()
        if not cleaned or len(cleaned) > 8192:
            raise AppError(401, "INVALID_TOKEN", "Authentication token is missing or malformed.")

        try:
            header = jwt.get_unverified_header(cleaned)
        except jwt.PyJWTError as exc:
            raise AppError(401, "INVALID_TOKEN", "Invalid authentication token header.") from exc

        alg = str(header.get("alg", ""))
        claims: dict[str, Any]
        try:
            if alg.startswith("HS"):
                if not self._settings.supabase_jwt_secret:
                    raise AppError(
                        401,
                        "AUTH_CONFIGURATION_MISSING",
                        "Server JWT verification secret is not configured.",
                    )
                claims = jwt.decode(
                    cleaned,
                    self._settings.supabase_jwt_secret,
                    algorithms=["HS256", "HS384", "HS512"],
                    audience="authenticated",
                    options={"require": ["exp", "sub"]},
                )
            elif alg.startswith(("ES", "RS")):
                if not self._jwks_client:
                    if not self._settings.supabase_jwks_url:
                        raise AppError(
                            401,
                            "AUTH_CONFIGURATION_MISSING",
                            "Server JWKS verification endpoint is not configured.",
                        )
                    self._jwks_client = jwt.PyJWKClient(self._settings.supabase_jwks_url)
                signing_key = self._jwks_client.get_signing_key_from_jwt(cleaned)
                claims = jwt.decode(
                    cleaned,
                    signing_key.key,
                    algorithms=["ES256", "RS256"],
                    audience="authenticated",
                    options={"require": ["exp", "sub"]},
                )
            else:
                raise AppError(401, "INVALID_TOKEN", "Unsupported authentication token algorithm.")
        except jwt.ExpiredSignatureError as exc:
            raise AppError(401, "TOKEN_EXPIRED", "Session expired. Please sign in again.") from exc
        except AppError:
            raise
        except jwt.PyJWTError as exc:
            raise AppError(401, "INVALID_TOKEN", "Authentication token could not be verified.") from exc

        sub = claims.get("sub")
        role = claims.get("role", "authenticated")
        if not isinstance(sub, str) or not sub.strip():
            raise AppError(401, "INVALID_TOKEN", "Token is missing user identity claim.")
        if role not in {"authenticated", "reviewer", "admin"}:
            raise AppError(403, "FORBIDDEN", "Token role is not authorized.")

        user_meta = claims.get("user_metadata")
        display_name = None
        if isinstance(user_meta, dict) and isinstance(user_meta.get("display_name"), str):
            display_name = user_meta["display_name"].strip() or None

        email = claims.get("email")
        return AuthenticatedUser(
            user_id=sub.strip(),
            email=email.strip() if isinstance(email, str) and email.strip() else None,
            display_name=display_name,
            role=str(role),
            access_token=cleaned,
        )


class SlidingWindowRateLimiter:
    """In-memory per-identity rate limiter protecting mutation and account endpoints."""

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self._window_seconds
        with self._lock:
            bucket = self._events[key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= self._max_requests:
                raise AppError(
                    429,
                    "RATE_LIMIT_EXCEEDED",
                    "Too many requests. Please wait a moment and try again.",
                )
            bucket.append(now)


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AppError(401, "MISSING_TOKEN", "Authorization Bearer token is required.")

    token = authorization[7:].strip()
    verifier: JwtVerifier = request.app.state.jwt_verifier
    user = verifier.verify_bearer_token(token)

    limiter: SlidingWindowRateLimiter = request.app.state.rate_limiter
    limiter.check(f"user:{user.user_id}")
    return user


def get_rate_limited_ip(request: Request) -> None:
    limiter: SlidingWindowRateLimiter = request.app.state.rate_limiter
    host = request.client.host if request.client else "unknown"
    limiter.check(f"ip:{host}")
