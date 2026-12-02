from __future__ import annotations

import pytest
import httpx

from tracci_api.config import Settings
from tracci_api.errors import AppError
from tracci_api.security import AuthenticatedUser
from tracci_api.storage.supabase_store import SupabaseWorkspaceStore


@pytest.mark.asyncio
async def test_supabase_store_forwards_user_jwt_for_rls_and_isolates_service_role() -> None:
    recorded: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        recorded.append(
            {
                "method": request.method,
                "url": str(request.url),
                "auth": request.headers.get("authorization"),
                "apikey": request.headers.get("apikey"),
            }
        )
        url_str = str(request.url)
        if "/rest/v1/profiles" in url_str and request.method == "GET":
            return httpx.Response(
                200,
                json=[
                    {
                        "id": "user-123",
                        "email": "u@example.com",
                        "display_name": "Tester",
                        "onboarding_completed": False,
                        "theme_preference": "dark",
                        "created_at": "2026-12-01T00:00:00Z",
                        "updated_at": "2026-12-01T00:00:00Z",
                    }
                ],
            )
        if "/rest/v1/goals" in url_str and request.method == "POST":
            return httpx.Response(201, json=[{"id": "row-goal-1"}])
        if "/rest/v1/user_workspaces" in url_str and request.method == "GET":
            return httpx.Response(
                200,
                json=[
                    {
                        "user_id": "user-123",
                        "schema_version": 1,
                        "active_goal_id": None,
                        "goal_order": [],
                        "sample_goal_ids": [],
                        "revision": 0,
                        "updated_at": "2026-12-01T00:00:00Z",
                    }
                ],
            )
        if "/rest/v1/goals" in url_str and request.method == "GET":
            return httpx.Response(200, json=[])
        if "/auth/v1/admin/users/user-123" in url_str and request.method == "DELETE":
            return httpx.Response(200, json={})
        return httpx.Response(200, json=[])

    settings = Settings(
        env="test",
        storage_backend="supabase",
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon-public-key",
        supabase_service_role_key="srv-secret-key",
        supabase_jwt_secret="x" * 32,
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
        store = SupabaseWorkspaceStore(settings, client=http_client)
        user = AuthenticatedUser(
            user_id="user-123",
            email="u@example.com",
            display_name="Tester",
            role="authenticated",
            access_token="user-jwt-token-abc",
        )

        prof = await store.get_or_create_profile(user)
        assert prof.user_id == "user-123"

        # Verify PostgREST queries NEVER use service_role_key — only user's JWT + anon key
        rest_calls = [c for c in recorded if "/rest/v1/" in str(c["url"])]
        assert len(rest_calls) >= 2
        for call in rest_calls:
            assert call["auth"] == "Bearer user-jwt-token-abc"
            assert call["apikey"] == "anon-public-key"

        # Account deletion cleans mutable tables with user JWT (never deleting append-only audit directly),
        # then removes auth user with server service_role_key so ON DELETE CASCADE purges audit history.
        recorded.clear()
        await store.delete_user_account_data(user)
        user_delete_urls = [
            str(c["url"])
            for c in recorded
            if "/rest/v1/" in str(c["url"]) and c["method"] == "DELETE"
        ]
        assert user_delete_urls
        assert all("goal_audit_events" not in u for u in user_delete_urls)
        admin_calls = [c for c in recorded if "/auth/v1/admin/users/" in str(c["url"])]
        assert len(admin_calls) == 1
        assert admin_calls[0]["auth"] == "Bearer srv-secret-key"
        assert admin_calls[0]["apikey"] == "srv-secret-key"


@pytest.mark.asyncio
async def test_supabase_store_url_encodes_filters_and_maps_401() -> None:
    seen_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_urls.append(str(request.url))
        if "unauthorized" in str(request.url):
            return httpx.Response(401, json={"message": "JWT expired"})
        return httpx.Response(200, json=[])

    settings = Settings(
        env="test",
        storage_backend="supabase",
        supabase_url="https://example.supabase.co",
        supabase_anon_key="anon-public-key",
        supabase_jwt_secret="x" * 32,
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
        store = SupabaseWorkspaceStore(settings, client=http_client)
        user = AuthenticatedUser(
            user_id="user-123",
            email="u@example.com",
            display_name="Tester",
            role="authenticated",
            access_token="tok",
        )
        # Attempt filter-injection string as goal_id -> properly percent-encoded
        res = await store.get_goal(user, "goal&or=(user_id.neq.user-123)")
        assert res is None
        assert "goal%26or%3D%28user_id.neq.user-123%29" in seen_urls[0]

        with pytest.raises(AppError) as exc_info:
            await store.get_goal(user, "unauthorized")
        assert exc_info.value.status_code == 401
        assert exc_info.value.code == "TOKEN_EXPIRED"


def test_production_settings_rejects_sqlite_or_missing_supabase(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValueError):
        Settings(env="production", storage_backend="sqlite").validate_runtime_constraints()
    with pytest.raises(ValueError):
        Settings(env="production", storage_backend="supabase", supabase_url=None).validate_runtime_constraints()
    with pytest.raises(ValueError):
        Settings(
            env="production",
            storage_backend="supabase",
            supabase_url="http://insecure.supabase.co",
            supabase_anon_key="anon",
            supabase_jwt_secret="x" * 32,
        ).validate_runtime_constraints()

    monkeypatch.setenv("TRACCI_CORS_ORIGINS", " https://tracci.example/ , https://admin.tracci.example// ")
    parsed = Settings.from_env()
    assert parsed.cors_origins == ("https://tracci.example", "https://admin.tracci.example")
