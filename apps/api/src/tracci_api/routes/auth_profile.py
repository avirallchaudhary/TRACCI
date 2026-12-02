from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from tracci_api.errors import AppError
from tracci_api.security import AuthenticatedUser, get_current_user
from tracci_api.storage.base import UserProfileRecord, WorkspaceStore

router = APIRouter(prefix="/api/v1", tags=["account"])


class ProfileResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    user_id: str = Field(alias="userId")
    email: str | None = None
    display_name: str | None = Field(default=None, alias="displayName")
    onboarding_completed: bool = Field(alias="onboardingCompleted")
    theme_preference: Literal["dark", "light", "system"] = Field(alias="themePreference")
    created_at: str = Field(alias="createdAt")
    updated_at: str = Field(alias="updatedAt")


class UpdateProfileRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    display_name: str | None = Field(default=None, alias="displayName")
    onboarding_completed: bool | None = Field(default=None, alias="onboardingCompleted")
    theme_preference: Literal["dark", "light", "system"] | None = Field(default=None, alias="themePreference")


class DeleteAccountRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    confirmation: str


def _to_profile_response(rec: UserProfileRecord) -> ProfileResponse:
    resolved_theme: Literal["dark", "light", "system"] = (
        "light"
        if rec.theme_preference == "light"
        else "system"
        if rec.theme_preference == "system"
        else "dark"
    )
    return ProfileResponse(
        userId=rec.user_id,
        email=rec.email,
        displayName=rec.display_name,
        onboardingCompleted=rec.onboarding_completed,
        themePreference=resolved_theme,
        createdAt=rec.created_at,
        updatedAt=rec.updated_at,
    )


def _get_store(request: Request) -> WorkspaceStore:
    return request.app.state.store


@router.get("/me", response_model=ProfileResponse)
async def get_my_profile(
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> ProfileResponse:
    store = _get_store(request)
    rec = await store.get_or_create_profile(user)
    return _to_profile_response(rec)


@router.patch("/me", response_model=ProfileResponse)
async def update_my_profile(
    body: UpdateProfileRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> ProfileResponse:
    clean_name: str | None = None
    if body.display_name is not None:
        trimmed = body.display_name.strip()
        if not trimmed or len(trimmed) > 80:
            raise AppError(422, "INVALID_DISPLAY_NAME", "Display name must be between 1 and 80 characters.")
        clean_name = trimmed

    store = _get_store(request)
    rec = await store.update_profile(
        user,
        display_name=clean_name,
        onboarding_completed=body.onboarding_completed,
        theme_preference=body.theme_preference,
    )
    return _to_profile_response(rec)


@router.post("/account/delete")
async def delete_my_account(
    body: DeleteAccountRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    if body.confirmation.strip() != "DELETE MY ACCOUNT":
        raise AppError(
            422,
            "ACCOUNT_DELETE_CONFIRMATION_REQUIRED",
            'Confirmation phrase must exactly match "DELETE MY ACCOUNT".',
        )
    store = _get_store(request)
    await store.delete_user_account_data(user)
    return {
        "ok": True,
        "deletedUserId": user.user_id,
    }
