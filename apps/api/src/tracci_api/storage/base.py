from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

from tracci_api.security import AuthenticatedUser


@dataclass(frozen=True)
class UserProfileRecord:
    user_id: str
    email: str | None
    display_name: str | None
    onboarding_completed: bool
    theme_preference: str
    created_at: str
    updated_at: str


@dataclass(frozen=True)
class WorkspaceSnapshotRecord:
    schema_version: int
    goals_by_id: dict[str, dict[str, Any]]
    goal_order: list[str]
    sample_goal_ids: list[str]
    active_goal_id: str | None
    workspace_revision: int
    goal_revisions: dict[str, int]
    updated_at: str


@dataclass(frozen=True)
class AuditEventRecord:
    id: str
    goal_id: str
    node_id: str | None
    event_type: str
    actor_user_id: str
    details: dict[str, Any]
    created_at: str


@dataclass(frozen=True)
class FeedbackRecord:
    id: str
    category: str
    subject: str
    description: str
    app_version: str | None
    platform: str | None
    created_at: str


@dataclass(frozen=True)
class MigrationOutcome:
    imported_goal_ids: list[str]
    skipped_goal_ids: list[str]
    conflicts: list[dict[str, Any]]
    workspace: WorkspaceSnapshotRecord


class WorkspaceStore(Protocol):
    async def get_or_create_profile(self, user: AuthenticatedUser) -> UserProfileRecord: ...

    async def update_profile(
        self,
        user: AuthenticatedUser,
        *,
        display_name: str | None = None,
        onboarding_completed: bool | None = None,
        theme_preference: str | None = None,
    ) -> UserProfileRecord: ...

    async def load_workspace(self, user: AuthenticatedUser) -> WorkspaceSnapshotRecord: ...

    async def get_goal(
        self, user: AuthenticatedUser, goal_id: str
    ) -> tuple[dict[str, Any], int, bool] | None: ...

    async def create_goal(
        self,
        user: AuthenticatedUser,
        *,
        goal_id: str,
        graph: dict[str, Any],
        is_sample: bool,
        activate: bool,
        event_type: str,
        node_id: str | None = None,
        event_details: dict[str, Any] | None = None,
    ) -> WorkspaceSnapshotRecord: ...

    async def update_goal(
        self,
        user: AuthenticatedUser,
        *,
        goal_id: str,
        graph: dict[str, Any],
        expected_revision: int | None,
        event_type: str,
        node_id: str | None = None,
        event_details: dict[str, Any] | None = None,
    ) -> WorkspaceSnapshotRecord: ...

    async def delete_goal(
        self,
        user: AuthenticatedUser,
        *,
        goal_id: str,
        expected_revision: int | None,
    ) -> WorkspaceSnapshotRecord: ...

    async def set_active_goal(
        self, user: AuthenticatedUser, goal_id: str | None
    ) -> WorkspaceSnapshotRecord: ...

    async def migrate_goals(
        self,
        user: AuthenticatedUser,
        *,
        goals_by_id: dict[str, dict[str, Any]],
        goal_order: list[str],
        sample_goal_ids: list[str],
        active_goal_id: str | None,
    ) -> MigrationOutcome: ...

    async def list_audit_events(
        self, user: AuthenticatedUser, *, goal_id: str | None = None, limit: int = 50
    ) -> list[AuditEventRecord]: ...

    async def create_feedback(
        self,
        user: AuthenticatedUser,
        *,
        category: str,
        subject: str,
        description: str,
        app_version: str | None,
        platform: str | None,
    ) -> FeedbackRecord: ...

    async def lookup_idempotency(
        self, user: AuthenticatedUser, *, key: str, endpoint: str, request_hash: str
    ) -> tuple[int, dict[str, Any]] | None: ...

    async def save_idempotency(
        self,
        user: AuthenticatedUser,
        *,
        key: str,
        endpoint: str,
        request_hash: str,
        status_code: int,
        response_body: dict[str, Any],
    ) -> None: ...

    async def delete_user_account_data(self, user: AuthenticatedUser) -> None: ...
