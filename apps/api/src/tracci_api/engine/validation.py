from __future__ import annotations

import datetime
import math
import re
from dataclasses import dataclass, field
from typing import Any

VALID_KINDS = frozenset({"main_goal", "milestone", "task"})
VALID_PRIORITIES = frozenset({"low", "medium", "high", "critical"})
VALID_STATUSES = frozenset(
    {"locked", "available", "in_progress", "submitted", "approved", "rejected", "completed"}
)
APPROVAL_ONLY_STATUSES = frozenset({"submitted", "approved", "rejected"})
ISO_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
PROGRESS_EPSILON = 1e-9


def is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def is_non_empty_string(value: Any) -> bool:
    return isinstance(value, str) and len(value.strip()) > 0


def is_valid_iso_date(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    match = ISO_DATE_RE.match(value)
    if not match:
        return False
    year, month, day = int(match.group(1)), int(match.group(2)), int(match.group(3))
    if year < 1:
        return False
    try:
        datetime.date(year, month, day)
    except ValueError:
        return False
    return True


def make_issue(
    code: str,
    message: str,
    *,
    severity: str = "error",
    node_id: str | None = None,
    goal_id: str | None = None,
    cycle_path: list[str] | None = None,
) -> dict[str, Any]:
    issue: dict[str, Any] = {
        "code": code,
        "severity": severity,
        "message": message,
    }
    if node_id is not None:
        issue["nodeId"] = node_id
    if goal_id is not None:
        issue["goalId"] = goal_id
    if cycle_path is not None:
        issue["cyclePath"] = cycle_path
    return issue


@dataclass
class _NodePassContext:
    valid_nodes: dict[str, dict[str, Any]] = field(default_factory=dict)
    structurally_corrupt_ids: set[str] = field(default_factory=set)
    valid_progress_node_ids: set[str] = field(default_factory=set)
    parents_with_invalid_children: set[str] = field(default_factory=set)
    issues: list[dict[str, Any]] = field(default_factory=list)


def detect_parent_cycles(nodes: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    state: dict[str, int] = {}
    issues: list[dict[str, Any]] = []
    reported: set[str] = set()

    for start_id in nodes:
        if state.get(start_id, 0) != 0:
            continue
        path: list[str] = []
        path_index: dict[str, int] = {}
        current_id: str | None = start_id

        while current_id is not None and current_id in nodes:
            cur_state = state.get(current_id, 0)
            if cur_state == 2:
                break
            if cur_state == 1:
                idx = path_index.get(current_id, 0)
                cycle_path = [*path[idx:], current_id]
                key = ",".join(sorted(cycle_path))
                if key not in reported:
                    reported.add(key)
                    issues.append(
                        make_issue(
                            "PARENT_CYCLE",
                            f"Parent-child cycle detected: {' -> '.join(cycle_path)}",
                            node_id=current_id,
                            cycle_path=cycle_path,
                        )
                    )
                break
            state[current_id] = 1
            path_index[current_id] = len(path)
            path.append(current_id)
            current_id = nodes[current_id].get("parentId")

        for pid in path:
            state[pid] = 2

    return issues


def detect_dependency_cycles(nodes: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    required_children: dict[str, list[str]] = {}
    for node in nodes.values():
        parent_id = node.get("parentId")
        if parent_id is not None and node.get("isRequired") is True and parent_id in nodes:
            required_children.setdefault(parent_id, []).append(node["id"])

    state: dict[str, int] = {}
    issues: list[dict[str, Any]] = []
    reported_keys: set[str] = set()

    def get_edges(event_key: str) -> list[tuple[str, str, bool]]:
        is_unlock = event_key.startswith("U:")
        node_id = event_key[2:]
        node = nodes.get(node_id)
        if node is None:
            return []
        edges: list[tuple[str, str, bool]] = []
        if is_unlock:
            parent_id = node.get("parentId")
            if parent_id is not None and parent_id in nodes:
                edges.append((f"U:{parent_id}", parent_id, True))
            for prereq_id in node.get("prerequisiteIds", []):
                if prereq_id in nodes:
                    edges.append((f"C:{prereq_id}", prereq_id, False))
        else:
            edges.append((f"U:{node_id}", node_id, False))
            for child_id in required_children.get(node_id, []):
                edges.append((f"C:{child_id}", child_id, True))
        return edges

    stack: list[str] = []
    edge_kind_stack: list[bool] = []

    def collapse_cycle(event_cycle: list[str]) -> list[str]:
        collapsed: list[str] = []
        for event_key in event_cycle:
            nid = event_key[2:]
            if not collapsed or collapsed[-1] != nid:
                collapsed.append(nid)
        return collapsed

    def dfs(event_key: str) -> None:
        state[event_key] = 1
        stack.append(event_key)
        for target_key, edge_node_id, via_hierarchy in get_edges(event_key):
            target_state = state.get(target_key, 0)
            if target_state == 1:
                start_idx = stack.index(target_key)
                cycle_path = collapse_cycle([*stack[start_idx:], target_key])
                unique_nodes = set(cycle_path)
                if len(unique_nodes) <= 1:
                    continue
                uses_hierarchy = via_hierarchy or any(edge_kind_stack[start_idx:])
                dedup_key = f"{'H' if uses_hierarchy else 'P'}:{','.join(sorted(unique_nodes))}"
                if dedup_key not in reported_keys:
                    reported_keys.add(dedup_key)
                    code = (
                        "HIERARCHY_DEPENDENCY_DEADLOCK"
                        if uses_hierarchy
                        else "CIRCULAR_DEPENDENCY"
                    )
                    msg = (
                        f"Hierarchy/prerequisite deadlock detected: {' -> '.join(cycle_path)}"
                        if uses_hierarchy
                        else f"Circular prerequisite dependency detected: {' -> '.join(cycle_path)}"
                    )
                    issues.append(
                        make_issue(
                            code,
                            msg,
                            node_id=edge_node_id,
                            cycle_path=cycle_path,
                        )
                    )
            elif target_state == 0:
                edge_kind_stack.append(via_hierarchy)
                dfs(target_key)
                edge_kind_stack.pop()
        stack.pop()
        state[event_key] = 2

    for nid in sorted(nodes.keys()):
        for event_key in (f"C:{nid}", f"U:{nid}"):
            if state.get(event_key, 0) == 0:
                dfs(event_key)

    return issues


def find_dependency_cycle_issue(
    nodes: dict[str, dict[str, Any]],
    node_id: str,
    new_prerequisite_id: str,
) -> dict[str, Any] | None:
    target = nodes.get(node_id)
    if target is None or new_prerequisite_id not in nodes:
        return None
    if node_id == new_prerequisite_id:
        return make_issue(
            "SELF_PREREQUISITE",
            f'Node "{node_id}" cannot depend on itself.',
            node_id=node_id,
            goal_id=target.get("goalId"),
            cycle_path=[node_id, new_prerequisite_id],
        )

    patched_nodes = {
        **nodes,
        node_id: {
            **target,
            "prerequisiteIds": [*target.get("prerequisiteIds", []), new_prerequisite_id],
        },
    }
    issues = detect_dependency_cycles(patched_nodes)
    return issues[0] if issues else None


def _validate_raw_node_entry(key: str, raw_node: Any, ctx: _NodePassContext) -> None:
    if not isinstance(raw_node, dict):
        ctx.structurally_corrupt_ids.add(key)
        ctx.issues.append(
            make_issue("INVALID_NODE", f'Node entry "{key}" must be a non-null object.', node_id=key)
        )
        return

    structural_ok = True
    progress_bounds_ok = True
    raw_goal_id = raw_node.get("goalId") if is_non_empty_string(raw_node.get("goalId")) else None
    issue_node_id = raw_node.get("id") if is_non_empty_string(raw_node.get("id")) else key

    if not is_non_empty_string(raw_node.get("id")) or raw_node.get("id") != key:
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_ID",
                f'Node key "{key}" has invalid or mismatched id "{raw_node.get("id")}".',
                node_id=key,
            )
        )

    if not is_non_empty_string(raw_node.get("goalId")):
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_ID",
                f'Node "{issue_node_id}" must have a non-empty goalId.',
                node_id=issue_node_id,
            )
        )

    if not is_non_empty_string(raw_node.get("title")):
        ctx.issues.append(
            make_issue(
                "EMPTY_TITLE",
                f'Node "{issue_node_id}" must have a non-empty title.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    if "priority" in raw_node and raw_node["priority"] is not None:
        if not isinstance(raw_node["priority"], str) or raw_node["priority"] not in VALID_PRIORITIES:
            ctx.issues.append(
                make_issue(
                    "INVALID_PRIORITY",
                    f'Node "{issue_node_id}" priority must be one of "low", "medium", "high", or "critical".',
                    node_id=issue_node_id,
                    goal_id=raw_goal_id,
                )
            )

    if "deadline" in raw_node and raw_node["deadline"] is not None:
        if not is_valid_iso_date(raw_node["deadline"]):
            ctx.issues.append(
                make_issue(
                    "INVALID_DEADLINE",
                    f'Node "{issue_node_id}" deadline must be a valid calendar date formatted as YYYY-MM-DD.',
                    node_id=issue_node_id,
                    goal_id=raw_goal_id,
                )
            )

    parent_id = raw_node.get("parentId")
    if parent_id is not None and not is_non_empty_string(parent_id):
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_ID",
                f'Node "{issue_node_id}" must have parentId equal to null or a non-empty string.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    has_valid_kind = isinstance(raw_node.get("kind"), str) and raw_node["kind"] in VALID_KINDS
    if not has_valid_kind:
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_NODE_KIND",
                f'Node "{issue_node_id}" has invalid kind "{raw_node.get("kind")}".',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    has_valid_status = isinstance(raw_node.get("status"), str) and raw_node["status"] in VALID_STATUSES
    if not has_valid_status:
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_NODE_STATUS",
                f'Node "{issue_node_id}" has invalid status "{raw_node.get("status")}".',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    if not is_number(raw_node.get("order")) or float(raw_node["order"]) < 0 or int(raw_node["order"]) != raw_node["order"]:
        # Match TypeScript finite number validation while strictly guarding negatives/NaN
        if not is_number(raw_node.get("order")):
            ctx.issues.append(
                make_issue(
                    "INVALID_ORDER",
                    f'Node "{issue_node_id}" order must be a finite number.',
                    node_id=issue_node_id,
                    goal_id=raw_goal_id,
                )
            )

    has_valid_requires_approval = isinstance(raw_node.get("requiresApproval"), bool)
    if not has_valid_requires_approval:
        ctx.issues.append(
            make_issue(
                "INVALID_NODE_FLAG",
                f'Node "{issue_node_id}" requiresApproval must be a boolean.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    if not isinstance(raw_node.get("isRequired"), bool):
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_NODE_FLAG",
                f'Node "{issue_node_id}" isRequired must be a boolean.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    prereq_ids = raw_node.get("prerequisiteIds")
    if not isinstance(prereq_ids, list):
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_PREREQUISITE_LIST",
                f'Node "{issue_node_id}" prerequisiteIds must be an array.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )
    elif any(not is_non_empty_string(p) for p in prereq_ids):
        structural_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_ID",
                f'Node "{issue_node_id}" prerequisiteIds must contain only non-empty strings.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    progress_val = raw_node.get("progress")
    if not is_number(progress_val) or float(progress_val) < 0.0 or float(progress_val) > 1.0:
        progress_bounds_ok = False
        ctx.issues.append(
            make_issue(
                "INVALID_PROGRESS",
                f'Node "{issue_node_id}" progress must be a finite number within [0, 1].',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    if (
        has_valid_requires_approval
        and has_valid_status
        and raw_node["requiresApproval"] is False
        and raw_node["status"] in APPROVAL_ONLY_STATUSES
    ):
        ctx.issues.append(
            make_issue(
                "INVALID_APPROVAL_STATE",
                f'Node "{issue_node_id}" cannot have status "{raw_node["status"]}" when requiresApproval is false.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    has_reason = "rejectionReason" in raw_node and raw_node["rejectionReason"] is not None
    reason_valid = is_non_empty_string(raw_node.get("rejectionReason"))
    if has_reason and not reason_valid:
        ctx.issues.append(
            make_issue(
                "INVALID_REJECTION_METADATA",
                f'Node "{issue_node_id}" rejectionReason must be a non-empty string when present.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    has_history = "rejectionHistory" in raw_node and raw_node["rejectionHistory"] is not None
    history_raw = raw_node.get("rejectionHistory")
    history_valid = isinstance(history_raw, list) and all(is_non_empty_string(item) for item in history_raw)
    if has_history and not history_valid:
        ctx.issues.append(
            make_issue(
                "INVALID_REJECTION_METADATA",
                f'Node "{issue_node_id}" rejectionHistory must be an array of non-empty strings when present.',
                node_id=issue_node_id,
                goal_id=raw_goal_id,
            )
        )

    if has_valid_status and raw_node["status"] == "rejected":
        if not has_reason or not reason_valid:
            ctx.issues.append(
                make_issue(
                    "REJECTION_REASON_REQUIRED",
                    f'Rejected node "{issue_node_id}" must have a non-empty rejectionReason.',
                    node_id=issue_node_id,
                    goal_id=raw_goal_id,
                )
            )
        elif not has_history or not history_valid or len(history_raw) == 0:
            ctx.issues.append(
                make_issue(
                    "INVALID_REJECTION_METADATA",
                    f'Rejected node "{issue_node_id}" must have a non-empty rejectionHistory.',
                    node_id=issue_node_id,
                    goal_id=raw_goal_id,
                )
            )
        elif history_raw[-1].strip() != raw_node["rejectionReason"].strip():
            ctx.issues.append(
                make_issue(
                    "INVALID_REJECTION_METADATA",
                    f'Rejected node "{issue_node_id}" latest rejectionHistory entry must match rejectionReason.',
                    node_id=issue_node_id,
                    goal_id=raw_goal_id,
                )
            )

    if structural_ok:
        ctx.valid_nodes[key] = raw_node
        if progress_bounds_ok:
            ctx.valid_progress_node_ids.add(key)
    else:
        ctx.structurally_corrupt_ids.add(key)
        if is_non_empty_string(raw_node.get("parentId")):
            ctx.parents_with_invalid_children.add(raw_node["parentId"])


def _validate_main_goal_ids(
    main_goal_ids: list[Any],
    raw_nodes: dict[str, Any],
    ctx: _NodePassContext,
) -> set[str]:
    if len(main_goal_ids) == 0:
        ctx.issues.append(
            make_issue("EMPTY_WORKSPACE", "Goal graph must contain at least one main goal.")
        )

    seen_main_ids: set[str] = set()
    seen_orders: dict[float, str] = {}
    seen_goal_ids: dict[str, str] = {}

    for i, main_node_id in enumerate(main_goal_ids):
        if not is_non_empty_string(main_node_id):
            ctx.issues.append(make_issue("INVALID_ID", f"mainGoalIds[{i}] must be a non-empty string."))
            continue
        if main_node_id in seen_main_ids:
            ctx.issues.append(
                make_issue(
                    "DUPLICATE_MAIN_GOAL_ID",
                    f'Duplicate main goal reference "{main_node_id}" in mainGoalIds.',
                    node_id=main_node_id,
                )
            )
            continue
        seen_main_ids.add(main_node_id)

        if main_node_id not in raw_nodes:
            ctx.issues.append(
                make_issue(
                    "MISSING_MAIN_GOAL_REF",
                    f'Main goal root "{main_node_id}" does not exist in nodes.',
                    node_id=main_node_id,
                )
            )
            continue
        if main_node_id in ctx.structurally_corrupt_ids:
            continue

        root_node = ctx.valid_nodes.get(main_node_id)
        if root_node is None:
            continue
        if root_node.get("kind") != "main_goal" or root_node.get("parentId") is not None:
            ctx.issues.append(
                make_issue(
                    "NON_MAIN_GOAL_ROOT",
                    f'Node "{main_node_id}" in mainGoalIds must have kind "main_goal" and parentId null.',
                    node_id=main_node_id,
                    goal_id=root_node.get("goalId"),
                )
            )

        order_val = root_node.get("order")
        if is_number(order_val):
            num_order = float(order_val)
            if num_order in seen_orders:
                ctx.issues.append(
                    make_issue(
                        "DUPLICATE_MAIN_GOAL_ORDER",
                        f'Main goal "{main_node_id}" shares order {order_val} with "{seen_orders[num_order]}".',
                        node_id=main_node_id,
                        goal_id=root_node.get("goalId"),
                    )
                )
            else:
                seen_orders[num_order] = main_node_id

        root_goal_id = root_node["goalId"]
        if root_goal_id in seen_goal_ids:
            ctx.issues.append(
                make_issue(
                    "DUPLICATE_GOAL_TREE_ID",
                    f'GoalId "{root_goal_id}" is assigned to multiple main goals.',
                    node_id=main_node_id,
                    goal_id=root_goal_id,
                )
            )
        else:
            seen_goal_ids[root_goal_id] = main_node_id

    return seen_main_ids


def _collect_container_issues(graph: Any) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []
    if not isinstance(graph, dict):
        issues.append(make_issue("INVALID_GRAPH", "Goal graph must be a non-null object."))
        return issues
    if not isinstance(graph.get("mainGoalIds"), list):
        issues.append(make_issue("INVALID_GRAPH", 'Goal graph "mainGoalIds" must be an array.'))
    if not isinstance(graph.get("nodes"), dict):
        issues.append(make_issue("INVALID_GRAPH", 'Goal graph "nodes" must be a non-null record object.'))
    return issues


def validate_goal_graph_structure(graph: Any) -> dict[str, Any]:
    container_issues = _collect_container_issues(graph)
    if container_issues:
        return {"valid": False, "issues": container_issues}

    ctx = _NodePassContext()
    raw_nodes: dict[str, Any] = graph["nodes"]
    for key, raw_node in raw_nodes.items():
        _validate_raw_node_entry(key, raw_node, ctx)

    _validate_main_goal_ids(graph["mainGoalIds"], raw_nodes, ctx)
    return {"valid": len(ctx.issues) == 0, "issues": ctx.issues}


def validate_goal_graph(graph: Any) -> dict[str, Any]:
    container_issues = _collect_container_issues(graph)
    if container_issues:
        return {"valid": False, "issues": container_issues}

    ctx = _NodePassContext()
    raw_nodes: dict[str, Any] = graph["nodes"]
    for key, raw_node in raw_nodes.items():
        _validate_raw_node_entry(key, raw_node, ctx)

    seen_main_ids = _validate_main_goal_ids(graph["mainGoalIds"], raw_nodes, ctx)

    children_map: dict[str, list[dict[str, Any]]] = {}
    for node in ctx.valid_nodes.values():
        parent_id = node.get("parentId")
        if parent_id is not None:
            children_map.setdefault(parent_id, []).append(node)

    for node in ctx.valid_nodes.values():
        nid = node["id"]
        gid = node["goalId"]
        parent_id = node.get("parentId")
        kind = node.get("kind")
        status = node.get("status")

        if parent_id is None:
            if kind == "task":
                ctx.issues.append(
                    make_issue(
                        "TASK_CANNOT_BE_ROOT",
                        f'Task node "{nid}" cannot be a root node without a parent.',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
            elif kind != "main_goal" or nid not in seen_main_ids:
                ctx.issues.append(
                    make_issue(
                        "NON_MAIN_GOAL_ROOT",
                        f'Root node "{nid}" must be a registered main_goal in mainGoalIds.',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
        else:
            if kind == "main_goal":
                ctx.issues.append(
                    make_issue(
                        "INVALID_HIERARCHY",
                        f'Main goal node "{nid}" cannot be nested under parent "{parent_id}".',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
            if parent_id not in raw_nodes:
                ctx.issues.append(
                    make_issue(
                        "MISSING_PARENT",
                        f'Node "{nid}" references missing parent "{parent_id}".',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
            else:
                parent = ctx.valid_nodes.get(parent_id)
                if parent is not None and parent["goalId"] != gid:
                    ctx.issues.append(
                        make_issue(
                            "GOAL_ID_MISMATCH",
                            f'Node "{nid}" goalId "{gid}" does not match parent "{parent_id}" goalId "{parent["goalId"]}".',
                            node_id=nid,
                            goal_id=gid,
                        )
                    )

        children = children_map.get(nid, [])
        if kind == "task" and (len(children) > 0 or nid in ctx.parents_with_invalid_children):
            ctx.issues.append(
                make_issue(
                    "LEAF_NODE_CANNOT_HAVE_CHILDREN",
                    f'Task node "{nid}" cannot have child nodes.',
                    node_id=nid,
                    goal_id=gid,
                )
            )

        if kind in {"main_goal", "milestone"} and nid not in ctx.parents_with_invalid_children:
            if len(children) == 0:
                ctx.issues.append(
                    make_issue(
                        "EMPTY_PARENT_GOAL",
                        f'Parent {kind} "{nid}" has no child nodes.',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
                if status == "completed":
                    ctx.issues.append(
                        make_issue(
                            "EMPTY_GOAL_COMPLETED",
                            f'Empty parent {kind} "{nid}" cannot be completed.',
                            node_id=nid,
                            goal_id=gid,
                        )
                    )
            else:
                required_children = [c for c in children if c.get("isRequired") is True]
                if len(required_children) == 0:
                    ctx.issues.append(
                        make_issue(
                            "NO_REQUIRED_CHILDREN",
                            f'Parent {kind} "{nid}" must have at least one required child.',
                            node_id=nid,
                            goal_id=gid,
                        )
                    )
                    if status == "completed":
                        ctx.issues.append(
                            make_issue(
                                "EMPTY_GOAL_COMPLETED",
                                f'Parent {kind} "{nid}" with zero required children cannot be completed.',
                                node_id=nid,
                                goal_id=gid,
                            )
                        )
                elif status in {"completed", "submitted", "approved"} and any(
                    c.get("status") != "completed" for c in required_children
                ):
                    ctx.issues.append(
                        make_issue(
                            "INCOMPLETE_REQUIRED_CHILDREN",
                            f'Parent "{nid}" cannot have status "{status}" while required children are incomplete.',
                            node_id=nid,
                            goal_id=gid,
                        )
                    )

        seen_prereqs: set[str] = set()
        for prereq_id in node.get("prerequisiteIds", []):
            if prereq_id == nid:
                ctx.issues.append(
                    make_issue(
                        "SELF_PREREQUISITE",
                        f'Node "{nid}" cannot depend on itself.',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
                continue
            if prereq_id in seen_prereqs:
                ctx.issues.append(
                    make_issue(
                        "DUPLICATE_PREREQUISITE",
                        f'Node "{nid}" lists duplicate prerequisite "{prereq_id}".',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
                continue
            seen_prereqs.add(prereq_id)
            if prereq_id not in raw_nodes:
                ctx.issues.append(
                    make_issue(
                        "MISSING_PREREQUISITE",
                        f'Node "{nid}" references missing prerequisite "{prereq_id}".',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
                continue
            prereq = ctx.valid_nodes.get(prereq_id)
            if prereq is not None and prereq["goalId"] != gid:
                ctx.issues.append(
                    make_issue(
                        "CROSS_GOAL_DEPENDENCY",
                        f'Node "{nid}" in goal "{gid}" cannot depend on "{prereq_id}" in goal "{prereq["goalId"]}".',
                        node_id=nid,
                        goal_id=gid,
                    )
                )

    ctx.issues.extend(detect_parent_cycles(ctx.valid_nodes))
    ctx.issues.extend(detect_dependency_cycles(ctx.valid_nodes))

    # Lock invariants
    for node in ctx.valid_nodes.values():
        if node.get("status") == "locked":
            continue
        nid = node["id"]
        gid = node["goalId"]
        parent_id = node.get("parentId")
        if parent_id is not None:
            parent = ctx.valid_nodes.get(parent_id)
            if parent is not None and parent.get("status") == "locked":
                ctx.issues.append(
                    make_issue(
                        "LOCKED_NODE_IN_INVALID_STATE",
                        f'Node "{nid}" cannot have status "{node["status"]}" while parent "{parent_id}" is locked.',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
        for prereq_id in node.get("prerequisiteIds", []):
            prereq = ctx.valid_nodes.get(prereq_id)
            if prereq is not None and prereq.get("status") != "completed":
                ctx.issues.append(
                    make_issue(
                        "LOCKED_NODE_IN_INVALID_STATE",
                        f'Node "{nid}" cannot have status "{node["status"]}" while prerequisite "{prereq_id}" is incomplete.',
                        node_id=nid,
                        goal_id=gid,
                    )
                )
                break

    # Progress integrity
    memo: dict[str, float | None] = {}
    visiting: set[str] = set()

    def expected_progress(nid: str) -> float | None:
        if nid in memo:
            return memo[nid]
        if nid in visiting:
            return None
        node = ctx.valid_nodes.get(nid)
        if node is None:
            return None
        if node.get("kind") == "task":
            val = 1.0 if node.get("status") == "completed" else 0.0
            memo[nid] = val
            return val
        if nid in ctx.parents_with_invalid_children:
            memo[nid] = None
            return None
        children = children_map.get(nid, [])
        req_children = [c for c in children if c.get("isRequired") is True]
        if len(children) == 0 or len(req_children) == 0:
            memo[nid] = 0.0
            return 0.0
        visiting.add(nid)
        ratio_sum = 0.0
        for child in req_children:
            c_expected = expected_progress(child["id"])
            if c_expected is None:
                visiting.discard(nid)
                memo[nid] = None
                return None
            ratio_sum += c_expected
        visiting.discard(nid)
        val = ratio_sum / len(req_children)
        memo[nid] = val
        return val

    for node in ctx.valid_nodes.values():
        nid = node["id"]
        if nid not in ctx.valid_progress_node_ids:
            continue
        expected = expected_progress(nid)
        if expected is None:
            continue
        if abs(float(node["progress"]) - expected) > PROGRESS_EPSILON:
            ctx.issues.append(
                make_issue(
                    "INVALID_PROGRESS",
                    f'Node "{nid}" progress {node["progress"]} does not match expected derived progress {expected}.',
                    node_id=nid,
                    goal_id=node["goalId"],
                )
            )

    return {"valid": len(ctx.issues) == 0, "issues": ctx.issues}


def validate_node_transition(graph: Any, node_id: str, action: str) -> dict[str, Any]:
    issues: list[dict[str, Any]] = []
    if not isinstance(graph, dict) or not isinstance(graph.get("nodes"), dict):
        issues.append(
            make_issue(
                "INVALID_GRAPH",
                "Goal graph must contain a valid nodes record.",
                node_id=node_id if is_non_empty_string(node_id) else None,
            )
        )
        return {"valid": False, "issues": issues}

    if not is_non_empty_string(node_id):
        issues.append(make_issue("INVALID_ID", "Target nodeId must be a non-empty string."))
        return {"valid": False, "issues": issues}

    raw_node = graph["nodes"].get(node_id)
    if raw_node is None:
        issues.append(make_issue("INVALID_ID", f'Node "{node_id}" does not exist.', node_id=node_id))
        return {"valid": False, "issues": issues}
    if not isinstance(raw_node, dict):
        issues.append(make_issue("INVALID_NODE", f'Node "{node_id}" must be a non-null object.', node_id=node_id))
        return {"valid": False, "issues": issues}

    gid = raw_node.get("goalId") if is_non_empty_string(raw_node.get("goalId")) else None
    kind = raw_node.get("kind")
    status = raw_node.get("status")
    req_approval = raw_node.get("requiresApproval")

    if not isinstance(kind, str) or kind not in VALID_KINDS:
        issues.append(make_issue("INVALID_NODE_KIND", f'Node "{node_id}" has invalid kind "{kind}".', node_id=node_id, goal_id=gid))
    if not isinstance(status, str) or status not in VALID_STATUSES:
        issues.append(make_issue("INVALID_NODE_STATUS", f'Node "{node_id}" has invalid status "{status}".', node_id=node_id, goal_id=gid))
    if not isinstance(req_approval, bool):
        issues.append(make_issue("INVALID_NODE_FLAG", f'Node "{node_id}" requiresApproval must be a boolean.', node_id=node_id, goal_id=gid))

    if issues:
        return {"valid": False, "issues": issues}

    if status == "locked":
        issues.append(make_issue("INVALID_TRANSITION", f'Cannot perform "{action}" on locked node "{node_id}".', node_id=node_id, goal_id=gid))
        return {"valid": False, "issues": issues}

    is_parent = kind in {"main_goal", "milestone"}

    if action == "start":
        if is_parent:
            issues.append(make_issue("INVALID_TRANSITION", f'Parent {kind} "{node_id}" status is derived from its children and cannot be started directly.', node_id=node_id, goal_id=gid))
        elif status not in {"available", "rejected"}:
            issues.append(make_issue("INVALID_TRANSITION", f'Cannot start node "{node_id}" from status "{status}".', node_id=node_id, goal_id=gid))
    elif action == "submit":
        if not req_approval:
            issues.append(make_issue("INVALID_TRANSITION", f'Node "{node_id}" does not require approval and cannot be submitted.', node_id=node_id, goal_id=gid))
        elif is_parent:
            req_children = [
                n for n in graph["nodes"].values()
                if isinstance(n, dict) and n.get("parentId") == node_id and n.get("isRequired") is True
            ]
            all_complete = len(req_children) > 0 and all(c.get("status") == "completed" for c in req_children)
            if not all_complete or status != "rejected":
                issues.append(make_issue("INVALID_TRANSITION", f'Parent "{node_id}" can only be manually resubmitted from "rejected" once all required children are completed.', node_id=node_id, goal_id=gid))
        elif status not in {"in_progress", "rejected"}:
            issues.append(make_issue("INVALID_TRANSITION", f'Cannot submit node "{node_id}" from status "{status}".', node_id=node_id, goal_id=gid))
    elif action == "approve":
        if not req_approval or status != "submitted":
            issues.append(make_issue("INVALID_TRANSITION", f'Node "{node_id}" can only be approved from status "submitted" when requiresApproval is true.', node_id=node_id, goal_id=gid))
    elif action == "reject":
        if not req_approval or status != "submitted":
            issues.append(make_issue("INVALID_TRANSITION", f'Node "{node_id}" can only be rejected from status "submitted" when requiresApproval is true.', node_id=node_id, goal_id=gid))
    elif action == "complete":
        if is_parent:
            if not req_approval:
                issues.append(make_issue("INVALID_TRANSITION", f'Parent "{node_id}" without approval requirements completes automatically when required children complete.', node_id=node_id, goal_id=gid))
            elif status != "approved":
                issues.append(make_issue("UNAPPROVED_COMPLETION", f'Approval-gated parent "{node_id}" must be approved before completing (current status: "{status}").', node_id=node_id, goal_id=gid))
        elif req_approval:
            if status != "approved":
                issues.append(make_issue("UNAPPROVED_COMPLETION", f'Node "{node_id}" requires approval before completing (current status: "{status}").', node_id=node_id, goal_id=gid))
        elif status != "in_progress":
            issues.append(make_issue("INVALID_TRANSITION", f'Cannot complete node "{node_id}" from status "{status}"; start execution first.', node_id=node_id, goal_id=gid))
    elif action == "reopen":
        if is_parent:
            issues.append(make_issue("INVALID_TRANSITION", f'Parent "{node_id}" status is derived from its children.', node_id=node_id, goal_id=gid))
        elif status == "available":
            issues.append(make_issue("INVALID_TRANSITION", f'Node "{node_id}" is already available.', node_id=node_id, goal_id=gid))
    else:
        issues.append(make_issue("INVALID_TRANSITION", f'Unknown action "{action}".', node_id=node_id, goal_id=gid))

    return {"valid": len(issues) == 0, "issues": issues}
