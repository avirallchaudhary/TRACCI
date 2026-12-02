from __future__ import annotations

import copy
import re
from typing import Any

from tracci_api.engine.models import EngineResult
from tracci_api.engine.validation import (
    APPROVAL_ONLY_STATUSES,
    find_dependency_cycle_issue,
    is_non_empty_string,
    is_number,
    make_issue,
    validate_goal_graph,
    validate_goal_graph_structure,
    validate_node_transition,
)


def _validation_failure(validation: dict[str, Any]) -> EngineResult:
    issues = validation.get("issues", [])
    first = issues[0] if issues else {}
    return EngineResult(
        ok=False,
        error={
            "code": first.get("code", "VALIDATION_FAILED"),
            "message": first.get("message", "Resulting goal graph is invalid."),
            **({"nodeId": first["nodeId"]} if first.get("nodeId") else {}),
        },
        issues=issues,
    )


def _get_child_nodes(nodes: dict[str, dict[str, Any]], parent_id: str) -> list[dict[str, Any]]:
    children = [n for n in nodes.values() if n.get("parentId") == parent_id]
    children.sort(key=lambda n: (float(n.get("order", 0)), str(n.get("id", ""))))
    return children


def _derive_parent_status(
    parent: dict[str, Any],
    children: list[dict[str, Any]],
    is_unlocked: bool,
) -> str:
    if not is_unlocked:
        return "locked"

    req_children = [c for c in children if c.get("isRequired") is True]
    if not children or not req_children:
        return "available"

    all_required_completed = all(c.get("status") == "completed" for c in req_children)
    if all_required_completed:
        if not parent.get("requiresApproval"):
            return "completed"
        if parent.get("status") in {"completed", "approved", "submitted", "rejected"}:
            return str(parent["status"])
        return "submitted"

    any_progressed = any(c.get("status") not in {"locked", "available"} for c in children)
    return "in_progress" if any_progressed else "available"


def recompute_graph(graph: dict[str, Any]) -> dict[str, Any]:
    next_nodes: dict[str, dict[str, Any]] = copy.deepcopy(graph["nodes"])

    def main_sort_key(nid: str) -> tuple[float, str]:
        node = next_nodes.get(nid)
        if not node:
            return (0.0, nid)
        return (float(node.get("order", 0)), nid)

    ordered_main_ids = sorted(list(graph["mainGoalIds"]), key=main_sort_key)

    # Compute BFS depths per independent Main Goal tree
    depth_map: dict[str, int] = {}
    queue: list[str] = []
    for root_id in ordered_main_ids:
        if root_id in next_nodes:
            depth_map[root_id] = 0
            queue.append(root_id)

    head = 0
    while head < len(queue):
        cur_id = queue[head]
        head += 1
        cur_depth = depth_map.get(cur_id, 0)
        for child in _get_child_nodes(next_nodes, cur_id):
            cid = child["id"]
            if cid not in depth_map:
                depth_map[cid] = cur_depth + 1
                queue.append(cid)

    nodes_by_depth_desc = sorted(
        next_nodes.keys(),
        key=lambda nid: (depth_map.get(nid, 0), nid),
        reverse=True,
    )

    max_iterations = max(len(next_nodes) + 5, 10)
    iteration = 0

    while True:
        if iteration >= max_iterations:
            raise RuntimeError(f"recomputeGraph exceeded maximum iteration bound ({max_iterations}).")
        iteration += 1
        changed = False

        # 1. Top-down lock propagation per independent tree
        for main_id in ordered_main_ids:
            if main_id not in next_nodes:
                continue
            q = [main_id]
            visited: set[str] = set()
            q_head = 0
            while q_head < len(q):
                cid = q[q_head]
                q_head += 1
                if cid in visited or cid not in next_nodes:
                    continue
                visited.add(cid)
                node = next_nodes[cid]
                parent_id = node.get("parentId")
                parent_unlocked = (
                    True
                    if parent_id is None
                    else next_nodes.get(parent_id, {}).get("status", "locked") != "locked"
                )
                prereqs_met = all(
                    next_nodes.get(pid, {}).get("status") == "completed"
                    for pid in node.get("prerequisiteIds", [])
                )
                unlocked = parent_unlocked and prereqs_met
                if not unlocked:
                    if node.get("status") == "available":
                        node["status"] = "locked"
                        node["progress"] = 0
                        changed = True
                    elif node.get("status") == "locked" and node.get("progress", 0) != 0:
                        node["progress"] = 0
                        changed = True
                elif node.get("status") == "locked":
                    node["status"] = "available"
                    changed = True

                for child in _get_child_nodes(next_nodes, cid):
                    q.append(child["id"])

        # 2. Bottom-up progress and parent status calculation
        for nid in nodes_by_depth_desc:
            node = next_nodes[nid]
            if node.get("kind") == "task":
                next_progress = 1.0 if node.get("status") == "completed" else 0.0
                if node.get("progress") != next_progress:
                    node["progress"] = next_progress
                    changed = True
                continue

            children = _get_child_nodes(next_nodes, nid)
            req_children = [c for c in children if c.get("isRequired") is True]
            next_progress = 0.0
            if children and req_children:
                total = sum(float(next_nodes[c["id"]].get("progress", 0.0)) for c in req_children)
                next_progress = total / len(req_children)

            is_unlocked = node.get("status") != "locked"
            next_status = _derive_parent_status(node, children, is_unlocked)
            if node.get("status") != next_status or node.get("progress") != next_progress:
                node["status"] = next_status
                node["progress"] = next_progress
                changed = True

        if not changed:
            break

    return {"mainGoalIds": ordered_main_ids, "nodes": next_nodes}


