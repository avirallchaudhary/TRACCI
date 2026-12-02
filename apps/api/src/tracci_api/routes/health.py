from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from tracci_api.config import Settings
from tracci_api.security import get_rate_limited_ip, get_settings

router = APIRouter(tags=["health"])


@router.get("/health", dependencies=[Depends(get_rate_limited_ip)])
async def health_check(request: Request, settings: Settings = Depends(get_settings)) -> dict[str, object]:
    return {
        "ok": True,
        "service": "tracci-api",
        "version": "1.0.0",
        "environment": settings.env,
        "storageBackend": settings.storage_backend,
        "authConfigured": bool(settings.supabase_jwt_secret or settings.supabase_jwks_url),
        "schemaVersion": 1,
    }
