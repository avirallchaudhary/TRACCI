from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

GoalNodeStatus = Literal[
    "locked",
    "available",
    "in_progress",
    "submitted",
    "approved",
    "rejected",
    "completed",
]
GoalNodeKind = Literal["main_goal", "milestone", "task"]
GoalPriority = Literal["low", "medium", "high", "critical"]
EngineAction = Literal["start", "submit", "approve", "reject", "complete", "reopen"]


class GoalNode(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    id: str
    goal_id: str = Field(alias="goalId")
    parent_id: str | None = Field(alias="parentId")
    kind: GoalNodeKind
    title: str
    description: str | None = None
    priority: GoalPriority | None = None
    deadline: str | None = None
    order: int | float
    status: GoalNodeStatus
    prerequisite_ids: list[str] = Field(default_factory=list, alias="prerequisiteIds")
    requires_approval: bool = Field(default=False, alias="requiresApproval")
    is_required: bool = Field(default=True, alias="isRequired")
    progress: float = 0.0
    rejection_reason: str | None = Field(default=None, alias="rejectionReason")
    rejection_history: list[str] | None = Field(default=None, alias="rejectionHistory")
    # V1 authorization metadata for restricted reviewer approvals
    restricted_approval: bool = Field(default=False, alias="restrictedApproval")
    reviewer_user_id: str | None = Field(default=None, alias="reviewerUserId")
    submitted_by_user_id: str | None = Field(default=None, alias="submittedByUserId")


class GoalGraph(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    main_goal_ids: list[str] = Field(alias="mainGoalIds")
    nodes: dict[str, GoalNode]


class ValidationIssueModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    code: str
    severity: Literal["error", "warning"] = "error"
    message: str
    node_id: str | None = Field(default=None, alias="nodeId")
    goal_id: str | None = Field(default=None, alias="goalId")
    cycle_path: list[str] | None = Field(default=None, alias="cyclePath")


class EngineErrorModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    code: str
    message: str
    node_id: str | None = Field(default=None, alias="nodeId")


class EngineResult:
    def __init__(
        self,
        *,
        ok: bool,
        graph: dict[str, Any] | None = None,
        error: dict[str, Any] | None = None,
        issues: list[dict[str, Any]] | None = None,
    ) -> None:
        self.ok = ok
        self.graph = graph
        self.error = error
        self.issues = issues


class DeleteNodeOptions(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    cascade_descendants: bool = Field(default=False, alias="cascadeDescendants")
    detach_dependents: bool = Field(default=False, alias="detachDependents")


class UpdateNodePatch(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    title: Any = None
    description: Any = None
    priority: Any = None
    deadline: Any = None
    order: Any = None
    is_required: Any = Field(default=None, alias="isRequired")
    requires_approval: Any = Field(default=None, alias="requiresApproval")
    restricted_approval: Any = Field(default=None, alias="restrictedApproval")
    reviewer_user_id: Any = Field(default=None, alias="reviewerUserId")
