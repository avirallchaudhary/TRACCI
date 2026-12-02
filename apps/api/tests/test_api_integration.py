from __future__ import annotations

import datetime
from pathlib import Path

import jwt
from fastapi.testclient import TestClient

from tracci_api.config import Settings
from tracci_api.main import create_app

TEST_JWT_SECRET = "tracci-test-signing-secret-must-be-32-chars!"


def _make_token(
    user_id: str,
    *,
    email: str = "user@example.com",
    role: str = "authenticated",
    expires_delta_seconds: int = 3600,
    secret: str = TEST_JWT_SECRET,
) -> str:
    now = datetime.datetime.now(datetime.timezone.utc)
    payload = {
        "sub": user_id,
        "email": email,
        "role": role,
        "aud": "authenticated",
        "exp": now + datetime.timedelta(seconds=expires_delta_seconds),
        "user_metadata": {"display_name": f"Display {user_id[:6]}"},
    }
    return jwt.encode(payload, secret, algorithm="HS256")


def _auth_headers(token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    headers = {"Authorization": f"Bearer {token}"}
    if extra:
        headers.update(extra)
    return headers


def _create_test_client(tmp_path: Path, *, rate_limit: int = 120) -> TestClient:
    settings = Settings(
        env="test",
        storage_backend="sqlite",
        sqlite_path=str(tmp_path / "tracci_test.db"),
        supabase_jwt_secret=TEST_JWT_SECRET,
        rate_limit_requests=rate_limit,
        rate_limit_window_seconds=60,
    )
    app = create_app(settings)
    return TestClient(app)


def test_authentication_and_token_validation(tmp_path: Path) -> None:
    client = _create_test_client(tmp_path)

    # Health works unauthenticated without leaking secrets
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["ok"] is True

    # Missing token -> 401
    assert client.get("/api/v1/workspace").status_code == 401
    assert client.post("/api/v1/goals", json={}).status_code == 401

    # Expired token -> 401 TOKEN_EXPIRED
    expired = _make_token("user-a", expires_delta_seconds=-60)
    expired_res = client.get("/api/v1/workspace", headers=_auth_headers(expired))
    assert expired_res.status_code == 401
    assert expired_res.json()["error"]["code"] == "TOKEN_EXPIRED"

    # Wrong signature -> 401 INVALID_TOKEN
    forged = _make_token("user-a", secret="wrong-secret-should-never-validate-here!")
    assert client.get("/api/v1/workspace", headers=_auth_headers(forged)).status_code == 401


def test_multi_user_isolation_and_crud_lifecycle(tmp_path: Path) -> None:
    client = _create_test_client(tmp_path)
    tok_a = _make_token("user-alpha", email="alpha@example.com")
    tok_b = _make_token("user-beta", email="beta@example.com")

    # User A creates Main Goal with Starter Milestone + Starter Task (with Idempotency-Key)
    create_payload = {
        "title": "Launch Alpha Product",
        "deadline": "2026-12-31",
        "starterMilestone": {"title": "Architecture"},
        "starterTask": {"title": "Build API", "requiresApproval": True, "deadline": "2026-11-15"},
    }
    res1 = client.post(
        "/api/v1/goals",
        json=create_payload,
        headers=_auth_headers(tok_a, {"Idempotency-Key": "create-goal-1"}),
    )
    assert res1.status_code == 201
    goal_id = res1.json()["goalId"]
    graph = res1.json()["graph"]

    # Repeating identical Idempotency-Key returns same payload without duplicate goal creation
    replay = client.post(
        "/api/v1/goals",
        json=create_payload,
        headers=_auth_headers(tok_a, {"Idempotency-Key": "create-goal-1"}),
    )
    assert replay.status_code == 201
    assert replay.json()["goalId"] == goal_id
    assert len(replay.json()["workspace"]["goalOrder"]) == 1

    # Reusing Idempotency-Key with altered payload fails cleanly
    reused = client.post(
        "/api/v1/goals",
        json={**create_payload, "title": "Different Title"},
        headers=_auth_headers(tok_a, {"Idempotency-Key": "create-goal-1"}),
    )
    assert reused.status_code == 422
    assert reused.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"

    # User B sees empty workspace and cannot mutate/delete/audit User A's goal
    ws_b = client.get("/api/v1/workspace", headers=_auth_headers(tok_b))
    assert ws_b.status_code == 200
    assert ws_b.json()["workspace"]["goalOrder"] == []

    root_id = graph["mainGoalIds"][0]
    task_id = next(nid for nid, n in graph["nodes"].items() if n["kind"] == "task")

    assert client.delete(f"/api/v1/goals/{goal_id}", headers=_auth_headers(tok_b)).status_code == 404
    assert client.get(f"/api/v1/goals/{goal_id}/audit", headers=_auth_headers(tok_b)).status_code == 404
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
            json={"action": "start"},
            headers=_auth_headers(tok_b),
        ).status_code
        == 404
    )

    # User A executes full approval workflow & sees audit + schedule entries
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
            json={"action": "start", "expectedRevision": 1},
            headers=_auth_headers(tok_a),
        ).status_code
        == 200
    )

    # Stale expectedRevision rejected with 409 CONFLICT_STALE_REVISION without overwriting
    stale = client.post(
        f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
        json={"action": "submit", "expectedRevision": 1},
        headers=_auth_headers(tok_a),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "CONFLICT_STALE_REVISION"
    assert stale.json()["serverRevision"] == 2

    # Valid submit -> reject -> reopen -> submit -> approve -> complete
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
            json={"action": "submit", "expectedRevision": 2},
            headers=_auth_headers(tok_a),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
            json={"action": "reject", "rejectionReason": "Need verification", "expectedRevision": 3},
            headers=_auth_headers(tok_a),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
            json={"action": "reopen"},
            headers=_auth_headers(tok_a),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
            json={"action": "submit"},
            headers=_auth_headers(tok_a),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
            json={"action": "approve"},
            headers=_auth_headers(tok_a),
        ).status_code
        == 200
    )
    completed = client.post(
        f"/api/v1/goals/{goal_id}/nodes/{task_id}/actions",
        json={"action": "complete"},
        headers=_auth_headers(tok_a),
    )
    assert completed.status_code == 200
    assert completed.json()["graph"]["nodes"][root_id]["progress"] == 1.0
    assert completed.json()["graph"]["nodes"][task_id]["rejectionHistory"] == ["Need verification"]

    # Schedule endpoint returns dated nodes cleanly
    sched = client.get("/api/v1/schedule?today=2026-12-01", headers=_auth_headers(tok_a))
    assert sched.status_code == 200
    assert len(sched.json()["items"]) == 2

    # Audit log captures User A's actions and stays empty for User B
    audit_a = client.get(f"/api/v1/goals/{goal_id}/audit", headers=_auth_headers(tok_a))
    assert audit_a.status_code == 200
    assert len(audit_a.json()["events"]) >= 6
    audit_b = client.get("/api/v1/audit", headers=_auth_headers(tok_b))
    assert audit_b.status_code == 200
    assert audit_b.json()["events"] == []


