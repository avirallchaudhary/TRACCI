from __future__ import annotations

import hashlib
import json
from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from tracci_api.engine.goal_engine import (
    add_node,
    add_prerequisite,
    add_subtree,
    build_create_main_goal_trees,
    build_sample_goal_graph,
    create_goal_graph,
    delete_node,
    execute_transition,
    remove_prerequisite,
    update_node,
)
from tracci_api.engine.models import DeleteNodeOptions, EngineAction, EngineResult, GoalPriority
from tracci_api.errors import AppError
from tracci_api.routes.workspace import serialize_workspace
from tracci_api.security import AuthenticatedUser, get_current_user
from tracci_api.storage.base import WorkspaceStore

router = APIRouter(prefix="/api/v1/goals", tags=["goals"])


class StarterMilestonePayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    title: str
    description: str | None = None
    priority: GoalPriority | None = None
    deadline: str | None = None
    requires_approval: bool = Field(default=False, alias="requiresApproval")


class StarterTaskPayload(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    title: str
    description: str | None = None
    priority: GoalPriority | None = None
    deadline: str | None = None
    requires_approval: bool = Field(default=False, alias="requiresApproval")


class CreateMainGoalRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    goal_id: str | None = Field(default=None, alias="goalId")
    title: str
    description: str | None = None
    priority: GoalPriority | None = None
    deadline: str | None = None
    requires_approval: bool = Field(default=False, alias="requiresApproval")
    starter_milestone: StarterMilestonePayload | None = Field(default=None, alias="starterMilestone")
    starter_task: StarterTaskPayload = Field(alias="starterTask")


class AddNodeRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    input: dict[str, Any]
    expected_revision: int | None = Field(default=None, alias="expectedRevision")


class AddSubtreeRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    parent_id: str = Field(alias="parentId")
    subtree: dict[str, Any]
    expected_revision: int | None = Field(default=None, alias="expectedRevision")


class UpdateNodeRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    patch: dict[str, Any]
    expected_revision: int | None = Field(default=None, alias="expectedRevision")


class DeleteNodeRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    options: DeleteNodeOptions = Field(default_factory=DeleteNodeOptions)
    expected_revision: int | None = Field(default=None, alias="expectedRevision")


class AddPrerequisiteRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    prerequisite_id: str = Field(alias="prerequisiteId")
    expected_revision: int | None = Field(default=None, alias="expectedRevision")


class RemovePrerequisiteRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    expected_revision: int | None = Field(default=None, alias="expectedRevision")


class ExecuteNodeActionRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    action: EngineAction
    rejection_reason: str | None = Field(default=None, alias="rejectionReason")
    expected_revision: int | None = Field(default=None, alias="expectedRevision")


def _get_store(request: Request) -> WorkspaceStore:
    return request.app.state.store


def _hash_payload(payload: Any) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()


def _raise_for_engine_failure(res: EngineResult, *, goal_id: str | None = None) -> None:
    err = res.error or {"code": "VALIDATION_FAILED", "message": "Goal mutation rejected."}
    code = str(err.get("code", "VALIDATION_FAILED"))
    status_code = 403 if code == "UNAUTHORIZED_REVIEWER" else 422
    raise AppError(
        status_code,
        code,
        str(err.get("message", "Goal mutation rejected.")),
        node_id=err.get("nodeId"),
        goal_id=goal_id,
        issues=res.issues,
    )


async def _check_idempotency(
    store: WorkspaceStore,
    user: AuthenticatedUser,
    key: str | None,
    endpoint: str,
    payload: Any,
) -> tuple[str | None, str | None, JSONResponse | None]:
    clean_key = key.strip() if isinstance(key, str) and key.strip() else None
    if not clean_key:
        return (None, None, None)
    req_hash = _hash_payload(payload)
    hit = await store.lookup_idempotency(user, key=clean_key, endpoint=endpoint, request_hash=req_hash)
    if hit:
        return (clean_key, req_hash, JSONResponse(status_code=hit[0], content=hit[1]))
    return (clean_key, req_hash, None)


@router.post("", status_code=201)
async def create_main_goal(
    body: CreateMainGoalRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    raw_payload = body.model_dump(by_alias=True, exclude_none=True)
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, "POST:/api/v1/goals", raw_payload
    )
    if cached is not None:
        return cached

    current = await store.load_workspace(user)
    goal_id, trees = build_create_main_goal_trees(raw_payload, set(current.goals_by_id.keys()))
    if goal_id in current.goals_by_id:
        raise AppError(409, "DUPLICATE_GOAL_ID", f'Goal "{goal_id}" already exists in workspace.', goal_id=goal_id)

    engine_res = create_goal_graph(trees)
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.create_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        is_sample=False,
        activate=True,
        event_type="CREATE_MAIN_GOAL",
        event_details={"title": body.title},
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user,
            key=clean_key,
            endpoint="POST:/api/v1/goals",
            request_hash=req_hash,
            status_code=201,
            response_body=response_body,
        )
    return response_body


