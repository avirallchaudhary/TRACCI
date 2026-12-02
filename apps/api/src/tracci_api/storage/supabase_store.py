from __future__ import annotations

import logging
from typing import Any
from urllib.parse import quote

import httpx

from tracci_api.config import Settings
from tracci_api.errors import AppError
from tracci_api.security import AuthenticatedUser
from tracci_api.storage.base import (
    AuditEventRecord,
    FeedbackRecord,
    MigrationOutcome,
    UserProfileRecord,
    WorkspaceSnapshotRecord,
)

logger = logging.getLogger("tracci_api.supabase_store")


def _q(val: str) -> str:
    return quote(val, safe="")


def _resolve_active_goal(
    candidate: str | None, goal_order: list[str], existing: set[str]
) -> str | None:
    if isinstance(candidate, str) and candidate in existing:
        return candidate
    for gid in goal_order:
        if gid in existing:
            return gid
    return None


class SupabaseWorkspaceStore:
    """
    Supabase PostgREST + Auth Admin persistence backend.
    Every workspace/goal/node/audit/feedback/profile call forwards the user's verified
    JWT so PostgreSQL Row Level Security enforces ownership natively.
    """

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        if not settings.supabase_url or not settings.supabase_anon_key:
            raise ValueError("SupabaseWorkspaceStore requires SUPABASE_URL and SUPABASE_ANON_KEY.")
        self._base_url = settings.supabase_url.rstrip("/")
        self._anon_key = settings.supabase_anon_key
        self._service_role_key = settings.supabase_service_role_key
        self._client = client or httpx.AsyncClient(timeout=15.0)

    def _user_headers(self, user: AuthenticatedUser, *, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self._anon_key,
            "Authorization": f"Bearer {user.access_token}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers

    async def _req(
        self,
        method: str,
        path: str,
        user: AuthenticatedUser,
        *,
        json_body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        url = f"{self._base_url}/rest/v1/{path}"
        resp = await self._client.request(
            method,
            url,
            headers=self._user_headers(user, prefer=prefer),
            json=json_body,
        )
        if resp.status_code == 401:
            raise AppError(401, "TOKEN_EXPIRED", "Supabase rejected session token.")
        if resp.status_code == 403:
            raise AppError(403, "FORBIDDEN", "Access denied by workspace security policy.")
        if resp.status_code >= 400:
            logger.warning("Supabase REST error status=%s path=%s", resp.status_code, path.split("?")[0])
            raise AppError(502, "CLOUD_STORAGE_ERROR", "Cloud database request failed.")
        if resp.status_code == 204 or not resp.text.strip():
            return None
        return resp.json()

    async def _ensure_workspace_rows(self, user: AuthenticatedUser) -> None:
        default_name = user.display_name or (user.email.split("@", 1)[0] if user.email else "TRACCI User")
        await self._req(
            "POST",
            "profiles?on_conflict=id",
            user,
            json_body={"id": user.user_id, "email": user.email, "display_name": default_name},
            prefer="resolution=ignore-duplicates,return=minimal",
        )
        await self._req(
            "POST",
            "user_workspaces?on_conflict=user_id",
            user,
            json_body={"user_id": user.user_id},
            prefer="resolution=ignore-duplicates,return=minimal",
        )

    async def _sync_goal_nodes(
        self, user: AuthenticatedUser, goal_row_id: str, goal_id: str, graph: dict[str, Any]
    ) -> None:
        await self._req(
            "DELETE",
            f"goal_nodes?user_id=eq.{_q(user.user_id)}&goal_id=eq.{_q(goal_id)}",
            user,
        )
        rows = [
            {
                "user_id": user.user_id,
                "goal_row_id": goal_row_id,
                "goal_id": goal_id,
                "node_id": nid,
                "parent_id": node.get("parentId"),
                "kind": node.get("kind"),
                "title": node.get("title"),
                "description": node.get("description"),
                "status": node.get("status"),
                "priority": node.get("priority"),
                "deadline": node.get("deadline"),
                "order_index": int(node.get("order", 0)),
                "is_required": bool(node.get("isRequired", True)),
                "requires_approval": bool(node.get("requiresApproval", False)),
                "restricted_approval": bool(node.get("restrictedApproval", False)),
                "reviewer_user_id": node.get("reviewerUserId"),
                "submitted_by_user_id": node.get("submittedByUserId"),
                "progress": float(node.get("progress", 0.0)),
                "prerequisite_ids": list(node.get("prerequisiteIds", [])),
                "rejection_reason": node.get("rejectionReason"),
                "rejection_history": list(node.get("rejectionHistory") or []),
            }
            for nid, node in graph.get("nodes", {}).items()
        ]
        if rows:
            await self._req("POST", "goal_nodes", user, json_body=rows, prefer="return=minimal")

    async def _append_audit(
        self,
        user: AuthenticatedUser,
        *,
        goal_id: str,
        node_id: str | None,
        event_type: str,
        details: dict[str, Any] | None,
    ) -> None:
        await self._req(
            "POST",
            "goal_audit_events",
            user,
            json_body={
                "user_id": user.user_id,
                "actor_user_id": user.user_id,
                "goal_id": goal_id,
                "node_id": node_id,
                "event_type": event_type,
                "details": details or {},
            },
            prefer="return=minimal",
        )

    async def get_or_create_profile(self, user: AuthenticatedUser) -> UserProfileRecord:
        await self._ensure_workspace_rows(user)
        rows = await self._req("GET", f"profiles?id=eq.{_q(user.user_id)}&select=*", user)
        row = rows[0]
        return UserProfileRecord(
            user_id=str(row["id"]),
            email=row.get("email"),
            display_name=row.get("display_name"),
            onboarding_completed=bool(row.get("onboarding_completed", False)),
            theme_preference=str(row.get("theme_preference", "dark")),
            created_at=str(row["created_at"]),
            updated_at=str(row["updated_at"]),
        )

    async def update_profile(
        self,
        user: AuthenticatedUser,
        *,
        display_name: str | None = None,
        onboarding_completed: bool | None = None,
        theme_preference: str | None = None,
    ) -> UserProfileRecord:
        await self._ensure_workspace_rows(user)
        patch: dict[str, Any] = {}
        if display_name is not None:
            patch["display_name"] = display_name
        if onboarding_completed is not None:
            patch["onboarding_completed"] = onboarding_completed
        if theme_preference is not None:
            patch["theme_preference"] = theme_preference
        if patch:
            await self._req("PATCH", f"profiles?id=eq.{_q(user.user_id)}", user, json_body=patch)
        return await self.get_or_create_profile(user)

    async def load_workspace(self, user: AuthenticatedUser) -> WorkspaceSnapshotRecord:
        await self._ensure_workspace_rows(user)
        ws_rows = await self._req("GET", f"user_workspaces?user_id=eq.{_q(user.user_id)}&select=*", user)
        ws = ws_rows[0]
        goal_rows = await self._req(
            "GET",
            f"goals?user_id=eq.{_q(user.user_id)}&select=goal_id,is_sample,graph,revision",
            user,
        )
        goals_by_id: dict[str, dict[str, Any]] = {}
        goal_revisions: dict[str, int] = {}
        sample_set: set[str] = set()
        for row in goal_rows or []:
            gid = str(row["goal_id"])
            goals_by_id[gid] = row["graph"]
            goal_revisions[gid] = int(row["revision"])
            if row.get("is_sample"):
                sample_set.add(gid)

        raw_order = list(ws.get("goal_order") or [])
        goal_order = [gid for gid in raw_order if gid in goals_by_id]
        for gid in sorted(goals_by_id.keys()):
            if gid not in goal_order:
                goal_order.append(gid)

        sample_goal_ids = [gid for gid in list(ws.get("sample_goal_ids") or []) if gid in goals_by_id]
        for gid in goal_order:
            if gid in sample_set and gid not in sample_goal_ids:
                sample_goal_ids.append(gid)

        active_goal_id = _resolve_active_goal(ws.get("active_goal_id"), goal_order, set(goals_by_id.keys()))
        return WorkspaceSnapshotRecord(
            schema_version=int(ws.get("schema_version", 1)),
            goals_by_id=goals_by_id,
            goal_order=goal_order,
            sample_goal_ids=sample_goal_ids,
            active_goal_id=active_goal_id,
            workspace_revision=int(ws.get("revision", 0)),
            goal_revisions=goal_revisions,
            updated_at=str(ws.get("updated_at", "")),
        )

    async def get_goal(self, user: AuthenticatedUser, goal_id: str) -> tuple[dict[str, Any], int, bool] | None:
        rows = await self._req(
            "GET",
            f"goals?user_id=eq.{_q(user.user_id)}&goal_id=eq.{_q(goal_id)}&select=graph,revision,is_sample",
            user,
        )
        if not rows:
            return None
        row = rows[0]
        return (row["graph"], int(row["revision"]), bool(row.get("is_sample", False)))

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
    ) -> WorkspaceSnapshotRecord:
        existing = await self.get_goal(user, goal_id)
        if existing is not None:
            raise AppError(409, "DUPLICATE_GOAL_ID", f'Goal "{goal_id}" already exists in workspace.', goal_id=goal_id)

        root_id = graph["mainGoalIds"][0]
        root = graph["nodes"][root_id]
        inserted = await self._req(
            "POST",
            "goals",
            user,
            json_body={
                "user_id": user.user_id,
                "goal_id": goal_id,
                "title": root["title"],
                "description": root.get("description"),
                "status": root["status"],
                "priority": root.get("priority"),
                "deadline": root.get("deadline"),
                "progress_ratio": float(root.get("progress", 0.0)),
                "is_sample": is_sample,
                "graph": graph,
                "revision": 1,
            },
            prefer="return=representation",
        )
        row_id = str(inserted[0]["id"])
        await self._sync_goal_nodes(user, row_id, goal_id, graph)

        snap = await self.load_workspace(user)
        next_order = [*snap.goal_order, *( [goal_id] if goal_id not in snap.goal_order else [] )]
        next_samples = [*snap.sample_goal_ids, *( [goal_id] if is_sample and goal_id not in snap.sample_goal_ids else [] )]
        next_active = goal_id if activate or not snap.active_goal_id else snap.active_goal_id
        await self._req(
            "PATCH",
            f"user_workspaces?user_id=eq.{_q(user.user_id)}",
            user,
            json_body={
                "goal_order": next_order,
                "sample_goal_ids": next_samples,
                "active_goal_id": next_active,
                "revision": snap.workspace_revision + 1,
            },
        )
        await self._append_audit(
            user,
            goal_id=goal_id,
            node_id=node_id or root_id,
            event_type=event_type,
            details=event_details,
        )
        return await self.load_workspace(user)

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
    ) -> WorkspaceSnapshotRecord:
        existing = await self.get_goal(user, goal_id)
        if existing is None:
            raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
        _, current_rev, _ = existing
        target_rev = expected_revision if expected_revision is not None else current_rev
        if expected_revision is not None and current_rev != expected_revision:
            raise AppError(
                409,
                "CONFLICT_STALE_REVISION",
                f'Goal "{goal_id}" has newer changes on the server (revision {current_rev}). Refresh before saving.',
                goal_id=goal_id,
                server_revision=current_rev,
            )

        root_id = graph["mainGoalIds"][0]
        root = graph["nodes"][root_id]
        updated = await self._req(
            "PATCH",
            f"goals?user_id=eq.{_q(user.user_id)}&goal_id=eq.{_q(goal_id)}&revision=eq.{target_rev}",
            user,
            json_body={
                "title": root["title"],
                "description": root.get("description"),
                "status": root["status"],
                "priority": root.get("priority"),
                "deadline": root.get("deadline"),
                "progress_ratio": float(root.get("progress", 0.0)),
                "graph": graph,
                "revision": target_rev + 1,
            },
            prefer="return=representation",
        )
        if not updated:
            latest = await self.get_goal(user, goal_id)
            raise AppError(
                409,
                "CONFLICT_STALE_REVISION",
                f'Goal "{goal_id}" was modified concurrently.',
                goal_id=goal_id,
                server_revision=latest[1] if latest else None,
            )
        await self._sync_goal_nodes(user, str(updated[0]["id"]), goal_id, graph)
        await self._append_audit(
            user,
            goal_id=goal_id,
            node_id=node_id,
            event_type=event_type,
            details=event_details,
        )
        return await self.load_workspace(user)

    async def delete_goal(
        self,
        user: AuthenticatedUser,
        *,
        goal_id: str,
        expected_revision: int | None,
    ) -> WorkspaceSnapshotRecord:
        existing = await self.get_goal(user, goal_id)
        if existing is None:
            raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
        _, current_rev, _ = existing
        if expected_revision is not None and current_rev != expected_revision:
            raise AppError(
                409,
                "CONFLICT_STALE_REVISION",
                f'Goal "{goal_id}" has newer changes on the server (revision {current_rev}). Refresh before deleting.',
                goal_id=goal_id,
                server_revision=current_rev,
            )

        rev_filter = f"&revision=eq.{expected_revision}" if expected_revision is not None else ""
        deleted = await self._req(
            "DELETE",
            f"goals?user_id=eq.{_q(user.user_id)}&goal_id=eq.{_q(goal_id)}{rev_filter}",
            user,
            prefer="return=representation",
        )
        if not deleted:
            raise AppError(409, "CONFLICT_STALE_REVISION", f'Goal "{goal_id}" changed concurrently.', goal_id=goal_id)

        snap = await self.load_workspace(user)
        next_order = [g for g in snap.goal_order if g != goal_id]
        next_samples = [g for g in snap.sample_goal_ids if g != goal_id]
        next_active = _resolve_active_goal(
            None if snap.active_goal_id == goal_id else snap.active_goal_id,
            next_order,
            set(snap.goals_by_id.keys()),
        )
        await self._req(
            "PATCH",
            f"user_workspaces?user_id=eq.{_q(user.user_id)}",
            user,
            json_body={
                "goal_order": next_order,
                "sample_goal_ids": next_samples,
                "active_goal_id": next_active,
                "revision": snap.workspace_revision + 1,
            },
        )
        await self._append_audit(
            user,
            goal_id=goal_id,
            node_id=None,
            event_type="DELETE_MAIN_GOAL",
            details={"deletedGoalId": goal_id},
        )
        return await self.load_workspace(user)

    async def set_active_goal(self, user: AuthenticatedUser, goal_id: str | None) -> WorkspaceSnapshotRecord:
        if goal_id is not None and await self.get_goal(user, goal_id) is None:
            raise AppError(404, "GOAL_NOT_FOUND", f'Cannot activate missing goal "{goal_id}".', goal_id=goal_id)
        snap = await self.load_workspace(user)
        await self._req(
            "PATCH",
            f"user_workspaces?user_id=eq.{_q(user.user_id)}",
            user,
            json_body={"active_goal_id": goal_id, "revision": snap.workspace_revision + 1},
        )
        return await self.load_workspace(user)

    async def migrate_goals(
        self,
        user: AuthenticatedUser,
        *,
        goals_by_id: dict[str, dict[str, Any]],
        goal_order: list[str],
        sample_goal_ids: list[str],
        active_goal_id: str | None,
    ) -> MigrationOutcome:
        snap = await self.load_workspace(user)
        imported: list[str] = []
        skipped: list[str] = []
        conflicts: list[dict[str, Any]] = []
        sample_set = set(sample_goal_ids)

        ordered = [g for g in goal_order if g in goals_by_id] + [
            g for g in sorted(goals_by_id.keys()) if g not in goal_order
        ]
        for gid in ordered:
            graph = goals_by_id[gid]
            if gid in snap.goals_by_id:
                if snap.goals_by_id[gid] == graph:
                    skipped.append(gid)
                else:
                    conflicts.append(
                        {
                            "goalId": gid,
                            "serverRevision": snap.goal_revisions.get(gid, 1),
                            "reason": "CONFLICT_EXISTING_SERVER_GOAL",
                        }
                    )
                continue
            await self.create_goal(
                user,
                goal_id=gid,
                graph=graph,
                is_sample=gid in sample_set,
                activate=(active_goal_id == gid and snap.active_goal_id is None),
                event_type="MIGRATE_LOCAL_GOAL",
                event_details={"importedGoalId": gid},
            )
            imported.append(gid)

        final_snap = await self.load_workspace(user)
        return MigrationOutcome(
            imported_goal_ids=imported,
            skipped_goal_ids=skipped,
            conflicts=conflicts,
            workspace=final_snap,
        )

    async def list_audit_events(
        self, user: AuthenticatedUser, *, goal_id: str | None = None, limit: int = 50
    ) -> list[AuditEventRecord]:
        safe_limit = max(1, min(limit, 200))
        query = f"goal_audit_events?user_id=eq.{_q(user.user_id)}"
        if goal_id:
            query += f"&goal_id=eq.{_q(goal_id)}"
        query += f"&order=created_at.desc&limit={safe_limit}"
        rows = await self._req("GET", query, user)
        return [
            AuditEventRecord(
                id=str(r["id"]),
                goal_id=str(r["goal_id"]),
                node_id=r.get("node_id"),
                event_type=str(r["event_type"]),
                actor_user_id=str(r["actor_user_id"]),
                details=r.get("details") or {},
                created_at=str(r["created_at"]),
            )
            for r in (rows or [])
        ]

    async def create_feedback(
        self,
        user: AuthenticatedUser,
        *,
        category: str,
        subject: str,
        description: str,
        app_version: str | None,
        platform: str | None,
    ) -> FeedbackRecord:
        rows = await self._req(
            "POST",
            "feedback_reports",
            user,
            json_body={
                "user_id": user.user_id,
                "category": category,
                "subject": subject,
                "description": description,
                "app_version": app_version,
                "platform": platform,
            },
            prefer="return=representation",
        )
        r = rows[0]
        return FeedbackRecord(
            id=str(r["id"]),
            category=str(r["category"]),
            subject=str(r["subject"]),
            description=str(r["description"]),
            app_version=r.get("app_version"),
            platform=r.get("platform"),
            created_at=str(r["created_at"]),
        )

    async def lookup_idempotency(
        self, user: AuthenticatedUser, *, key: str, endpoint: str, request_hash: str
    ) -> tuple[int, dict[str, Any]] | None:
        rows = await self._req(
            "GET",
            f"idempotency_keys?user_id=eq.{_q(user.user_id)}&idempotency_key=eq.{_q(key)}&endpoint=eq.{_q(endpoint)}",
            user,
        )
        if not rows:
            return None
        row = rows[0]
        if row["request_hash"] != request_hash:
            raise AppError(422, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was reused with a different payload.")
        return (int(row["status_code"]), dict(row["response_body"]))

    async def save_idempotency(
        self,
        user: AuthenticatedUser,
        *,
        key: str,
        endpoint: str,
        request_hash: str,
        status_code: int,
        response_body: dict[str, Any],
    ) -> None:
        await self._req(
            "POST",
            "idempotency_keys?on_conflict=user_id,idempotency_key,endpoint",
            user,
            json_body={
                "user_id": user.user_id,
                "idempotency_key": key,
                "endpoint": endpoint,
                "request_hash": request_hash,
                "status_code": status_code,
                "response_body": response_body,
            },
            prefer="resolution=merge-duplicates,return=minimal",
        )

    async def delete_user_account_data(self, user: AuthenticatedUser) -> None:
        if not self._service_role_key:
            raise AppError(
                503,
                "ACCOUNT_AUTH_DELETE_UNAVAILABLE",
                "Server Supabase admin credentials are not configured to delete authentication identity.",
            )
        # goal_audit_events is append-only for authenticated JWTs and is purged via auth.users ON DELETE CASCADE.
        for table, col in (
            ("idempotency_keys", "user_id"),
            ("feedback_reports", "user_id"),
            ("goal_nodes", "user_id"),
            ("goals", "user_id"),
            ("user_workspaces", "user_id"),
            ("profiles", "id"),
        ):
            await self._req("DELETE", f"{table}?{col}=eq.{_q(user.user_id)}", user)

        admin_resp = await self._client.delete(
            f"{self._base_url}/auth/v1/admin/users/{_q(user.user_id)}",
            headers={
                "apikey": self._service_role_key,
                "Authorization": f"Bearer {self._service_role_key}",
            },
        )
        if admin_resp.status_code >= 400 and admin_resp.status_code != 404:
            logger.warning("Supabase Admin user delete failed status=%s", admin_resp.status_code)
            raise AppError(502, "ACCOUNT_DELETE_FAILED", "Could not remove cloud authentication account.")
