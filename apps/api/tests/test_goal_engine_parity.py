from __future__ import annotations

import copy

from tracci_api.engine.goal_engine import (
    add_node,
    add_prerequisite,
    add_subtree,
    analyze_node_deletion,
    create_goal_graph,
    delete_node,
    execute_transition,
    remove_prerequisite,
    update_node,
)
from tracci_api.engine.validation import validate_goal_graph


def _starter_tree(goal_id: str = "goal-alpha") -> list[dict]:
    return [
        {
            "id": "mg-alpha",
            "goalId": goal_id,
            "parentId": None,
            "kind": "main_goal",
            "title": "Launch Alpha",
            "order": 0,
            "children": [
                {
                    "id": "ms-core",
                    "goalId": goal_id,
                    "parentId": "mg-alpha",
                    "kind": "milestone",
                    "title": "Core Architecture",
                    "order": 0,
                    "children": [
                        {
                            "id": "t-spec",
                            "goalId": goal_id,
                            "parentId": "ms-core",
                            "kind": "task",
                            "title": "Write Spec",
                            "order": 0,
                            "requiresApproval": True,
                        },
                        {
                            "id": "t-opt",
                            "goalId": goal_id,
                            "parentId": "ms-core",
                            "kind": "task",
                            "title": "Optional Benchmarks",
                            "order": 1,
                            "isRequired": False,
                        },
                    ],
                },
                {
                    "id": "t-deploy",
                    "goalId": goal_id,
                    "parentId": "mg-alpha",
                    "kind": "task",
                    "title": "Deploy Release",
                    "order": 1,
                },
            ],
        }
    ]


def test_task_leaf_and_required_children_invariants() -> None:
    res = create_goal_graph(_starter_tree())
    assert res.ok and res.graph is not None
    graph = res.graph

    # Leaf task cannot own children
    bad_leaf = add_node(
        graph,
        {
            "id": "t-sub",
            "goalId": "goal-alpha",
            "parentId": "t-spec",
            "kind": "task",
            "title": "Invalid Subtask",
            "order": 0,
        },
    )
    assert not bad_leaf.ok
    assert bad_leaf.error["code"] == "LEAF_NODE_CANNOT_HAVE_CHILDREN"

    # Optional-only parent violates NO_REQUIRED_CHILDREN
    bad_update = update_node(graph, "t-spec", {"isRequired": False})
    assert not bad_update.ok
    assert bad_update.error["code"] == "NO_REQUIRED_CHILDREN"


def test_cycle_vs_hierarchy_deadlock_and_immutability() -> None:
    res = create_goal_graph(_starter_tree())
    assert res.ok and res.graph is not None
    graph = res.graph
    snapshot = copy.deepcopy(graph)

    # Self dependency rejected cleanly without mutating graph
    self_dep = add_prerequisite(graph, "t-deploy", "t-deploy")
    assert not self_dep.ok
    assert self_dep.error["code"] == "SELF_PREREQUISITE"
    assert graph == snapshot

    # t-deploy depends on t-opt -> adding t-deploy as prereq of ms-core triggers hierarchy deadlock
    step1 = add_prerequisite(graph, "t-deploy", "t-opt")
    assert step1.ok and step1.graph is not None
    deadlock = add_prerequisite(step1.graph, "ms-core", "t-deploy")
    assert not deadlock.ok
    assert deadlock.error["code"] == "HIERARCHY_DEPENDENCY_DEADLOCK"

    # Direct cycle between sibling tasks triggers CIRCULAR_DEPENDENCY
    cycle_step = add_prerequisite(step1.graph, "t-opt", "t-deploy")
    assert not cycle_step.ok
    assert cycle_step.error["code"] == "CIRCULAR_DEPENDENCY"


