from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    env: str = "development"
    storage_backend: str = "sqlite"
    sqlite_path: str = "tracci_local.db"
    supabase_url: str | None = None
    supabase_anon_key: str | None = None
    supabase_jwt_secret: str | None = None
    supabase_jwks_url: str | None = None
    supabase_service_role_key: str | None = None
    cors_origins: tuple[str, ...] = ("http://localhost:8081", "http://localhost:8091", "http://localhost:19006")
    rate_limit_requests: int = 120
    rate_limit_window_seconds: int = 60

    @classmethod
    def from_env(cls) -> Settings:
        env = os.getenv("TRACCI_ENV", "development").strip().lower()
        supabase_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/") or None
        supabase_anon_key = os.getenv("SUPABASE_ANON_KEY", "").strip() or None
        supabase_jwt_secret = os.getenv("SUPABASE_JWT_SECRET", "").strip() or None
        default_jwks = f"{supabase_url}/auth/v1/.well-known/jwks.json" if supabase_url else None
        supabase_jwks_url = os.getenv("SUPABASE_JWKS_URL", "").strip() or default_jwks
        supabase_service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip() or None

        default_backend = "supabase" if (supabase_url and supabase_anon_key) else "sqlite"
        storage_backend = os.getenv("TRACCI_STORAGE_BACKEND", default_backend).strip().lower()
        sqlite_path = os.getenv("TRACCI_SQLITE_PATH", "tracci_local.db").strip()

        raw_origins = os.getenv(
            "TRACCI_CORS_ORIGINS",
            "http://localhost:8081,http://localhost:8091,http://localhost:19006",
        )
        cors_origins = tuple(
            cleaned
            for origin in raw_origins.split(",")
            if (cleaned := origin.strip().rstrip("/"))
        )

        rate_limit_requests = int(os.getenv("TRACCI_RATE_LIMIT_REQUESTS", "120"))
        rate_limit_window_seconds = int(os.getenv("TRACCI_RATE_LIMIT_WINDOW_SECONDS", "60"))

        settings = cls(
            env=env,
            storage_backend=storage_backend,
            sqlite_path=sqlite_path,
            supabase_url=supabase_url,
            supabase_anon_key=supabase_anon_key,
            supabase_jwt_secret=supabase_jwt_secret,
            supabase_jwks_url=supabase_jwks_url,
            supabase_service_role_key=supabase_service_role_key,
            cors_origins=cors_origins,
            rate_limit_requests=rate_limit_requests,
            rate_limit_window_seconds=rate_limit_window_seconds,
        )
        settings.validate_runtime_constraints()
        return settings

    def validate_runtime_constraints(self) -> None:
        if self.storage_backend not in {"sqlite", "supabase"}:
            raise ValueError(f"Unsupported TRACCI_STORAGE_BACKEND: {self.storage_backend}")
        if self.env == "production":
            if self.storage_backend != "supabase":
                raise ValueError("Production requires TRACCI_STORAGE_BACKEND=supabase.")
            if not self.supabase_url or not self.supabase_anon_key:
                raise ValueError("Production requires SUPABASE_URL and SUPABASE_ANON_KEY.")
            if not self.supabase_url.startswith("https://"):
                raise ValueError("Production requires an HTTPS SUPABASE_URL.")
            if not self.supabase_jwt_secret and not self.supabase_jwks_url:
                raise ValueError("Production requires SUPABASE_JWT_SECRET or SUPABASE_JWKS_URL.")