def _finalize_mutation(candidate: dict[str, Any]) -> EngineResult:
    struct = validate_goal_graph_structure(candidate)
    if not struct["valid"]:
        return _validation_failure(struct)

    from tracci_api.engine.validation import detect_dependency_cycles, detect_parent_cycles

    cycle_issues = [
        *detect_parent_cycles(candidate["nodes"]),
        *detect_dependency_cycles(candidate["nodes"]),
    ]
    if cycle_issues:
        first = cycle_issues[0]
        return EngineResult(
            ok=False,
            error={
                "code": first["code"],
                "message": first["message"],
                **({"nodeId": first["nodeId"]} if first.get("nodeId") else {}),
            },
            issues=cycle_issues,
        )

    try:
        recomputed = recompute_graph(candidate)
    except Exception as exc:  # pragma: no cover
        return EngineResult(
            ok=False,
            error={"code": "RECOMPUTE_FAILED", "message": str(exc)},
        )

    final_val = validate_goal_graph(recomputed)
    if not final_val["valid"]:
        return _validation_failure(final_val)

    return EngineResult(ok=True, graph=recomputed)


def normalize_node_input(raw: dict[str, Any]) -> dict[str, Any]:
    node: dict[str, Any] = {
        "id": raw.get("id"),
        "goalId": raw.get("goalId"),
        "parentId": raw.get("parentId"),
        "kind": raw.get("kind"),
        "title": raw.get("title"),
        "order": raw.get("order", 0),
        "status": raw.get("status") or "available",
        "prerequisiteIds": list(raw["prerequisiteIds"])
        if isinstance(raw.get("prerequisiteIds"), list)
        else [],
        "requiresApproval": raw.get("requiresApproval") if "requiresApproval" in raw else False,
        "isRequired": raw.get("isRequired") if "isRequired" in raw else True,
        "progress": 0,
    }
    if raw.get("description") is not None:
        node["description"] = raw["description"]
    if raw.get("priority") is not None:
        node["priority"] = raw["priority"]
    if raw.get("deadline") is not None:
        node["deadline"] = raw["deadline"]
    if raw.get("restrictedApproval") is True:
        node["restrictedApproval"] = True
    if is_non_empty_string(raw.get("reviewerUserId")):
        node["reviewerUserId"] = str(raw["reviewerUserId"]).strip()
    return node


def flatten_goal_trees(trees: Any) -> tuple[dict[str, Any], list[str], str | None]:
    if not isinstance(trees, list):
        return ({"mainGoalIds": [], "nodes": {}}, [], "Goal trees input must be an array.")

    nodes: dict[str, dict[str, Any]] = {}
    main_goal_ids: list[str] = []
    duplicate_ids: list[str] = []
    seen_ids: set[str] = set()
    active_refs: set[int] = set()

    def visit(item: Any, is_root: bool) -> str | None:
        if not isinstance(item, dict):
            return "Every tree entry must be a non-null object."
        obj_id = id(item)
        if obj_id in active_refs:
            return "Circular JavaScript/Python object reference detected in input trees."
        active_refs.add(obj_id)
        try:
            nid = item.get("id")
            if isinstance(nid, str):
                if nid in seen_ids:
                    duplicate_ids.append(nid)
                else:
                    seen_ids.add(nid)
                    nodes[nid] = normalize_node_input(item)
                    if is_root:
                        main_goal_ids.append(nid)
            else:
                synthetic = f"__invalid_{len(nodes)}"
                nodes[synthetic] = normalize_node_input(item)
                if is_root:
                    main_goal_ids.append(synthetic)

            children = item.get("children")
            if children is not None:
                if not isinstance(children, list):
                    return f'Children for node "{nid}" must be an array.'
                for child in children:
                    err = visit(child, False)
                    if err:
                        return err
            return None
        finally:
            active_refs.discard(obj_id)

    for root in trees:
        err = visit(root, True)
        if err:
            return ({"mainGoalIds": [], "nodes": {}}, [], err)

    return ({"mainGoalIds": main_goal_ids, "nodes": nodes}, duplicate_ids, None)