def test_local_migration_conflicts_feedback_rate_limit_and_account_delete(tmp_path: Path) -> None:
    client = _create_test_client(tmp_path, rate_limit=40)
    tok_a = _make_token("user-migrate-a", email="ma@example.com")
    tok_b = _make_token("user-keep-b", email="kb@example.com")

    # Seed existing server goal on User A + separate goal on User B
    r_srv = client.post(
        "/api/v1/goals",
        json={"goalId": "goal-shared-id", "title": "Server Newer Goal", "starterTask": {"title": "Srv Task"}},
        headers=_auth_headers(tok_a),
    )
    assert r_srv.status_code == 201
    assert (
        client.post(
            "/api/v1/goals",
            json={"goalId": "goal-user-b", "title": "User B Goal", "starterTask": {"title": "B Task"}},
            headers=_auth_headers(tok_b),
        ).status_code
        == 201
    )

    # Migrate local workspace containing 1 new goal and 1 conflicting goalId -> never silently overwrites server
    mig = client.post(
        "/api/v1/workspace/migrate",
        json={
            "goalsById": {
                "goal-shared-id": {
                    "mainGoalIds": ["mg-local"],
                    "nodes": {
                        "mg-local": {
                            "id": "mg-local",
                            "goalId": "goal-shared-id",
                            "parentId": None,
                            "kind": "main_goal",
                            "title": "Stale Local Copy",
                            "order": 0,
                            "status": "available",
                            "prerequisiteIds": [],
                            "requiresApproval": False,
                            "isRequired": True,
                            "progress": 0,
                        },
                        "t-local": {
                            "id": "t-local",
                            "goalId": "goal-shared-id",
                            "parentId": "mg-local",
                            "kind": "task",
                            "title": "Local Task",
                            "order": 0,
                            "status": "available",
                            "prerequisiteIds": [],
                            "requiresApproval": False,
                            "isRequired": True,
                            "progress": 0,
                        },
                    },
                },
                "goal-local-new": {
                    "mainGoalIds": ["mg-new"],
                    "nodes": {
                        "mg-new": {
                            "id": "mg-new",
                            "goalId": "goal-local-new",
                            "parentId": None,
                            "kind": "main_goal",
                            "title": "Imported Local Goal",
                            "order": 0,
                            "status": "available",
                            "prerequisiteIds": [],
                            "requiresApproval": False,
                            "isRequired": True,
                            "progress": 0,
                        },
                        "t-new": {
                            "id": "t-new",
                            "goalId": "goal-local-new",
                            "parentId": "mg-new",
                            "kind": "task",
                            "title": "Imported Task",
                            "order": 0,
                            "status": "available",
                            "prerequisiteIds": [],
                            "requiresApproval": False,
                            "isRequired": True,
                            "progress": 0,
                        },
                    },
                },
            },
            "goalOrder": ["goal-shared-id", "goal-local-new"],
            "sampleGoalIds": [],
            "activeGoalId": "goal-local-new",
        },
        headers=_auth_headers(tok_a),
    )
    assert mig.status_code == 200
    body = mig.json()
    assert body["importedGoalIds"] == ["goal-local-new"]
    assert len(body["conflicts"]) == 1
    assert body["conflicts"][0]["goalId"] == "goal-shared-id"
    assert body["workspace"]["goalsById"]["goal-shared-id"]["nodes"][
        body["workspace"]["goalsById"]["goal-shared-id"]["mainGoalIds"][0]
    ]["title"] == "Server Newer Goal"

    # Feedback submission works & profile updates persist
    fb = client.post(
        "/api/v1/feedback",
        json={"category": "bug", "subject": "Test Beta Feedback", "description": "Details", "platform": "android"},
        headers=_auth_headers(tok_a),
    )
    assert fb.status_code == 201
    prof = client.patch(
        "/api/v1/me",
        json={"displayName": "Founder", "onboardingCompleted": True, "themePreference": "light"},
        headers=_auth_headers(tok_a),
    )
    assert prof.status_code == 200
    assert prof.json()["onboardingCompleted"] is True
    assert prof.json()["themePreference"] == "light"
    prof_sys = client.patch(
        "/api/v1/me",
        json={"themePreference": "system"},
        headers=_auth_headers(tok_a),
    )
    assert prof_sys.status_code == 200
    assert prof_sys.json()["themePreference"] == "system"

    # Account deletion requires exact confirmation phrase
    bad_del = client.post(
        "/api/v1/account/delete",
        json={"confirmation": "delete"},
        headers=_auth_headers(tok_a),
    )
    assert bad_del.status_code == 422

    # Valid account deletion removes User A data completely without touching User B
    ok_del = client.post(
        "/api/v1/account/delete",
        json={"confirmation": "DELETE MY ACCOUNT"},
        headers=_auth_headers(tok_a),
    )
    assert ok_del.status_code == 200
    ws_a_after = client.get("/api/v1/workspace", headers=_auth_headers(tok_a))
    assert ws_a_after.json()["workspace"]["goalOrder"] == []
    ws_b_after = client.get("/api/v1/workspace", headers=_auth_headers(tok_b))
    assert ws_b_after.json()["workspace"]["goalOrder"] == ["goal-user-b"]

    # Rate limit enforces 429 cleanly once limit is exhausted
    hit_429 = False
    for _ in range(45):
        r = client.get("/api/v1/me", headers=_auth_headers(tok_b))
        if r.status_code == 429:
            hit_429 = True
            break
    assert hit_429 is True