@router.post("/seed-demo", status_code=201)
async def seed_demo_goal(
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, "POST:/api/v1/goals/seed-demo", {}
    )
    if cached is not None:
        return cached

    current = await store.load_workspace(user)
    goal_id, graph = build_sample_goal_graph(set(current.goals_by_id.keys()), user.user_id)
    snap = await store.create_goal(
        user,
        goal_id=goal_id,
        graph=graph,
        is_sample=True,
        activate=True,
        event_type="SEED_DEMO_GOAL",
        event_details={"goalId": goal_id},
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user,
            key=clean_key,
            endpoint="POST:/api/v1/goals/seed-demo",
            request_hash=req_hash,
            status_code=201,
            response_body=response_body,
        )
    return response_body


@router.delete("/{goal_id}")
async def delete_main_goal(
    goal_id: str,
    request: Request,
    expected_revision: int | None = Query(default=None, alias="expectedRevision"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    snap = await _get_store(request).delete_goal(user, goal_id=goal_id, expected_revision=expected_revision)
    return {
        "ok": True,
        "deletedGoalId": goal_id,
        "activeGoalId": snap.active_goal_id,
        "workspace": serialize_workspace(snap),
    }


@router.get("/{goal_id}/audit")
async def get_goal_audit(
    goal_id: str,
    request: Request,
    limit: int = Query(default=50, ge=1, le=200),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    store = _get_store(request)
    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    events = await store.list_audit_events(user, goal_id=goal_id, limit=limit)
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


@router.post("/{goal_id}/nodes")
async def add_goal_node_route(
    goal_id: str,
    body: AddNodeRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    endpoint = f"POST:/api/v1/goals/{goal_id}/nodes"
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, endpoint, body.model_dump(by_alias=True)
    )
    if cached is not None:
        return cached

    if body.input.get("goalId") != goal_id:
        raise AppError(
            422,
            "CROSS_GOAL_DEPENDENCY",
            f'Cannot add node for goal "{body.input.get("goalId")}" into goal "{goal_id}".',
            goal_id=goal_id,
        )

    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    graph, _, _ = goal_entry

    engine_res = add_node(graph, body.input)
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.update_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        expected_revision=body.expected_revision,
        event_type="ADD_NODE",
        node_id=str(body.input.get("id", "")),
        event_details={"kind": body.input.get("kind"), "title": body.input.get("title")},
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user, key=clean_key, endpoint=endpoint, request_hash=req_hash, status_code=200, response_body=response_body
        )
    return response_body


@router.post("/{goal_id}/subtrees")
async def add_goal_subtree_route(
    goal_id: str,
    body: AddSubtreeRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    endpoint = f"POST:/api/v1/goals/{goal_id}/subtrees"
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, endpoint, body.model_dump(by_alias=True)
    )
    if cached is not None:
        return cached

    if body.subtree.get("goalId") != goal_id:
        raise AppError(
            422,
            "CROSS_GOAL_DEPENDENCY",
            f'Cannot add subtree for goal "{body.subtree.get("goalId")}" into goal "{goal_id}".',
            goal_id=goal_id,
        )

    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    graph, _, _ = goal_entry

    engine_res = add_subtree(graph, body.parent_id, body.subtree)
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.update_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        expected_revision=body.expected_revision,
        event_type="ADD_SUBTREE",
        node_id=str(body.subtree.get("id", "")),
        event_details={"parentId": body.parent_id, "title": body.subtree.get("title")},
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user, key=clean_key, endpoint=endpoint, request_hash=req_hash, status_code=200, response_body=response_body
        )
    return response_body


@router.patch("/{goal_id}/nodes/{node_id}")
async def update_goal_node_route(
    goal_id: str,
    node_id: str,
    body: UpdateNodeRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    endpoint = f"PATCH:/api/v1/goals/{goal_id}/nodes/{node_id}"
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, endpoint, body.model_dump(by_alias=True)
    )
    if cached is not None:
        return cached

    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    graph, _, _ = goal_entry

    engine_res = update_node(graph, node_id, body.patch)
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.update_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        expected_revision=body.expected_revision,
        event_type="UPDATE_NODE",
        node_id=node_id,
        event_details={"fields": sorted(body.patch.keys())},
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user, key=clean_key, endpoint=endpoint, request_hash=req_hash, status_code=200, response_body=response_body
        )
    return response_body