def create_goal_graph(trees: Any) -> EngineResult:
    graph, duplicate_ids, malformed_error = flatten_goal_trees(trees)
    if malformed_error:
        return EngineResult(ok=False, error={"code": "INVALID_GRAPH", "message": malformed_error})
    if duplicate_ids:
        return EngineResult(
            ok=False,
            error={
                "code": "DUPLICATE_NODE_ID",
                "message": f'Duplicate node id "{duplicate_ids[0]}" in input trees.',
                "nodeId": duplicate_ids[0],
            },
        )
    return _finalize_mutation(graph)


def add_node(graph: dict[str, Any], raw_input: Any) -> EngineResult:
    val = validate_goal_graph(graph)
    if not val["valid"]:
        return _validation_failure(val)

    if not isinstance(raw_input, dict):
        return EngineResult(
            ok=False,
            error={"code": "INVALID_NODE", "message": "Node input must be a non-null object."},
        )

    node_id = raw_input.get("id")
    if isinstance(node_id, str) and node_id in graph["nodes"]:
        return EngineResult(
            ok=False,
            error={"code": "DUPLICATE_NODE_ID", "message": f'Node "{node_id}" already exists.', "nodeId": node_id},
        )

    next_nodes = copy.deepcopy(graph["nodes"])
    key = node_id if isinstance(node_id, str) else str(node_id)
    next_nodes[key] = normalize_node_input(raw_input)
    next_main = list(graph["mainGoalIds"])
    if raw_input.get("kind") == "main_goal" and raw_input.get("parentId") is None:
        next_main.append(key)

    return _finalize_mutation({"mainGoalIds": next_main, "nodes": next_nodes})


def add_subtree(graph: dict[str, Any], parent_id: str, subtree: Any) -> EngineResult:
    val = validate_goal_graph(graph)
    if not val["valid"]:
        return _validation_failure(val)

    if not isinstance(parent_id, str) or parent_id not in graph["nodes"]:
        return EngineResult(
            ok=False,
            error={
                "code": "MISSING_PARENT",
                "message": f'Parent node "{parent_id}" does not exist.',
                **({"nodeId": parent_id} if isinstance(parent_id, str) else {}),
            },
        )
    if not isinstance(subtree, dict):
        return EngineResult(
            ok=False,
            error={"code": "INVALID_NODE", "message": "Subtree root input must be a non-null object."},
        )

    attached = {**subtree, "parentId": parent_id}
    sub_graph, dup_ids, malformed = flatten_goal_trees([attached])
    if malformed:
        return EngineResult(ok=False, error={"code": "INVALID_NODE", "message": malformed})
    if dup_ids:
        return EngineResult(
            ok=False,
            error={"code": "DUPLICATE_NODE_ID", "message": f'Duplicate node id "{dup_ids[0]}" in subtree.', "nodeId": dup_ids[0]},
        )
    for nid in sub_graph["nodes"]:
        if nid in graph["nodes"]:
            return EngineResult(
                ok=False,
                error={"code": "DUPLICATE_NODE_ID", "message": f'Node "{nid}" already exists in graph.', "nodeId": nid},
            )

    merged_nodes = {**copy.deepcopy(graph["nodes"]), **sub_graph["nodes"]}
    return _finalize_mutation({"mainGoalIds": list(graph["mainGoalIds"]), "nodes": merged_nodes})


