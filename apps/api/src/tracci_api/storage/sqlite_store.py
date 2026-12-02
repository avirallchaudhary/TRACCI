from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from typing import Any

from tracci_api.errors import AppError
from tracci_api.security import AuthenticatedUser
from tracci_api.storage.base import (
    AuditEventRecord,
    FeedbackRecord,
    MigrationOutcome,
    UserProfileRecord,
    WorkspaceSnapshotRecord,
)


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _resolve_active_goal(
    candidate: str | None, goal_order: list[str], existing: set[str]
) -> str | None:
    if isinstance(candidate, str) and candidate in existing:
        return candidate
    for gid in goal_order:
        if gid in existing:
            return gid
    return None


class SqliteWorkspaceStore:
    """
    Transactional SQLite store enforcing strict per-user WHERE user_id = ? isolation,
    optimistic revision locking, materialized goal_nodes, audit trail, and idempotency.
    """

    def __init__(self, db_path: str) -> None:
        self._db_path = db_path
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA foreign_keys = ON;")
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS profiles (
                  user_id TEXT PRIMARY KEY,
                  email TEXT,
                  display_name TEXT,
                  onboarding_completed INTEGER NOT NULL DEFAULT 0,
                  theme_preference TEXT NOT NULL DEFAULT 'system',
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS user_workspaces (
                  user_id TEXT PRIMARY KEY,
                  schema_version INTEGER NOT NULL DEFAULT 1,
                  active_goal_id TEXT,
                  goal_order_json TEXT NOT NULL DEFAULT '[]',
                  sample_goal_ids_json TEXT NOT NULL DEFAULT '[]',
                  revision INTEGER NOT NULL DEFAULT 0,
                  updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS goals (
                  id TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL,
                  goal_id TEXT NOT NULL,
                  title TEXT NOT NULL,
                  status TEXT NOT NULL,
                  progress_ratio REAL NOT NULL DEFAULT 0,
                  is_sample INTEGER NOT NULL DEFAULT 0,
                  graph_json TEXT NOT NULL,
                  revision INTEGER NOT NULL DEFAULT 1,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL,
                  UNIQUE (user_id, goal_id)
                );

                CREATE TABLE IF NOT EXISTS goal_nodes (
                  id TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL,
                  goal_row_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
                  goal_id TEXT NOT NULL,
                  node_id TEXT NOT NULL,
                  parent_id TEXT,
                  kind TEXT NOT NULL,
                  title TEXT NOT NULL,
                  status TEXT NOT NULL,
                  priority TEXT,
                  deadline TEXT,
                  is_required INTEGER NOT NULL DEFAULT 1,
                  requires_approval INTEGER NOT NULL DEFAULT 0,
                  progress REAL NOT NULL DEFAULT 0,
                  order_index INTEGER NOT NULL DEFAULT 0,
                  updated_at TEXT NOT NULL,
                  UNIQUE (user_id, goal_id, node_id)
                );

                CREATE TABLE IF NOT EXISTS goal_audit_events (
                  id TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL,
                  actor_user_id TEXT NOT NULL,
                  goal_id TEXT NOT NULL,
                  node_id TEXT,
                  event_type TEXT NOT NULL,
                  details_json TEXT NOT NULL,
                  created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS idempotency_keys (
                  user_id TEXT NOT NULL,
                  idempotency_key TEXT NOT NULL,
                  endpoint TEXT NOT NULL,
                  request_hash TEXT NOT NULL,
                  status_code INTEGER NOT NULL,
                  response_json TEXT NOT NULL,
                  created_at TEXT NOT NULL,
                  PRIMARY KEY (user_id, idempotency_key, endpoint)
                );

                CREATE TABLE IF NOT EXISTS feedback_reports (
                  id TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL,
                  category TEXT NOT NULL,
                  subject TEXT NOT NULL,
                  description TEXT NOT NULL,
                  app_version TEXT,
                  platform TEXT,
                  created_at TEXT NOT NULL
                );
                """
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _ensure_user_rows(self, user: AuthenticatedUser) -> None:
        now = _utc_now()
        default_name = user.display_name or (user.email.split("@", 1)[0] if user.email else "TRACCI User")
        self._conn.execute(
            """
            INSERT OR IGNORE INTO profiles (user_id, email, display_name, onboarding_completed, theme_preference, created_at, updated_at)
            VALUES (?, ?, ?, 0, 'dark', ?, ?)
            """,
            (user.user_id, user.email, default_name, now, now),
        )
        self._conn.execute(
            """
            INSERT OR IGNORE INTO user_workspaces (user_id, schema_version, active_goal_id, goal_order_json, sample_goal_ids_json, revision, updated_at)
            VALUES (?, 1, NULL, '[]', '[]', 0, ?)
            """,
            (user.user_id, now),
        )

    def _sync_goal_nodes(self, user_id: str, goal_row_id: str, goal_id: str, graph: dict[str, Any], now: str) -> None:
        self._conn.execute(
            "DELETE FROM goal_nodes WHERE user_id = ? AND goal_id = ?",
            (user_id, goal_id),
        )
        for nid, node in graph.get("nodes", {}).items():
            self._conn.execute(
                """
                INSERT INTO goal_nodes (
                  id, user_id, goal_row_id, goal_id, node_id, parent_id, kind, title, status,
                  priority, deadline, is_required, requires_approval, progress, order_index, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    user_id,
                    goal_row_id,
                    goal_id,
                    nid,
                    node.get("parentId"),
                    node.get("kind"),
                    node.get("title"),
                    node.get("status"),
                    node.get("priority"),
                    node.get("deadline"),
                    1 if node.get("isRequired", True) else 0,
                    1 if node.get("requiresApproval", False) else 0,
                    float(node.get("progress", 0.0)),
                    int(node.get("order", 0)),
                    now,
                ),
            )

    def _append_audit(
        self,
        *,
        user_id: str,
        actor_user_id: str,
        goal_id: str,
        node_id: str | None,
        event_type: str,
        details: dict[str, Any] | None,
        now: str,
    ) -> None:
        self._conn.execute(
            """
            INSERT INTO goal_audit_events (id, user_id, actor_user_id, goal_id, node_id, event_type, details_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                user_id,
                actor_user_id,
                goal_id,
                node_id,
                event_type,
                json.dumps(details or {}),
                now,
            ),
        )

    def _read_snapshot_locked(self, user: AuthenticatedUser) -> WorkspaceSnapshotRecord:
        self._ensure_user_rows(user)
        ws_row = self._conn.execute(
            "SELECT * FROM user_workspaces WHERE user_id = ?",
            (user.user_id,),
        ).fetchone()
        goal_rows = self._conn.execute(
            "SELECT goal_id, is_sample, graph_json, revision FROM goals WHERE user_id = ?",
            (user.user_id,),
        ).fetchall()

        goals_by_id: dict[str, dict[str, Any]] = {}
        goal_revisions: dict[str, int] = {}
        sample_set: set[str] = set()
        for row in goal_rows:
            gid = str(row["goal_id"])
            goals_by_id[gid] = json.loads(row["graph_json"])
            goal_revisions[gid] = int(row["revision"])
            if row["is_sample"]:
                sample_set.add(gid)

        raw_order: list[str] = json.loads(ws_row["goal_order_json"])
        goal_order = [gid for gid in raw_order if gid in goals_by_id]
        for gid in sorted(goals_by_id.keys()):
            if gid not in goal_order:
                goal_order.append(gid)

        sample_goal_ids = [gid for gid in json.loads(ws_row["sample_goal_ids_json"]) if gid in goals_by_id]
        for gid in goal_order:
            if gid in sample_set and gid not in sample_goal_ids:
                sample_goal_ids.append(gid)

        active_goal_id = _resolve_active_goal(ws_row["active_goal_id"], goal_order, set(goals_by_id.keys()))
        return WorkspaceSnapshotRecord(
            schema_version=int(ws_row["schema_version"]),
            goals_by_id=goals_by_id,
            goal_order=goal_order,
            sample_goal_ids=sample_goal_ids,
            active_goal_id=active_goal_id,
            workspace_revision=int(ws_row["revision"]),
            goal_revisions=goal_revisions,
            updated_at=str(ws_row["updated_at"]),
        )

    async def get_or_create_profile(self, user: AuthenticatedUser) -> UserProfileRecord:
        with self._lock:
            self._ensure_user_rows(user)
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM profiles WHERE user_id = ?", (user.user_id,)).fetchone()
            return UserProfileRecord(
                user_id=str(row["user_id"]),
                email=row["email"],
                display_name=row["display_name"],
                onboarding_completed=bool(row["onboarding_completed"]),
                theme_preference=str(row["theme_preference"]),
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
        with self._lock:
            self._ensure_user_rows(user)
            row = self._conn.execute("SELECT * FROM profiles WHERE user_id = ?", (user.user_id,)).fetchone()
            next_name = display_name if display_name is not None else row["display_name"]
            next_onboarded = (
                int(row["onboarding_completed"])
                if onboarding_completed is None
                else (1 if onboarding_completed else 0)
            )
            next_theme = theme_preference if theme_preference is not None else str(row["theme_preference"])
            now = _utc_now()
            self._conn.execute(
                """
                UPDATE profiles
                SET display_name = ?, onboarding_completed = ?, theme_preference = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (next_name, next_onboarded, next_theme, now, user.user_id),
            )
            self._conn.commit()
            return await self.get_or_create_profile(user)

    async def load_workspace(self, user: AuthenticatedUser) -> WorkspaceSnapshotRecord:
        with self._lock:
            snap = self._read_snapshot_locked(user)
            self._conn.commit()
            return snap

    async def get_goal(
        self, user: AuthenticatedUser, goal_id: str
    ) -> tuple[dict[str, Any], int, bool] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT graph_json, revision, is_sample FROM goals WHERE user_id = ? AND goal_id = ?",
                (user.user_id, goal_id),
            ).fetchone()
            if not row:
                return None
            return (json.loads(row["graph_json"]), int(row["revision"]), bool(row["is_sample"]))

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
        with self._lock:
            self._ensure_user_rows(user)
            existing = self._conn.execute(
                "SELECT 1 FROM goals WHERE user_id = ? AND goal_id = ?",
                (user.user_id, goal_id),
            ).fetchone()
            if existing:
                raise AppError(409, "DUPLICATE_GOAL_ID", f'Goal "{goal_id}" already exists in workspace.', goal_id=goal_id)

            root_id = graph["mainGoalIds"][0]
            root = graph["nodes"][root_id]
            now = _utc_now()
            row_id = str(uuid.uuid4())
            self._conn.execute(
                """
                INSERT INTO goals (id, user_id, goal_id, title, status, progress_ratio, is_sample, graph_json, revision, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    row_id,
                    user.user_id,
                    goal_id,
                    root["title"],
                    root["status"],
                    float(root.get("progress", 0.0)),
                    1 if is_sample else 0,
                    json.dumps(graph),
                    now,
                    now,
                ),
            )
            self._sync_goal_nodes(user.user_id, row_id, goal_id, graph, now)

            ws_row = self._conn.execute(
                "SELECT * FROM user_workspaces WHERE user_id = ?",
                (user.user_id,),
            ).fetchone()
            goal_order: list[str] = json.loads(ws_row["goal_order_json"])
            if goal_id not in goal_order:
                goal_order.append(goal_id)
            sample_ids: list[str] = json.loads(ws_row["sample_goal_ids_json"])
            if is_sample and goal_id not in sample_ids:
                sample_ids.append(goal_id)
            active_goal_id = goal_id if activate or not ws_row["active_goal_id"] else ws_row["active_goal_id"]
            self._conn.execute(
                """
                UPDATE user_workspaces
                SET active_goal_id = ?, goal_order_json = ?, sample_goal_ids_json = ?, revision = revision + 1, updated_at = ?
                WHERE user_id = ?
                """,
                (active_goal_id, json.dumps(goal_order), json.dumps(sample_ids), now, user.user_id),
            )
            self._append_audit(
                user_id=user.user_id,
                actor_user_id=user.user_id,
                goal_id=goal_id,
                node_id=node_id or root_id,
                event_type=event_type,
                details=event_details,
                now=now,
            )
            self._conn.commit()
            return self._read_snapshot_locked(user)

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
        with self._lock:
            row = self._conn.execute(
                "SELECT id, revision FROM goals WHERE user_id = ? AND goal_id = ?",
                (user.user_id, goal_id),
            ).fetchone()
            if not row:
                raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
            current_rev = int(row["revision"])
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
            now = _utc_now()
            self._conn.execute(
                """
                UPDATE goals
                SET title = ?, status = ?, progress_ratio = ?, graph_json = ?, revision = revision + 1, updated_at = ?
                WHERE user_id = ? AND goal_id = ?
                """,
                (
                    root["title"],
                    root["status"],
                    float(root.get("progress", 0.0)),
                    json.dumps(graph),
                    now,
                    user.user_id,
                    goal_id,
                ),
            )
            self._sync_goal_nodes(user.user_id, str(row["id"]), goal_id, graph, now)
            self._conn.execute(
                "UPDATE user_workspaces SET revision = revision + 1, updated_at = ? WHERE user_id = ?",
                (now, user.user_id),
            )
            self._append_audit(
                user_id=user.user_id,
                actor_user_id=user.user_id,
                goal_id=goal_id,
                node_id=node_id,
                event_type=event_type,
                details=event_details,
                now=now,
            )
            self._conn.commit()
            return self._read_snapshot_locked(user)

    async def delete_goal(
        self,
        user: AuthenticatedUser,
        *,
        goal_id: str,
        expected_revision: int | None,
    ) -> WorkspaceSnapshotRecord:
        with self._lock:
            row = self._conn.execute(
                "SELECT revision FROM goals WHERE user_id = ? AND goal_id = ?",
                (user.user_id, goal_id),
            ).fetchone()
            if not row:
                raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
            current_rev = int(row["revision"])
            if expected_revision is not None and current_rev != expected_revision:
                raise AppError(
                    409,
                    "CONFLICT_STALE_REVISION",
                    f'Goal "{goal_id}" has newer changes on the server (revision {current_rev}). Refresh before deleting.',
                    goal_id=goal_id,
                    server_revision=current_rev,
                )

            now = _utc_now()
            self._conn.execute(
                "DELETE FROM goals WHERE user_id = ? AND goal_id = ?",
                (user.user_id, goal_id),
            )
            ws_row = self._conn.execute(
                "SELECT * FROM user_workspaces WHERE user_id = ?",
                (user.user_id,),
            ).fetchone()
            remaining_rows = self._conn.execute(
                "SELECT goal_id FROM goals WHERE user_id = ?",
                (user.user_id,),
            ).fetchall()
            existing = {str(r["goal_id"]) for r in remaining_rows}
            goal_order = [g for g in json.loads(ws_row["goal_order_json"]) if g != goal_id and g in existing]
            sample_ids = [g for g in json.loads(ws_row["sample_goal_ids_json"]) if g != goal_id and g in existing]
            next_active = _resolve_active_goal(
                None if ws_row["active_goal_id"] == goal_id else ws_row["active_goal_id"],
                goal_order,
                existing,
            )
            self._conn.execute(
                """
                UPDATE user_workspaces
                SET active_goal_id = ?, goal_order_json = ?, sample_goal_ids_json = ?, revision = revision + 1, updated_at = ?
                WHERE user_id = ?
                """,
                (next_active, json.dumps(goal_order), json.dumps(sample_ids), now, user.user_id),
            )
            self._append_audit(
                user_id=user.user_id,
                actor_user_id=user.user_id,
                goal_id=goal_id,
                node_id=None,
                event_type="DELETE_MAIN_GOAL",
                details={"deletedGoalId": goal_id},
                now=now,
            )
            self._conn.commit()
            return self._read_snapshot_locked(user)

    async def set_active_goal(
        self, user: AuthenticatedUser, goal_id: str | None
    ) -> WorkspaceSnapshotRecord:
        with self._lock:
            self._ensure_user_rows(user)
            if goal_id is not None:
                found = self._conn.execute(
                    "SELECT 1 FROM goals WHERE user_id = ? AND goal_id = ?",
                    (user.user_id, goal_id),
                ).fetchone()
                if not found:
                    raise AppError(404, "GOAL_NOT_FOUND", f'Cannot activate missing goal "{goal_id}".', goal_id=goal_id)
            now = _utc_now()
            self._conn.execute(
                "UPDATE user_workspaces SET active_goal_id = ?, revision = revision + 1, updated_at = ? WHERE user_id = ?",
                (goal_id, now, user.user_id),
            )
            self._conn.commit()
            return self._read_snapshot_locked(user)

    async def migrate_goals(
        self,
        user: AuthenticatedUser,
        *,
        goals_by_id: dict[str, dict[str, Any]],
        goal_order: list[str],
        sample_goal_ids: list[str],
        active_goal_id: str | None,
    ) -> MigrationOutcome:
        with self._lock:
            self._ensure_user_rows(user)
            existing_rows = self._conn.execute(
                "SELECT goal_id, graph_json, revision FROM goals WHERE user_id = ?",
                (user.user_id,),
            ).fetchall()
            server_goals = {str(r["goal_id"]): (json.loads(r["graph_json"]), int(r["revision"])) for r in existing_rows}

            imported: list[str] = []
            skipped: list[str] = []
            conflicts: list[dict[str, Any]] = []
            now = _utc_now()

            ws_row = self._conn.execute("SELECT * FROM user_workspaces WHERE user_id = ?", (user.user_id,)).fetchone()
            merged_order: list[str] = json.loads(ws_row["goal_order_json"])
            merged_samples: list[str] = json.loads(ws_row["sample_goal_ids_json"])
            sample_set = set(sample_goal_ids)

            ordered_candidates = [gid for gid in goal_order if gid in goals_by_id]
            for gid in sorted(goals_by_id.keys()):
                if gid not in ordered_candidates:
                    ordered_candidates.append(gid)

            for gid in ordered_candidates:
                graph = goals_by_id[gid]
                if gid in server_goals:
                    srv_graph, srv_rev = server_goals[gid]
                    if srv_graph == graph:
                        skipped.append(gid)
                    else:
                        conflicts.append(
                            {
                                "goalId": gid,
                                "serverRevision": srv_rev,
                                "reason": "CONFLICT_EXISTING_SERVER_GOAL",
                            }
                        )
                    continue

                root_id = graph["mainGoalIds"][0]
                root = graph["nodes"][root_id]
                is_sample = gid in sample_set
                row_id = str(uuid.uuid4())
                self._conn.execute(
                    """
                    INSERT INTO goals (id, user_id, goal_id, title, status, progress_ratio, is_sample, graph_json, revision, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                    """,
                    (
                        row_id,
                        user.user_id,
                        gid,
                        root["title"],
                        root["status"],
                        float(root.get("progress", 0.0)),
                        1 if is_sample else 0,
                        json.dumps(graph),
                        now,
                        now,
                    ),
                )
                self._sync_goal_nodes(user.user_id, row_id, gid, graph, now)
                if gid not in merged_order:
                    merged_order.append(gid)
                if is_sample and gid not in merged_samples:
                    merged_samples.append(gid)
                imported.append(gid)
                self._append_audit(
                    user_id=user.user_id,
                    actor_user_id=user.user_id,
                    goal_id=gid,
                    node_id=root_id,
                    event_type="MIGRATE_LOCAL_GOAL",
                    details={"importedGoalId": gid},
                    now=now,
                )

            next_active = ws_row["active_goal_id"] or active_goal_id
            next_active = _resolve_active_goal(next_active, merged_order, set(merged_order) | set(server_goals.keys()))
            self._conn.execute(
                """
                UPDATE user_workspaces
                SET active_goal_id = ?, goal_order_json = ?, sample_goal_ids_json = ?, revision = revision + 1, updated_at = ?
                WHERE user_id = ?
                """,
                (next_active, json.dumps(merged_order), json.dumps(merged_samples), now, user.user_id),
            )
            self._conn.commit()
            snap = self._read_snapshot_locked(user)
            return MigrationOutcome(
                imported_goal_ids=imported,
                skipped_goal_ids=skipped,
                conflicts=conflicts,
                workspace=snap,
            )

    async def list_audit_events(
        self, user: AuthenticatedUser, *, goal_id: str | None = None, limit: int = 50
    ) -> list[AuditEventRecord]:
        safe_limit = max(1, min(limit, 200))
        with self._lock:
            if goal_id:
                rows = self._conn.execute(
                    """
                    SELECT * FROM goal_audit_events
                    WHERE user_id = ? AND goal_id = ?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (user.user_id, goal_id, safe_limit),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    """
                    SELECT * FROM goal_audit_events
                    WHERE user_id = ?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (user.user_id, safe_limit),
                ).fetchall()

            return [
                AuditEventRecord(
                    id=str(r["id"]),
                    goal_id=str(r["goal_id"]),
                    node_id=r["node_id"],
                    event_type=str(r["event_type"]),
                    actor_user_id=str(r["actor_user_id"]),
                    details=json.loads(r["details_json"]),
                    created_at=str(r["created_at"]),
                )
                for r in rows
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
        with self._lock:
            self._ensure_user_rows(user)
            rec_id = str(uuid.uuid4())
            now = _utc_now()
            self._conn.execute(
                """
                INSERT INTO feedback_reports (id, user_id, category, subject, description, app_version, platform, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (rec_id, user.user_id, category, subject, description, app_version, platform, now),
            )
            self._conn.commit()
            return FeedbackRecord(
                id=rec_id,
                category=category,
                subject=subject,
                description=description,
                app_version=app_version,
                platform=platform,
                created_at=now,
            )

    async def lookup_idempotency(
        self, user: AuthenticatedUser, *, key: str, endpoint: str, request_hash: str
    ) -> tuple[int, dict[str, Any]] | None:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT request_hash, status_code, response_json
                FROM idempotency_keys
                WHERE user_id = ? AND idempotency_key = ? AND endpoint = ?
                """,
                (user.user_id, key, endpoint),
            ).fetchone()
            if not row:
                return None
            if row["request_hash"] != request_hash:
                raise AppError(
                    422,
                    "IDEMPOTENCY_KEY_REUSED",
                    "Idempotency-Key was already used with a different request payload.",
                )
            return (int(row["status_code"]), json.loads(row["response_json"]))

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
        with self._lock:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO idempotency_keys (user_id, idempotency_key, endpoint, request_hash, status_code, response_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user.user_id,
                    key,
                    endpoint,
                    request_hash,
                    status_code,
                    json.dumps(response_body),
                    _utc_now(),
                ),
            )
            self._conn.commit()

    async def delete_user_account_data(self, user: AuthenticatedUser) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM idempotency_keys WHERE user_id = ?", (user.user_id,))
            self._conn.execute("DELETE FROM feedback_reports WHERE user_id = ?", (user.user_id,))
            self._conn.execute("DELETE FROM goal_audit_events WHERE user_id = ?", (user.user_id,))
            self._conn.execute("DELETE FROM goal_nodes WHERE user_id = ?", (user.user_id,))
            self._conn.execute("DELETE FROM goals WHERE user_id = ?", (user.user_id,))
            self._conn.execute("DELETE FROM user_workspaces WHERE user_id = ?", (user.user_id,))
            self._conn.execute("DELETE FROM profiles WHERE user_id = ?", (user.user_id,))
            self._conn.commit()