def test_approval_workflow_restricted_reviewer_and_rejection_history() -> None:
    trees = _starter_tree()
    trees[0]["children"][0]["children"][0]["restrictedApproval"] = True
    trees[0]["children"][0]["children"][0]["reviewerUserId"] = "reviewer-2"
    res = create_goal_graph(trees)
    assert res.ok and res.graph is not None
    g = res.graph

    g = execute_transition(g, "t-spec", "start", actor_user_id="user-1").graph
    assert g is not None
    g = execute_transition(g, "t-spec", "submit", actor_user_id="user-1").graph
    assert g is not None
    assert g["nodes"]["t-spec"]["submittedByUserId"] == "user-1"

    # Submitter cannot self-approve restricted node
    self_approve = execute_transition(g, "t-spec", "approve", actor_user_id="user-1")
    assert not self_approve.ok
    assert self_approve.error["code"] == "UNAUTHORIZED_REVIEWER"

    # Designated reviewer rejects with empty reason -> REJECTION_REASON_REQUIRED
    empty_reject = execute_transition(g, "t-spec", "reject", actor_user_id="reviewer-2", rejection_reason="   ")
    assert not empty_reject.ok
    assert empty_reject.error["code"] == "REJECTION_REASON_REQUIRED"

    # Valid rejection preserves reason & history
    g = execute_transition(g, "t-spec", "reject", actor_user_id="reviewer-2", rejection_reason="Add tests").graph
    assert g is not None
    assert g["nodes"]["t-spec"]["status"] == "rejected"
    assert g["nodes"]["t-spec"]["rejectionReason"] == "Add tests"
    assert g["nodes"]["t-spec"]["rejectionHistory"] == ["Add tests"]

    # Reopen -> resubmit -> designated reviewer approves -> user completes -> parent ms-core completes
    g = execute_transition(g, "t-spec", "reopen", actor_user_id="user-1").graph
    assert g["nodes"]["t-spec"]["rejectionHistory"] == ["Add tests"]
    g = execute_transition(g, "t-spec", "submit", actor_user_id="user-1").graph
    g = execute_transition(g, "t-spec", "approve", actor_user_id="reviewer-2").graph
    g = execute_transition(g, "t-spec", "complete", actor_user_id="user-1").graph
    assert g["nodes"]["ms-core"]["status"] == "completed"
    assert g["nodes"]["ms-core"]["progress"] == 1.0


def test_strict_dates_deletion_impact_and_special_keys() -> None:
    res = create_goal_graph(
        [
            {
                "id": "__proto__",
                "goalId": "goal-proto",
                "parentId": None,
                "kind": "main_goal",
                "title": "Proto Root",
                "order": 0,
                "children": [
                    {
                        "id": "constructor",
                        "goalId": "goal-proto",
                        "parentId": "__proto__",
                        "kind": "milestone",
                        "title": "Ctor Milestone",
                        "order": 0,
                        "children": [
                            {
                                "id": "toString",
                                "goalId": "goal-proto",
                                "parentId": "constructor",
                                "kind": "task",
                                "title": "Leaf Task",
                                "order": 0,
                                "deadline": "2024-02-29",
                            }
                        ],
                    },
                    {
                        "id": "dependent-task",
                        "goalId": "goal-proto",
                        "parentId": "__proto__",
                        "kind": "task",
                        "title": "Dependent",
                        "order": 1,
                        "prerequisiteIds": ["toString"],
                    },
                ],
            }
        ]
    )
    assert res.ok and res.graph is not None
    g = res.graph
    assert validate_goal_graph(g)["valid"] is True

    # Invalid leap day rejected
    bad_date = update_node(g, "toString", {"deadline": "2026-02-29"})
    assert not bad_date.ok
    assert bad_date.error["code"] == "INVALID_DEADLINE"

    # Sole required child blocked from deletion
    impact = analyze_node_deletion(g, "toString")
    assert impact["canDeleteWithCascade"] is False
    assert impact["blockedReasonCode"] == "EMPTY_PARENT_GOAL"

    # Branch with dependent requires explicit cascade + detach
    refused = delete_node(g, "constructor")
    assert not refused.ok
    assert refused.error["code"] == "NODE_HAS_CHILDREN"

    confirmed = delete_node(g, "constructor", {"cascadeDescendants": True, "detachDependents": True})
    assert confirmed.ok and confirmed.graph is not None
    assert "constructor" not in confirmed.graph["nodes"]
    assert "toString" not in confirmed.graph["nodes"]
    assert confirmed.graph["nodes"]["dependent-task"]["status"] == "available"