def update_node(graph: dict[str, Any], node_id: str, patch: dict[str, Any]) -> EngineResult:
    val = validate_goal_graph(graph)
    if not val["valid"]:
        return _validation_failure(val)

    existing = graph["nodes"].get(node_id) if isinstance(node_id, str) else None
    if existing is None:
        return EngineResult(
            ok=False,
            error={"code": "INVALID_ID", "message": f'Node "{node_id}" does not exist.', "nodeId": str(node_id)},
        )
    if not isinstance(patch, dict):
        return EngineResult(
            ok=False,
            error={"code": "INVALID_NODE", "message": "Node update patch must be a non-null object.", "nodeId": node_id},
        )

    if "description" in patch and patch["description"] is not None and not isinstance(patch["description"], str):
        return EngineResult(
            ok=False,
            error={"code": "INVALID_NODE", "message": f'Node "{node_id}" description must be a string or null.', "nodeId": node_id},
        )
    if "order" in patch:
        order_val = patch["order"]
        if (
            not is_number(order_val)
            or isinstance(order_val, bool)
            or float(order_val) < 0
            or int(order_val) != float(order_val)
        ):
            return EngineResult(
                ok=False,
                error={"code": "INVALID_ORDER", "message": f'Node "{node_id}" order must be a non-negative integer.', "nodeId": node_id},
            )

    next_node = copy.deepcopy(existing)
    if "title" in patch:
        next_node["title"] = patch["title"]
    if "description" in patch:
        if patch["description"] is None:
            next_node.pop("description", None)
        else:
            next_node["description"] = patch["description"]
    if "priority" in patch:
        if patch["priority"] is None:
            next_node.pop("priority", None)
        else:
            next_node["priority"] = patch["priority"]
    if "deadline" in patch:
        if patch["deadline"] is None:
            next_node.pop("deadline", None)
        else:
            next_node["deadline"] = patch["deadline"]
    if "order" in patch:
        next_node["order"] = int(patch["order"])
    if "isRequired" in patch:
        next_node["isRequired"] = patch["isRequired"]
    if "requiresApproval" in patch:
        next_node["requiresApproval"] = patch["requiresApproval"]
    if "restrictedApproval" in patch:
        if isinstance(patch["restrictedApproval"], bool):
            if patch["restrictedApproval"]:
                next_node["restrictedApproval"] = True
            else:
                next_node.pop("restrictedApproval", None)
        else:
            return EngineResult(
                ok=False,
                error={"code": "INVALID_NODE_FLAG", "message": f'Node "{node_id}" restrictedApproval must be a boolean.', "nodeId": node_id},
            )
    if "reviewerUserId" in patch:
        if patch["reviewerUserId"] is None:
            next_node.pop("reviewerUserId", None)
        elif is_non_empty_string(patch["reviewerUserId"]):
            next_node["reviewerUserId"] = str(patch["reviewerUserId"]).strip()
        else:
            return EngineResult(
                ok=False,
                error={"code": "INVALID_ID", "message": f'Node "{node_id}" reviewerUserId must be a non-empty string or null.', "nodeId": node_id},
            )

    next_nodes = copy.deepcopy(graph["nodes"])
    next_nodes[node_id] = next_node
    return _finalize_mutation({"mainGoalIds": list(graph["mainGoalIds"]), "nodes": next_nodes})


def add_prerequisite(graph: dict[str, Any], node_id: str, prerequisite_id: str) -> EngineResult:
    val = validate_goal_graph(graph)
    if not val["valid"]:
        return _validation_failure(val)

    node = graph["nodes"].get(node_id)
    if not node:
        return EngineResult(ok=False, error={"code": "INVALID_ID", "message": f'Node "{node_id}" does not exist.', "nodeId": node_id})
    prereq = graph["nodes"].get(prerequisite_id)
    if not prereq:
        return EngineResult(ok=False, error={"code": "MISSING_PREREQUISITE", "message": f'Prerequisite node "{prerequisite_id}" does not exist.', "nodeId": node_id})
    if node_id == prerequisite_id:
        return EngineResult(ok=False, error={"code": "SELF_PREREQUISITE", "message": f'Node "{node_id}" cannot depend on itself.', "nodeId": node_id})
    if prereq["goalId"] != node["goalId"]:
        return EngineResult(
            ok=False,
            error={
                "code": "CROSS_GOAL_DEPENDENCY",
                "message": f'Node "{node_id}" in goal "{node["goalId"]}" cannot depend on "{prerequisite_id}" in goal "{prereq["goalId"]}".',
                "nodeId": node_id,
            },
        )
    if prerequisite_id in node.get("prerequisiteIds", []):
        return EngineResult(
            ok=False,
            error={"code": "DUPLICATE_PREREQUISITE", "message": f'Node "{node_id}" already depends on "{prerequisite_id}".', "nodeId": node_id},
        )
    if prereq.get("status") != "completed" and node.get("status") not in {"locked", "available"}:
        return EngineResult(
            ok=False,
            error={
                "code": "INVALID_PREREQUISITE_STATE",
                "message": f'Cannot add incomplete prerequisite "{prerequisite_id}" to node "{node_id}" in status "{node.get("status")}".',
                "nodeId": node_id,
            },
        )

    cycle_issue = find_dependency_cycle_issue(graph["nodes"], node_id, prerequisite_id)
    if cycle_issue:
        path_text = " -> ".join(cycle_issue.get("cyclePath", []))
        msg = (
            f'Adding prerequisite "{prerequisite_id}" to "{node_id}" creates a hierarchy dependency deadlock: {path_text}.'
            if cycle_issue["code"] == "HIERARCHY_DEPENDENCY_DEADLOCK"
            else f'Adding prerequisite "{prerequisite_id}" to "{node_id}" creates a cycle: {path_text}.'
        )
        return EngineResult(
            ok=False,
            error={"code": cycle_issue["code"], "message": msg, "nodeId": node_id},
            issues=[cycle_issue],
        )

    next_nodes = copy.deepcopy(graph["nodes"])
    next_nodes[node_id]["prerequisiteIds"] = [*next_nodes[node_id].get("prerequisiteIds", []), prerequisite_id]
    return _finalize_mutation({"mainGoalIds": list(graph["mainGoalIds"]), "nodes": next_nodes})


