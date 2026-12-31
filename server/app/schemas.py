from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class DevLoginRequest(BaseModel):
    name: str = Field(default="Sam", min_length=1, max_length=120)
    email: str = Field(default="dev@orbit.local", min_length=3, max_length=255)


class RegisterRequest(BaseModel):
    name: str = Field(default="", max_length=120)
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9._-]+$")
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class DashboardWidgetConfig(BaseModel):
    id: Literal[
        "year_progress",
        "today_focus",
        "targets_overview",
        "financial_overview",
        "upcoming_events",
        "quick_thoughts",
        "activity_heatmap",
    ]
    label: str
    visible: bool
    order: int = Field(ge=0, le=20)


class NotificationPrefs(BaseModel):
    pendingTransactions: bool = True
    targetDeadlines: bool = True
    habitReminders: bool = True
    opportunityDeadlines: bool = True
    budgetWarnings: bool = True
    dailyReflection: bool = True
    weeklyReview: bool = True
    quietHoursStart: str | None = "23:00"
    quietHoursEnd: str | None = "07:00"


class UpdateSettingsRequest(BaseModel):
    theme: Literal["dark", "light", "system"] | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    activeYear: int | None = Field(default=None, ge=2024, le=2100)
    monthlyBudgetPaise: int | None = Field(default=None, ge=0, le=1_000_000_000)
    budgetAlertThresholdPct: int | None = Field(default=None, ge=1, le=100)
    hideFinancialsOnLockScreen: bool | None = None
    showYearDotGrid: bool | None = None
    dashboardLayout: list[DashboardWidgetConfig] | None = None
    notificationPrefs: NotificationPrefs | None = None


class CreatePriorityRequest(BaseModel):
    title: str = Field(min_length=1, max_length=140)
    date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    targetId: str | None = None


class UpdatePriorityRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=140)
    completed: bool | None = None
    position: int | None = Field(default=None, ge=0, le=10)
    targetId: str | None = None


class CreateTargetRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    category: str = Field(default="Personal Development", min_length=1, max_length=60)
    targetType: Literal["numerical", "milestone", "binary", "habit"] = "numerical"
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    targetValue: float = Field(default=100.0, ge=0)
    currentValue: float = Field(default=0.0, ge=0)
    unit: str | None = Field(default=None, max_length=32)
    deadline: str | None = None
    color: str = Field(default="#8B5CF6", max_length=24)
    icon: str = Field(default="target", max_length=40)


class UpdateTargetRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, min_length=1, max_length=60)
    status: Literal["active", "completed", "paused", "archived"] | None = None
    priority: Literal["low", "medium", "high", "critical"] | None = None
    targetValue: float | None = Field(default=None, ge=0)
    currentValue: float | None = Field(default=None, ge=0)
    unit: str | None = Field(default=None, max_length=32)
    deadline: str | None = None


class CreateTransactionRequest(BaseModel):
    type: Literal["expense", "income", "transfer", "refund"] = "expense"
    amountPaise: int = Field(gt=0)
    merchant: str = Field(min_length=1, max_length=120)
    category: str = Field(default="Other", min_length=1, max_length=60)
    paymentMethod: Literal["upi", "cash", "debit_card", "credit_card", "net_banking", "other"] = "upi"
    occurredAt: str | None = None
    notes: str | None = Field(default=None, max_length=500)
    reference: str | None = Field(default=None, max_length=80)


class UpdateTransactionRequest(BaseModel):
    type: Literal["expense", "income", "transfer", "refund"] | None = None
    amountPaise: int | None = Field(default=None, gt=0)
    merchant: str | None = Field(default=None, min_length=1, max_length=120)
    category: str | None = Field(default=None, min_length=1, max_length=60)
    paymentMethod: Literal["upi", "cash", "debit_card", "credit_card", "net_banking", "other"] | None = None
    occurredAt: str | None = None
    notes: str | None = Field(default=None, max_length=500)


class CreateEventRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    organization: str | None = Field(default=None, max_length=120)
    category: str = Field(default="Open-source programs", min_length=1, max_length=60)
    applicationDeadline: str | None = None
    eventStartDate: str | None = None
    status: Literal[
        "interested",
        "preparing",
        "applied",
        "shortlisted",
        "selected",
        "rejected",
        "completed",
        "missed",
    ] = "interested"
    isTentative: bool = False
    officialUrl: str | None = None
    notes: str | None = Field(default=None, max_length=2000)


class UpdateEventRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    organization: str | None = Field(default=None, max_length=120)
    category: str | None = Field(default=None, min_length=1, max_length=60)
    applicationDeadline: str | None = None
    eventStartDate: str | None = None
    status: Literal[
        "interested",
        "preparing",
        "applied",
        "shortlisted",
        "selected",
        "rejected",
        "completed",
        "missed",
    ] | None = None
    isTentative: bool | None = None
    officialUrl: str | None = None
    notes: str | None = Field(default=None, max_length=2000)


class CreateThoughtRequest(BaseModel):
    title: str | None = Field(default=None, max_length=160)
    content: str = Field(min_length=1, max_length=50_000)
    type: Literal[
        "journal",
        "opinion",
        "idea",
        "learning",
        "reflection",
        "gratitude",
        "quick_note",
    ] = "quick_note"
    mood: str | None = Field(default=None, max_length=32)


class UpdateThoughtRequest(BaseModel):
    title: str | None = Field(default=None, max_length=160)
    content: str | None = Field(default=None, min_length=1, max_length=50_000)
    type: Literal[
        "journal",
        "opinion",
        "idea",
        "learning",
        "reflection",
        "gratitude",
        "quick_note",
    ] | None = None
    isPinned: bool | None = None
    isFavorite: bool | None = None


class CreateLoanRequest(BaseModel):
    direction: Literal["lent", "borrowed"]
    personName: str = Field(min_length=1, max_length=120)
    amountPaise: int = Field(gt=0)
    reason: str | None = Field(default=None, max_length=300)
    dueDate: str | None = None


class UpdateLoanRequest(BaseModel):
    direction: Literal["lent", "borrowed"] | None = None
    personName: str | None = Field(default=None, min_length=1, max_length=120)
    amountPaise: int | None = Field(default=None, gt=0)
    reason: str | None = Field(default=None, max_length=300)
    dueDate: str | None = None
    status: Literal["open", "settled"] | None = None


class SyncOperationItem(BaseModel):
    id: str
    entityType: Literal["priority", "thought", "target", "transaction", "event"]
    entityId: str
    operation: Literal["create", "update", "delete"]
    payload: dict[str, Any] = Field(default_factory=dict)
    clientTimestamp: str


class PushSyncBatchRequest(BaseModel):
    operations: list[SyncOperationItem] = Field(max_length=100)