def test_node_crud_prerequisites_restricted_reviewer_and_seed_demo(tmp_path: Path) -> None:
    client = _create_test_client(tmp_path)
    tok_owner = _make_token("user-owner", email="owner@example.com")
    tok_reviewer = _make_token("user-reviewer", email="rev@example.com")

    # 1. Seed demo works cleanly
    demo_res = client.post("/api/v1/goals/seed-demo", headers=_auth_headers(tok_owner))
    assert demo_res.status_code == 201
    assert demo_res.json()["goalId"] == "goal-tracci-core"

    # 2. Create Main Goal and exercise node CRUD + restricted reviewer over HTTP
    g_res = client.post(
        "/api/v1/goals",
        json={"title": "Security & CRUD Goal", "starterTask": {"title": "Base Task"}},
        headers=_auth_headers(tok_owner),
    )
    assert g_res.status_code == 201
    goal_id = g_res.json()["goalId"]
    g = g_res.json()["graph"]
    root_id = g["mainGoalIds"][0]
    base_task_id = next(nid for nid, n in g["nodes"].items() if n["kind"] == "task")

    # Reject adding child to leaf task (422 LEAF_NODE_CANNOT_HAVE_CHILDREN)
    bad_leaf = client.post(
        f"/api/v1/goals/{goal_id}/nodes",
        json={
            "input": {
                "id": "child-under-task",
                "goalId": goal_id,
                "parentId": base_task_id,
                "kind": "task",
                "title": "Invalid Subtask",
                "order": 0,
            }
        },
        headers=_auth_headers(tok_owner),
    )
    assert bad_leaf.status_code == 422
    assert bad_leaf.json()["error"]["code"] == "LEAF_NODE_CANNOT_HAVE_CHILDREN"

    # Add subtree Milestone + required starter task with prototype-safe key "constructor"
    sub_res = client.post(
        f"/api/v1/goals/{goal_id}/subtrees",
        json={
            "parentId": root_id,
            "subtree": {
                "id": "constructor",
                "goalId": goal_id,
                "parentId": root_id,
                "kind": "milestone",
                "title": "Backend Milestone",
                "order": 1,
                "children": [
                    {
                        "id": "toString",
                        "goalId": goal_id,
                        "parentId": "constructor",
                        "kind": "task",
                        "title": "Restricted Review Task",
                        "order": 0,
                        "requiresApproval": True,
                        "restrictedApproval": True,
                    }
                ],
            },
        },
        headers=_auth_headers(tok_owner),
    )
    assert sub_res.status_code == 200
    assert "constructor" in sub_res.json()["graph"]["nodes"]
    assert "toString" in sub_res.json()["graph"]["nodes"]

    # Add prerequisite base_task -> toString (locks base_task)
    prereq_res = client.post(
        f"/api/v1/goals/{goal_id}/nodes/{base_task_id}/prerequisites",
        json={"prerequisiteId": "toString"},
        headers=_auth_headers(tok_owner),
    )
    assert prereq_res.status_code == 200
    assert prereq_res.json()["graph"]["nodes"][base_task_id]["status"] == "locked"

    # Cycle rejected atomically (422 CIRCULAR_DEPENDENCY)
    cycle_res = client.post(
        f"/api/v1/goals/{goal_id}/nodes/toString/prerequisites",
        json={"prerequisiteId": base_task_id},
        headers=_auth_headers(tok_owner),
    )
    assert cycle_res.status_code == 422
    assert cycle_res.json()["error"]["code"] == "CIRCULAR_DEPENDENCY"

    # Update node metadata cleanly
    upd_res = client.patch(
        f"/api/v1/goals/{goal_id}/nodes/toString",
        json={"patch": {"priority": "critical", "deadline": "2026-12-20"}},
        headers=_auth_headers(tok_owner),
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["graph"]["nodes"]["toString"]["priority"] == "critical"

    # Start + submit restricted task, verify owner CANNOT self-approve (403 UNAUTHORIZED_REVIEWER)
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/toString/actions",
            json={"action": "start"},
            headers=_auth_headers(tok_owner),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/goals/{goal_id}/nodes/toString/actions",
            json={"action": "submit"},
            headers=_auth_headers(tok_owner),
        ).status_code
        == 200
    )
    self_approve = client.post(
        f"/api/v1/goals/{goal_id}/nodes/toString/actions",
        json={"action": "approve"},
        headers=_auth_headers(tok_owner),
    )
    assert self_approve.status_code == 403
    assert self_approve.json()["error"]["code"] == "UNAUTHORIZED_REVIEWER"

    # Cross-user token CANNOT approve owner's private goal either (404 isolation)
    other_approve = client.post(
        f"/api/v1/goals/{goal_id}/nodes/toString/actions",
        json={"action": "approve"},
        headers=_auth_headers(tok_reviewer),
    )
    assert other_approve.status_code == 404

    # Safe node deletion refuses without cascade/detach, then succeeds with explicit options
    unsafe_del = client.post(
        f"/api/v1/goals/{goal_id}/nodes/constructor/delete",
        json={"options": {"cascadeDescendants": False, "detachDependents": False}},
        headers=_auth_headers(tok_owner),
    )
    assert unsafe_del.status_code == 422
    assert unsafe_del.json()["error"]["code"] == "NODE_HAS_CHILDREN"

    safe_del = client.post(
        f"/api/v1/goals/{goal_id}/nodes/constructor/delete",
        json={"options": {"cascadeDescendants": True, "detachDependents": True}},
        headers=_auth_headers(tok_owner),
    )
    assert safe_del.status_code == 200
    assert safe_del.json()["graph"]["nodes"][base_task_id]["status"] == "available"