def remove_prerequisite(graph: dict[str, Any], node_id: str, prerequisite_id: str) -> EngineResult:
    val = validate_goal_graph(graph)
    if not val["valid"]:
        return _validation_failure(val)

    node = graph["nodes"].get(node_id) if isinstance(node_id, str) else None
    if not node:
        return EngineResult(ok=False, error={"code": "INVALID_ID", "message": f'Node "{node_id}" does not exist.', "nodeId": str(node_id)})
    if not isinstance(prerequisite_id, str) or prerequisite_id not in node.get("prerequisiteIds", []):
        return EngineResult(
            ok=False,
            error={"code": "MISSING_PREREQUISITE", "message": f'Prerequisite "{prerequisite_id}" is not assigned to node "{node_id}".', "nodeId": node_id},
        )

    next_nodes = copy.deepcopy(graph["nodes"])
    next_nodes[node_id]["prerequisiteIds"] = [p for p in next_nodes[node_id]["prerequisiteIds"] if p != prerequisite_id]
    return _finalize_mutation({"mainGoalIds": list(graph["mainGoalIds"]), "nodes": next_nodes})


def _collect_descendant_ids(nodes: dict[str, dict[str, Any]], root_id: str) -> list[str]:
    descendants: list[str] = []
    visited = {root_id}
    queue = [root_id]
    head = 0
    while head < len(queue):
        cur_id = queue[head]
        head += 1
        for child in _get_child_nodes(nodes, cur_id):
            cid = child["id"]
            if cid not in visited:
                visited.add(cid)
                descendants.append(cid)
                queue.append(cid)
    return descendants


def _find_dependent_node_ids(nodes: dict[str, dict[str, Any]], removed_ids: set[str]) -> list[str]:
    dependents = [
        nid
        for nid, node in nodes.items()
        if nid not in removed_ids and any(pid in removed_ids for pid in node.get("prerequisiteIds", []))
    ]
    return sorted(dependents)


def analyze_node_deletion(graph: dict[str, Any], node_id: str) -> dict[str, Any]:
    target = graph["nodes"].get(node_id) if isinstance(node_id, str) else None
    if not target:
        return {
            "exists": False,
            "nodeId": node_id,
            "nodeKind": None,
            "isMainGoal": False,
            "descendantIds": [],
            "dependentNodeIds": [],
            "wouldLeaveParentEmpty": False,
            "wouldLeaveZeroRequiredChildren": False,
            "canDeleteWithoutCascade": False,
            "canDeleteWithCascade": False,
            "blockedReasonCode": "INVALID_ID",
            "blockedReason": f'Node "{node_id}" does not exist.',
        }

    is_main = target.get("kind") == "main_goal" or target.get("parentId") is None
    descendants = _collect_descendant_ids(graph["nodes"], node_id)
    removed = {node_id, *descendants}
    dependents = _find_dependent_node_ids(graph["nodes"], removed)

    would_empty = False
    would_zero_req = False
    parent_id = target.get("parentId")
    if parent_id is not None and parent_id in graph["nodes"]:
        remaining = [c for c in _get_child_nodes(graph["nodes"], parent_id) if c["id"] not in removed]
        would_empty = len(remaining) == 0
        would_zero_req = len(remaining) > 0 and all(not c.get("isRequired") for c in remaining)

    remaining_mains = [mid for mid in graph["mainGoalIds"] if mid not in removed]
    would_empty_ws = is_main and len(remaining_mains) == 0

    blocked_code: str | None = None
    blocked_reason: str | None = None
    if would_empty_ws:
        blocked_code = "EMPTY_WORKSPACE"
        blocked_reason = "Cannot delete the only main goal from a GoalGraph; delete the goal from the workspace repository instead."
    elif would_empty:
        blocked_code = "EMPTY_PARENT_GOAL"
        blocked_reason = f'Deleting "{node_id}" would leave parent "{parent_id}" with no child nodes.'
    elif would_zero_req:
        blocked_code = "NO_REQUIRED_CHILDREN"
        blocked_reason = f'Deleting "{node_id}" would leave parent "{parent_id}" with zero required children.'
    elif descendants:
        blocked_code = "NODE_HAS_CHILDREN"
        blocked_reason = f'Node "{node_id}" has {len(descendants)} descendant node(s).'
    elif dependents:
        blocked_code = "NODE_IS_PREREQUISITE"
        blocked_reason = f'Node "{node_id}" is referenced as a prerequisite by {len(dependents)} node(s).'

    structural_blocked = would_empty_ws or would_empty or would_zero_req
    result: dict[str, Any] = {
        "exists": True,
        "nodeId": node_id,
        "nodeKind": target.get("kind"),
        "isMainGoal": is_main,
        "descendantIds": descendants,
        "dependentNodeIds": dependents,
        "wouldLeaveParentEmpty": would_empty,
        "wouldLeaveZeroRequiredChildren": would_zero_req,
        "canDeleteWithoutCascade": (not structural_blocked) and len(descendants) == 0 and len(dependents) == 0,
        "canDeleteWithCascade": not structural_blocked,
    }
    if blocked_code:
        result["blockedReasonCode"] = blocked_code
        result["blockedReason"] = blocked_reason
    return result


