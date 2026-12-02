from __future__ import annotations

import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from tracci_api.engine.goal_engine import recompute_graph
from tracci_api.engine.validation import validate_goal_graph
from tracci_api.errors import AppError
from tracci_api.security import AuthenticatedUser, get_current_user
from tracci_api.storage.base import WorkspaceSnapshotRecord, WorkspaceStore

router = APIRouter(prefix="/api/v1", tags=["workspace"])


def serialize_workspace(snap: WorkspaceSnapshotRecord) -> dict[str, Any]:
    return {
        "schemaVersion": snap.schema_version,
        "goalsById": snap.goals_by_id,
        "goalOrder": snap.goal_order,
        "sampleGoalIds": snap.sample_goal_ids,
        "activeGoalId": snap.active_goal_id,
        "workspaceRevision": snap.workspace_revision,
        "goalRevisions": snap.goal_revisions,
        "updatedAt": snap.updated_at,
    }


class SetActiveGoalRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    goal_id: str | None = Field(alias="goalId")


class MigrateWorkspaceRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    goals_by_id: dict[str, dict[str, Any]] = Field(alias="goalsById")
    goal_order: list[str] = Field(default_factory=list, alias="goalOrder")
    sample_goal_ids: list[str] = Field(default_factory=list, alias="sampleGoalIds")
    active_goal_id: str | None = Field(default=None, alias="activeGoalId")


class FeedbackRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    category: Literal["bug", "feature", "feedback", "security"] = "feedback"
    subject: str
    description: str
    app_version: str | None = Field(default=None, alias="appVersion")
    platform: str | None = None


def _get_store(request: Request) -> WorkspaceStore:
    return request.app.state.store


@router.get("/workspace")
async def get_workspace(
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    snap = await _get_store(request).load_workspace(user)
    return {"ok": True, "workspace": serialize_workspace(snap)}


@router.put("/workspace/active-goal")
async def set_active_goal(
    body: SetActiveGoalRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    snap = await _get_store(request).set_active_goal(user, body.goal_id)
    return {"ok": True, "workspace": serialize_workspace(snap)}


@router.post("/workspace/migrate")
async def migrate_local_workspace(
    body: MigrateWorkspaceRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    validated_goals: dict[str, dict[str, Any]] = {}
    for gid, raw_graph in body.goals_by_id.items():
        if not isinstance(gid, str) or not gid.strip():
            raise AppError(422, "INVALID_ID", "Every migrated goalId must be a non-empty string.")
        val = validate_goal_graph(raw_graph)
        if not val["valid"]:
            first = val["issues"][0]
            raise AppError(
                422,
                first["code"],
                f'Local goal "{gid}" failed validation: {first["message"]}',
                goal_id=gid,
                issues=val["issues"],
            )
        main_ids = raw_graph.get("mainGoalIds", [])
        if len(main_ids) != 1 or raw_graph["nodes"][main_ids[0]].get("goalId") != gid:
            raise AppError(
                422,
                "INVALID_GOAL_GRAPH",
                f'Migrated goal "{gid}" must contain exactly one isolated Main Goal tree.',
                goal_id=gid,
            )
        validated_goals[gid] = recompute_graph(raw_graph)

    outcome = await _get_store(request).migrate_goals(
        user,
        goals_by_id=validated_goals,
        goal_order=body.goal_order,
        sample_goal_ids=body.sample_goal_ids,
        active_goal_id=body.active_goal_id,
    )
    return {
        "ok": True,
        "importedGoalIds": outcome.imported_goal_ids,
        "skippedGoalIds": outcome.skipped_goal_ids,
        "conflicts": outcome.conflicts,
        "workspace": serialize_workspace(outcome.workspace),
    }


@router.get("/schedule")
async def get_schedule(
    request: Request,
    today: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    snap = await _get_store(request).load_workspace(user)
    ref_date = datetime.date.fromisoformat(today) if today else datetime.date.today()

    items: list[dict[str, Any]] = []
    undated_count = 0

    for gid in snap.goal_order:
        graph = snap.goals_by_id.get(gid)
        if not graph:
            continue
        root_id = graph["mainGoalIds"][0]
        goal_title = graph["nodes"][root_id]["title"]
        for node in graph["nodes"].values():
            deadline = node.get("deadline")
            if not deadline:
                if node.get("status") != "completed":
                    undated_count += 1
                continue
            due = datetime.date.fromisoformat(deadline)
            delta = (due - ref_date).days
            if node.get("status") == "completed":
                bucket = "completed"
            elif delta < 0:
                bucket = "overdue"
            elif delta == 0:
                bucket = "due_today"
            elif delta <= 7:
                bucket = "upcoming"
            else:
                bucket = "later"
            items.append(
                {
                    "goalId": gid,
                    "goalTitle": goal_title,
                    "nodeId": node["id"],
                    "title": node["title"],
                    "kind": node["kind"],
                    "status": node["status"],
                    "priority": node.get("priority"),
                    "deadline": deadline,
                    "isRequired": bool(node.get("isRequired", True)),
                    "bucket": bucket,
                    "daysFromToday": delta,
                }
            )

    items.sort(key=lambda item: (item["deadline"], item["goalTitle"], item["title"]))
    return {
        "ok": True,
        "referenceDate": ref_date.isoformat(),
        "items": items,
        "undatedIncompleteCount": undated_count,
    }


@router.get("/audit")
async def get_workspace_audit(
    request: Request,
    limit: int = Query(default=50, ge=1, le=200),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    events = await _get_store(request).list_audit_events(user, limit=limit)
    return {
        "ok": True,
        "events": [
            {
                "id": e.id,
                "goalId": e.goal_id,
                "nodeId": e.node_id,
                "eventType": e.event_type,
                "actorUserId": e.actor_user_id,
                "details": e.details,
                "createdAt": e.created_at,
            }
            for e in events
        ],
    }


@router.post("/feedback", status_code=201)
async def submit_feedback(
    body: FeedbackRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    subject = body.subject.strip()
    description = body.description.strip()
    if not subject or len(subject) > 120:
        raise AppError(422, "INVALID_FEEDBACK", "Feedback subject must be between 1 and 120 characters.")
    if not description or len(description) > 4000:
        raise AppError(422, "INVALID_FEEDBACK", "Feedback description must be between 1 and 4000 characters.")

    store = _get_store(request)
    if idempotency_key and idempotency_key.strip():
        import hashlib, json

        req_hash = hashlib.sha256(json.dumps(body.model_dump(by_alias=True), sort_keys=True).encode()).hexdigest()
        cached = await store.lookup_idempotency(
            user, key=idempotency_key.strip(), endpoint="POST:/api/v1/feedback", request_hash=req_hash
        )
        if cached:
            return cached[1]

    rec = await store.create_feedback(
        user,
        category=body.category,
        subject=subject,
        description=description,
        app_version=body.app_version.strip()[:32] if body.app_version else None,
        platform=body.platform.strip()[:32] if body.platform else None,
    )
    response_body = {
        "ok": True,
        "feedback": {
            "id": rec.id,
            "category": rec.category,
            "subject": rec.subject,
            "createdAt": rec.created_at,
        },
    }
    if idempotency_key and idempotency_key.strip():
        import hashlib, json

        req_hash = hashlib.sha256(json.dumps(body.model_dump(by_alias=True), sort_keys=True).encode()).hexdigest()
        await store.save_idempotency(
            user,
            key=idempotency_key.strip(),
            endpoint="POST:/api/v1/feedback",
            request_hash=req_hash,
            status_code=201,
            response_body=response_body,
        )
    return response_body