@router.post("/{goal_id}/nodes/{node_id}/delete")
async def delete_goal_node_route(
    goal_id: str,
    node_id: str,
    body: DeleteNodeRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    endpoint = f"POST:/api/v1/goals/{goal_id}/nodes/{node_id}/delete"
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, endpoint, body.model_dump(by_alias=True)
    )
    if cached is not None:
        return cached

    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    graph, _, _ = goal_entry

    engine_res = delete_node(graph, node_id, body.options.model_dump(by_alias=True))
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.update_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        expected_revision=body.expected_revision,
        event_type="DELETE_NODE",
        node_id=node_id,
        event_details=body.options.model_dump(by_alias=True),
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user, key=clean_key, endpoint=endpoint, request_hash=req_hash, status_code=200, response_body=response_body
        )
    return response_body


@router.post("/{goal_id}/nodes/{node_id}/prerequisites")
async def add_prerequisite_route(
    goal_id: str,
    node_id: str,
    body: AddPrerequisiteRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    endpoint = f"POST:/api/v1/goals/{goal_id}/nodes/{node_id}/prerequisites"
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, endpoint, body.model_dump(by_alias=True)
    )
    if cached is not None:
        return cached

    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    graph, _, _ = goal_entry

    engine_res = add_prerequisite(graph, node_id, body.prerequisite_id)
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.update_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        expected_revision=body.expected_revision,
        event_type="ADD_PREREQUISITE",
        node_id=node_id,
        event_details={"prerequisiteId": body.prerequisite_id},
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user, key=clean_key, endpoint=endpoint, request_hash=req_hash, status_code=200, response_body=response_body
        )
    return response_body


@router.delete("/{goal_id}/nodes/{node_id}/prerequisites/{prerequisite_id}")
async def remove_prerequisite_route(
    goal_id: str,
    node_id: str,
    prerequisite_id: str,
    request: Request,
    expected_revision: int | None = Query(default=None, alias="expectedRevision"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    store = _get_store(request)
    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    graph, _, _ = goal_entry

    engine_res = remove_prerequisite(graph, node_id, prerequisite_id)
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.update_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        expected_revision=expected_revision,
        event_type="REMOVE_PREREQUISITE",
        node_id=node_id,
        event_details={"prerequisiteId": prerequisite_id},
    )
    return {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }


@router.post("/{goal_id}/nodes/{node_id}/actions")
async def execute_node_action_route(
    goal_id: str,
    node_id: str,
    body: ExecuteNodeActionRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Any:
    store = _get_store(request)
    endpoint = f"POST:/api/v1/goals/{goal_id}/nodes/{node_id}/actions"
    clean_key, req_hash, cached = await _check_idempotency(
        store, user, idempotency_key, endpoint, body.model_dump(by_alias=True)
    )
    if cached is not None:
        return cached

    goal_entry = await store.get_goal(user, goal_id)
    if goal_entry is None:
        raise AppError(404, "GOAL_NOT_FOUND", f'Goal "{goal_id}" was not found.', goal_id=goal_id)
    graph, _, _ = goal_entry

    engine_res = execute_transition(
        graph,
        node_id,
        body.action,
        actor_user_id=user.user_id,
        rejection_reason=body.rejection_reason,
    )
    if not engine_res.ok or engine_res.graph is None:
        _raise_for_engine_failure(engine_res, goal_id=goal_id)

    snap = await store.update_goal(
        user,
        goal_id=goal_id,
        graph=engine_res.graph,
        expected_revision=body.expected_revision,
        event_type=f"ACTION_{body.action.upper()}",
        node_id=node_id,
        event_details={
            "action": body.action,
            **({"rejectionReason": body.rejection_reason.strip()} if body.rejection_reason else {}),
        },
    )
    response_body = {
        "ok": True,
        "goalId": goal_id,
        "graph": engine_res.graph,
        "workspace": serialize_workspace(snap),
    }
    if clean_key and req_hash:
        await store.save_idempotency(
            user, key=clean_key, endpoint=endpoint, request_hash=req_hash, status_code=200, response_body=response_body
        )
    return response_body