def delete_node(graph: dict[str, Any], node_id: str, options: dict[str, Any] | None = None) -> EngineResult:
    val = validate_goal_graph(graph)
    if not val["valid"]:
        return _validation_failure(val)

    target = graph["nodes"].get(node_id) if isinstance(node_id, str) else None
    if not target:
        return EngineResult(ok=False, error={"code": "INVALID_ID", "message": f'Node "{node_id}" does not exist.', "nodeId": str(node_id)})

    opts = options if isinstance(options, dict) else {}
    cascade = opts.get("cascadeDescendants") is True
    detach = opts.get("detachDependents") is True

    descendants = _collect_descendant_ids(graph["nodes"], node_id)
    if not cascade and descendants:
        return EngineResult(
            ok=False,
            error={
                "code": "NODE_HAS_CHILDREN",
                "message": f'Cannot delete "{node_id}" while it has {len(descendants)} child or descendant node(s) without cascadeDescendants.',
                "nodeId": node_id,
            },
        )

    removed = {node_id, *descendants} if cascade else {node_id}
    dependents = _find_dependent_node_ids(graph["nodes"], removed)
    if not detach and dependents:
        return EngineResult(
            ok=False,
            error={
                "code": "NODE_IS_PREREQUISITE",
                "message": f'Cannot delete "{node_id}" because it is required as a prerequisite by {", ".join(dependents)} without detachDependents.',
                "nodeId": node_id,
            },
        )

    next_nodes: dict[str, dict[str, Any]] = {}
    for nid, node in graph["nodes"].items():
        if nid in removed:
            continue
        cloned = copy.deepcopy(node)
        if detach:
            cloned["prerequisiteIds"] = [pid for pid in cloned.get("prerequisiteIds", []) if pid not in removed]
        next_nodes[nid] = cloned

    next_mains = [mid for mid in graph["mainGoalIds"] if mid not in removed]
    return _finalize_mutation({"mainGoalIds": next_mains, "nodes": next_nodes})


def is_user_authorized_reviewer(node: dict[str, Any], actor_user_id: str) -> tuple[bool, str | None]:
    reviewer_id = node.get("reviewerUserId")
    if isinstance(reviewer_id, str) and reviewer_id.strip():
        if actor_user_id != reviewer_id.strip():
            return (False, f'Only designated reviewer "{reviewer_id.strip()}" can review node "{node["id"]}".')
    if node.get("restrictedApproval") is True:
        submitter_id = node.get("submittedByUserId")
        if isinstance(submitter_id, str) and submitter_id.strip() == actor_user_id:
            return (False, f'Self-approval is disabled for restricted node "{node["id"]}". An independent reviewer must review it.')
    return (True, None)


def execute_transition(
    graph: dict[str, Any],
    node_id: str,
    action: str,
    *,
    actor_user_id: str,
    rejection_reason: str | None = None,
) -> EngineResult:
    val = validate_goal_graph(graph)
    if not val["valid"]:
        return _validation_failure(val)

    trans = validate_node_transition(graph, node_id, action)
    if not trans["valid"]:
        first = trans["issues"][0]
        return EngineResult(
            ok=False,
            error={"code": first["code"], "message": first["message"], "nodeId": node_id},
            issues=trans["issues"],
        )

    target = graph["nodes"][node_id]

    if action in {"approve", "reject"}:
        allowed, deny_reason = is_user_authorized_reviewer(target, actor_user_id)
        if not allowed:
            issue = make_issue("UNAUTHORIZED_REVIEWER", deny_reason or "Unauthorized reviewer.", node_id=node_id, goal_id=target["goalId"])
            return EngineResult(
                ok=False,
                error={"code": "UNAUTHORIZED_REVIEWER", "message": issue["message"], "nodeId": node_id},
                issues=[issue],
            )

    if action == "reject":
        trimmed = rejection_reason.strip() if isinstance(rejection_reason, str) else ""
        if not trimmed:
            issue = make_issue(
                "REJECTION_REASON_REQUIRED",
                "A non-empty rejection reason is required.",
                node_id=node_id,
                goal_id=target.get("goalId"),
            )
            return EngineResult(
                ok=False,
                error={"code": "REJECTION_REASON_REQUIRED", "message": issue["message"], "nodeId": node_id},
                issues=[issue],
            )

    next_nodes = copy.deepcopy(graph["nodes"])
    updated = next_nodes[node_id]

    if action == "start":
        updated["status"] = "in_progress"
    elif action == "submit":
        updated["status"] = "submitted"
        updated["submittedByUserId"] = actor_user_id
    elif action == "approve":
        updated["status"] = "approved"
    elif action == "reject":
        updated["status"] = "rejected"
        trimmed_reason = rejection_reason.strip()  # validated above
        updated["rejectionReason"] = trimmed_reason
        history = list(updated.get("rejectionHistory") or [])
        history.append(trimmed_reason)
        updated["rejectionHistory"] = history
    elif action == "complete":
        updated["status"] = "completed"
    elif action == "reopen":
        updated["status"] = "in_progress"

    return _finalize_mutation({"mainGoalIds": list(graph["mainGoalIds"]), "nodes": next_nodes})


def _slugify(raw: str, fallback: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", raw.lower()).strip("-")[:24]
    return slug or fallback


def _unique_id(prefix: str, used: set[str]) -> str:
    candidate = prefix
    counter = 2
    while candidate in used:
        candidate = f"{prefix}-{counter}"
        counter += 1
    used.add(candidate)
    return candidate


def build_create_main_goal_trees(payload: dict[str, Any], existing_goal_ids: set[str]) -> tuple[str, list[dict[str, Any]]]:
    requested_goal_id = payload.get("goalId")
    title = str(payload.get("title", ""))
    if is_non_empty_string(requested_goal_id):
        goal_id = str(requested_goal_id).strip()
    else:
        base = f"goal-{_slugify(title, 'goal')}"
        goal_id = base
        counter = 2
        while goal_id in existing_goal_ids:
            goal_id = f"{base}-{counter}"
            counter += 1

    used: set[str] = set()
    main_id = _unique_id(f"mg-{_slugify(title, 'goal')}", used)
    ms_draft = payload.get("starterMilestone")
    task_draft = payload.get("starterTask") or {}

    task_parent_id = main_id
    if isinstance(ms_draft, dict):
        task_parent_id = _unique_id(f"ms-{_slugify(str(ms_draft.get('title', '')), 'milestone')}", used)

    starter_task_id = _unique_id(f"task-{_slugify(str(task_draft.get('title', '')), 'step')}", used)
    starter_task: dict[str, Any] = {
        "id": starter_task_id,
        "goalId": goal_id,
        "parentId": task_parent_id,
        "kind": "task",
        "title": task_draft.get("title", ""),
        "requiresApproval": task_draft.get("requiresApproval", False),
        "isRequired": True,
        "order": 0,
    }
    for opt_field in ("description", "priority", "deadline"):
        if task_draft.get(opt_field) is not None:
            starter_task[opt_field] = task_draft[opt_field]

    if isinstance(ms_draft, dict):
        ms_node: dict[str, Any] = {
            "id": task_parent_id,
            "goalId": goal_id,
            "parentId": main_id,
            "kind": "milestone",
            "title": ms_draft.get("title", ""),
            "requiresApproval": ms_draft.get("requiresApproval", False),
            "isRequired": True,
            "order": 0,
            "children": [starter_task],
        }
        for opt_field in ("description", "priority", "deadline"):
            if ms_draft.get(opt_field) is not None:
                ms_node[opt_field] = ms_draft[opt_field]
        children = [ms_node]
    else:
        children = [starter_task]

    root: dict[str, Any] = {
        "id": main_id,
        "goalId": goal_id,
        "parentId": None,
        "kind": "main_goal",
        "title": title,
        "requiresApproval": payload.get("requiresApproval", False),
        "order": 0,
        "children": children,
    }
    for opt_field in ("description", "priority", "deadline"):
        if payload.get(opt_field) is not None:
            root[opt_field] = payload[opt_field]

    return goal_id, [root]


def build_sample_goal_graph(existing_goal_ids: set[str], actor_user_id: str) -> tuple[str, dict[str, Any]]:
    base_goal_id = "goal-tracci-core"
    goal_id = base_goal_id
    suffix = ""
    counter = 2
    while goal_id in existing_goal_ids:
        goal_id = f"{base_goal_id}-{counter}"
        suffix = f"-{counter}"
        counter += 1

    def sid(raw_id: str) -> str:
        return f"{raw_id}{suffix}"

    blueprint = [
        {
            "id": sid("mg-launch"),
            "goalId": goal_id,
            "parentId": None,
            "kind": "main_goal",
            "title": "Launch TRACCI Command Core",
            "description": "Primary v1 milestone tree spanning engine, execution, and canvas.",
            "order": 0,
            "children": [
                {
                    "id": sid("ms-architecture"),
                    "goalId": goal_id,
                    "parentId": sid("mg-launch"),
                    "kind": "milestone",
                    "title": "System Architecture",
                    "description": "Foundational types and deterministic horizontal layout.",
                    "order": 0,
                    "children": [
                        {"id": sid("t-types"), "goalId": goal_id, "parentId": sid("ms-architecture"), "kind": "task", "title": "Domain Types & Contracts", "order": 0},
                        {"id": sid("t-layout"), "goalId": goal_id, "parentId": sid("ms-architecture"), "kind": "task", "title": "Horizontal Layout Engine", "order": 1},
                    ],
                },
                {
                    "id": sid("ms-execution"),
                    "goalId": goal_id,
                    "parentId": sid("mg-launch"),
                    "kind": "milestone",
                    "title": "Execution Pipeline",
                    "description": "Skia rendering, gestures, and approval verification flow.",
                    "order": 1,
                    "children": [
                        {"id": sid("t-canvas-render"), "goalId": goal_id, "parentId": sid("ms-execution"), "kind": "task", "title": "Skia Canvas Renderer", "order": 0},
                        {"id": sid("t-gesture-cam"), "goalId": goal_id, "parentId": sid("ms-execution"), "kind": "task", "title": "Pan & Pinch Camera", "order": 1, "requiresApproval": True},
                        {"id": sid("t-node-inspector"), "goalId": goal_id, "parentId": sid("ms-execution"), "kind": "task", "title": "Node Action Inspector", "order": 2, "requiresApproval": True},
                        {"id": sid("t-perf-audit"), "goalId": goal_id, "parentId": sid("ms-execution"), "kind": "task", "title": "Frame Budget Benchmark", "order": 3, "requiresApproval": True},
                        {"id": sid("t-telemetry-opt"), "goalId": goal_id, "parentId": sid("ms-execution"), "kind": "task", "title": "Optional Debug Overlay", "order": 4, "isRequired": False},
                    ],
                },
                {
                    "id": sid("ms-experience"),
                    "goalId": goal_id,
                    "parentId": sid("mg-launch"),
                    "kind": "milestone",
                    "title": "Command Interface",
                    "description": "Visual hierarchy, tokens, and Skia label typography.",
                    "order": 2,
                    "children": [
                        {"id": sid("t-status-tokens"), "goalId": goal_id, "parentId": sid("ms-experience"), "kind": "task", "title": "TRACCI Status Palette", "order": 0},
                        {
                            "id": sid("ms-typography"),
                            "goalId": goal_id,
                            "parentId": sid("ms-experience"),
                            "kind": "milestone",
                            "title": "Skia Typography",
                            "order": 1,
                            "children": [
                                {"id": sid("t-font-bundle"), "goalId": goal_id, "parentId": sid("ms-typography"), "kind": "task", "title": "Bundle Sans-Serif Font", "order": 0},
                                {"id": sid("t-label-fit"), "goalId": goal_id, "parentId": sid("ms-typography"), "kind": "task", "title": "Label Truncation Rules", "order": 1, "prerequisiteIds": [sid("t-font-bundle")]},
                            ],
                        },
                    ],
                },
                {
                    "id": sid("t-release-gate"),
                    "goalId": goal_id,
                    "parentId": sid("mg-launch"),
                    "kind": "task",
                    "title": "Production Release Gate",
                    "description": "Final sign-off after all three parallel branches complete.",
                    "order": 3,
                    "requiresApproval": True,
                    "prerequisiteIds": [sid("ms-architecture"), sid("ms-execution"), sid("ms-experience")],
                },
            ],
        }
    ]

    res = create_goal_graph(blueprint)
    assert res.ok and res.graph is not None
    graph = res.graph
    steps: list[tuple[str, str, str | None]] = [
        (sid("t-types"), "start", None),
        (sid("t-types"), "complete", None),
        (sid("t-layout"), "start", None),
        (sid("t-layout"), "complete", None),
        (sid("t-canvas-render"), "start", None),
        (sid("t-gesture-cam"), "start", None),
        (sid("t-gesture-cam"), "submit", None),
        (sid("t-node-inspector"), "start", None),
        (sid("t-node-inspector"), "submit", None),
        (sid("t-node-inspector"), "approve", None),
        (sid("t-perf-audit"), "start", None),
        (sid("t-perf-audit"), "submit", None),
        (sid("t-perf-audit"), "reject", "Capture 120fps Android trace before final sign-off."),
    ]
    for nid, act, reason in steps:
        step_res = execute_transition(graph, nid, act, actor_user_id=actor_user_id, rejection_reason=reason)
        assert step_res.ok and step_res.graph is not None
        graph = step_res.graph

    return goal_id, graph
