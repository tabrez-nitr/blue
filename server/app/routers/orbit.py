from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import asc, delete, desc, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import AuthContext, ensure_user_settings, require_auth
from app.models import (
    DailyPriority,
    Event,
    Loan,
    Notification,
    SyncOperation,
    Target,
    Thought,
    Transaction,
    UserSettings,
    new_uuid,
    utc_now_iso,
)
from app.schemas import (
    CreateEventRequest,
    CreateLoanRequest,
    CreatePriorityRequest,
    CreateTargetRequest,
    CreateThoughtRequest,
    CreateTransactionRequest,
    PushSyncBatchRequest,
    UpdateEventRequest,
    UpdateLoanRequest,
    UpdatePriorityRequest,
    UpdateSettingsRequest,
    UpdateTargetRequest,
    UpdateThoughtRequest,
    UpdateTransactionRequest,
)
from app.utils import (
    DEFAULT_DASHBOARD_LAYOUT,
    DEFAULT_NOTIFICATION_PREFS,
    count_words,
    get_local_today,
)

router = APIRouter(prefix="/api", tags=["orbit"])


def _settings_to_dto(row: UserSettings) -> dict:
    try:
        layout = json.loads(row.dashboard_layout_json)
    except Exception:
        layout = DEFAULT_DASHBOARD_LAYOUT
    try:
        notif_prefs = {**DEFAULT_NOTIFICATION_PREFS, **json.loads(row.notification_prefs_json)}
    except Exception:
        notif_prefs = DEFAULT_NOTIFICATION_PREFS
    return {
        "theme": row.theme,
        "currency": row.currency,
        "timezone": row.timezone,
        "activeYear": row.active_year,
        "monthlyBudgetPaise": row.monthly_budget_paise,
        "budgetAlertThresholdPct": row.budget_alert_threshold_pct,
        "hideFinancialsOnLockScreen": row.hide_financials_on_lock_screen,
        "showYearDotGrid": row.show_year_dot_grid,
        "dashboardLayout": layout,
        "notificationPrefs": notif_prefs,
    }


@router.get("/settings")
async def get_settings(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    row = await ensure_user_settings(db, auth.user.id)
    return {"ok": True, "data": _settings_to_dto(row)}


@router.patch("/settings")
async def update_settings(
    payload: UpdateSettingsRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    row = await ensure_user_settings(db, auth.user.id)
    if payload.theme is not None:
        row.theme = payload.theme
    if payload.currency is not None:
        row.currency = payload.currency
    if payload.timezone is not None:
        row.timezone = payload.timezone
    if payload.activeYear is not None:
        row.active_year = payload.activeYear
    if payload.monthlyBudgetPaise is not None:
        row.monthly_budget_paise = payload.monthlyBudgetPaise
    if payload.budgetAlertThresholdPct is not None:
        row.budget_alert_threshold_pct = payload.budgetAlertThresholdPct
    if payload.hideFinancialsOnLockScreen is not None:
        row.hide_financials_on_lock_screen = payload.hideFinancialsOnLockScreen
    if payload.showYearDotGrid is not None:
        row.show_year_dot_grid = payload.showYearDotGrid
    if payload.dashboardLayout is not None:
        row.dashboard_layout_json = json.dumps([w.model_dump() for w in payload.dashboardLayout])
    if payload.notificationPrefs is not None:
        row.notification_prefs_json = json.dumps(payload.notificationPrefs.model_dump())
    row.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(row)
    return {"ok": True, "data": _settings_to_dto(row)}


# --- Priorities ---
@router.get("/priorities")
async def list_priorities(
    date: str | None = None,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    s = await ensure_user_settings(db, auth.user.id)
    d = date or get_local_today(s.timezone).isoformat()
    res = await db.execute(
        select(DailyPriority)
        .where(DailyPriority.user_id == auth.user.id, DailyPriority.date == d)
        .order_by(asc(DailyPriority.position), asc(DailyPriority.created_at))
    )
    rows = res.scalars().all()
    return {
        "ok": True,
        "data": [
            {
                "id": p.id,
                "date": p.date,
                "title": p.title,
                "completed": p.completed,
                "position": p.position,
                "targetId": p.target_id,
                "createdAt": p.created_at,
                "updatedAt": p.updated_at,
            }
            for p in rows
        ],
    }


@router.post("/priorities", status_code=status.HTTP_201_CREATED)
async def create_priority(
    payload: CreatePriorityRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    s = await ensure_user_settings(db, auth.user.id)
    d = payload.date or get_local_today(s.timezone).isoformat()
    existing = await db.execute(
        select(DailyPriority.id).where(DailyPriority.user_id == auth.user.id, DailyPriority.date == d)
    )
    count = len(existing.all())
    if count >= 3:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "MAX_PRIORITIES_REACHED",
                "message": "Today's Focus is intentionally limited to 3 priorities.",
            },
        )
    now = utc_now_iso()
    row = DailyPriority(
        id=new_uuid(),
        user_id=auth.user.id,
        date=d,
        title=payload.title.strip(),
        completed=False,
        position=count,
        target_id=payload.targetId,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return {
        "ok": True,
        "data": {
            "id": row.id,
            "date": row.date,
            "title": row.title,
            "completed": row.completed,
            "position": row.position,
            "targetId": row.target_id,
            "createdAt": row.created_at,
            "updatedAt": row.updated_at,
        },
    }


@router.patch("/priorities/{priority_id}")
async def update_priority(
    priority_id: str,
    payload: UpdatePriorityRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(DailyPriority).where(DailyPriority.id == priority_id, DailyPriority.user_id == auth.user.id)
    )
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Priority not found."})
    if payload.title is not None:
        row.title = payload.title.strip()
    if payload.completed is not None:
        row.completed = payload.completed
    if payload.position is not None:
        row.position = payload.position
    if payload.targetId is not None:
        row.target_id = payload.targetId
    row.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(row)
    return {
        "ok": True,
        "data": {
            "id": row.id,
            "date": row.date,
            "title": row.title,
            "completed": row.completed,
            "position": row.position,
            "targetId": row.target_id,
            "createdAt": row.created_at,
            "updatedAt": row.updated_at,
        },
    }


@router.delete("/priorities/{priority_id}")
async def delete_priority(
    priority_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(
        delete(DailyPriority).where(DailyPriority.id == priority_id, DailyPriority.user_id == auth.user.id)
    )
    await db.commit()
    return {"ok": True, "data": {"deleted": True}}


# --- Targets ---
@router.get("/targets")
async def list_targets(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Target)
        .where(Target.user_id == auth.user.id, Target.deleted_at.is_(None))
        .order_by(desc(Target.created_at))
    )
    return {
        "ok": True,
        "data": [
            {
                "id": t.id,
                "title": t.title,
                "description": t.description,
                "category": t.category,
                "targetType": t.target_type,
                "priority": t.priority,
                "status": t.status,
                "targetValue": t.target_value,
                "currentValue": t.current_value,
                "unit": t.unit,
                "deadline": t.deadline,
                "color": t.color,
                "icon": t.icon,
                "createdAt": t.created_at,
                "updatedAt": t.updated_at,
            }
            for t in res.scalars().all()
        ],
    }


@router.post("/targets", status_code=status.HTTP_201_CREATED)
async def create_target(
    payload: CreateTargetRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    now = utc_now_iso()
    t = Target(
        id=new_uuid(),
        user_id=auth.user.id,
        title=payload.title.strip(),
        description=payload.description,
        category=payload.category,
        target_type=payload.targetType,
        priority=payload.priority,
        status="active",
        target_value=payload.targetValue,
        current_value=payload.currentValue,
        unit=payload.unit,
        deadline=payload.deadline,
        color=payload.color,
        icon=payload.icon,
        created_at=now,
        updated_at=now,
    )
    db.add(t)
    await db.commit()
    await db.refresh(t)
    return {"ok": True, "data": {"id": t.id, "title": t.title, "category": t.category}}


@router.patch("/targets/{target_id}")
async def update_target(
    target_id: str,
    payload: UpdateTargetRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Target).where(Target.id == target_id, Target.user_id == auth.user.id, Target.deleted_at.is_(None))
    )
    t = res.scalar_one_or_none()
    if not t:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Target not found."})

    if payload.title is not None:
        t.title = payload.title.strip()
    if payload.description is not None:
        t.description = payload.description
    if payload.category is not None:
        t.category = payload.category
    if payload.priority is not None:
        t.priority = payload.priority
    if payload.targetValue is not None:
        t.target_value = payload.targetValue
    if payload.currentValue is not None:
        t.current_value = payload.currentValue
        if t.target_value > 0 and t.current_value >= t.target_value and payload.status is None:
            t.status = "completed"
            t.completed_at = t.completed_at or utc_now_iso()
    if payload.status is not None:
        t.status = payload.status
        if payload.status == "completed":
            t.completed_at = t.completed_at or utc_now_iso()
    if payload.unit is not None:
        t.unit = payload.unit.strip() or None
    if payload.deadline is not None:
        t.deadline = payload.deadline or None
    t.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(t)
    return {
        "ok": True,
        "data": {
            "id": t.id,
            "title": t.title,
            "category": t.category,
            "status": t.status,
            "currentValue": t.current_value,
            "targetValue": t.target_value,
            "unit": t.unit,
            "deadline": t.deadline,
        },
    }


@router.delete("/targets/{target_id}")
async def delete_target(
    target_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Target).where(Target.id == target_id, Target.user_id == auth.user.id))
    t = res.scalar_one_or_none()
    if not t:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Target not found."})
    t.deleted_at = utc_now_iso()
    await db.commit()
    return {"ok": True, "data": {"deleted": True}}


# --- Transactions ---
@router.get("/transactions")
async def list_transactions(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Transaction)
        .where(Transaction.user_id == auth.user.id, Transaction.deleted_at.is_(None))
        .order_by(desc(Transaction.occurred_at))
        .limit(100)
    )
    return {
        "ok": True,
        "data": [
            {
                "id": tx.id,
                "type": tx.type,
                "amountPaise": tx.amount_paise,
                "merchant": tx.merchant,
                "category": tx.category,
                "paymentMethod": tx.payment_method,
                "reference": tx.reference,
                "notes": tx.notes,
                "source": tx.source,
                "approvalStatus": tx.approval_status,
                "occurredAt": tx.occurred_at,
                "createdAt": tx.created_at,
            }
            for tx in res.scalars().all()
        ],
    }


@router.post("/transactions", status_code=status.HTTP_201_CREATED)
async def create_transaction(
    payload: CreateTransactionRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    now = utc_now_iso()
    tx = Transaction(
        id=new_uuid(),
        user_id=auth.user.id,
        type=payload.type,
        amount_paise=payload.amountPaise,
        merchant=payload.merchant.strip(),
        category=payload.category,
        payment_method=payload.paymentMethod,
        reference=payload.reference,
        notes=payload.notes,
        source="manual",
        approval_status="approved",
        occurred_at=payload.occurredAt or now,
        created_at=now,
        updated_at=now,
    )
    db.add(tx)
    await db.commit()
    await db.refresh(tx)
    return {"ok": True, "data": {"id": tx.id, "amountPaise": tx.amount_paise, "merchant": tx.merchant}}


@router.patch("/transactions/{tx_id}")
async def update_transaction(
    tx_id: str,
    payload: UpdateTransactionRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Transaction).where(Transaction.id == tx_id, Transaction.user_id == auth.user.id, Transaction.deleted_at.is_(None))
    )
    tx = res.scalar_one_or_none()
    if not tx:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})

    if payload.type is not None:
        tx.type = payload.type
    if payload.amountPaise is not None:
        tx.amount_paise = payload.amountPaise
    if payload.merchant is not None:
        tx.merchant = payload.merchant.strip()
    if payload.category is not None:
        tx.category = payload.category
    if payload.paymentMethod is not None:
        tx.payment_method = payload.paymentMethod
    if payload.occurredAt is not None:
        tx.occurred_at = payload.occurredAt
    if payload.notes is not None:
        tx.notes = payload.notes.strip() or None
    tx.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(tx)
    return {
        "ok": True,
        "data": {
            "id": tx.id,
            "type": tx.type,
            "amountPaise": tx.amount_paise,
            "merchant": tx.merchant,
            "category": tx.category,
            "paymentMethod": tx.payment_method,
        },
    }


@router.delete("/transactions/{tx_id}")
async def delete_transaction(
    tx_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Transaction).where(Transaction.id == tx_id, Transaction.user_id == auth.user.id))
    tx = res.scalar_one_or_none()
    if not tx:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})
    tx.deleted_at = utc_now_iso()
    await db.commit()
    return {"ok": True, "data": {"deleted": True}}


# --- Events ---
DEFAULT_2027_TIMELINE = [
    {
        "title": "LFX Mentorship — Spring 2027",
        "organization": "Linux Foundation",
        "category": "LFX Mentorship",
        "application_deadline": "2027-02-09",
        "event_start_date": "2027-03-01",
        "official_url": "https://mentorship.lfx.linuxfoundation.org/",
        "status": "interested",
        "is_tentative": True,
        "notes": "Typical spring term applications close in early February. Verify exact CNCF/LF project dates once published.",
    },
    {
        "title": "Outreachy — May 2027 Cohort",
        "organization": "Software Freedom Conservancy",
        "category": "Outreachy",
        "application_deadline": "2027-02-06",
        "event_start_date": "2027-05-24",
        "official_url": "https://www.outreachy.org/",
        "status": "interested",
        "is_tentative": True,
        "notes": "Initial application typically opens in January and closes early February.",
    },
    {
        "title": "Google Summer of Code 2027 — Organizations Announced",
        "organization": "Google Open Source",
        "category": "Google Summer of Code",
        "application_deadline": "2027-02-27",
        "event_start_date": "2027-02-27",
        "official_url": "https://summerofcode.withgoogle.com/",
        "status": "preparing",
        "is_tentative": True,
        "notes": "Start researching organizations, exploring repos, and making beginner-friendly contributions.",
    },
    {
        "title": "Google Summer of Code 2027 — Proposal Deadline",
        "organization": "Google Open Source",
        "category": "Google Summer of Code",
        "application_deadline": "2027-04-06",
        "event_start_date": "2027-03-16",
        "official_url": "https://summerofcode.withgoogle.com/",
        "status": "preparing",
        "is_tentative": True,
        "notes": "Submit final proposal draft early for mentor feedback before the deadline.",
    },
    {
        "title": "LFX Mentorship — Summer 2027",
        "organization": "Linux Foundation",
        "category": "LFX Mentorship",
        "application_deadline": "2027-05-11",
        "event_start_date": "2027-06-01",
        "official_url": "https://mentorship.lfx.linuxfoundation.org/",
        "status": "interested",
        "is_tentative": True,
        "notes": "Summer term typically runs June–August. Verify official dates on LFX portal.",
    },
    {
        "title": "MLH Fellowship — Summer 2027",
        "organization": "Major League Hacking",
        "category": "Major League Hacking",
        "application_deadline": "2027-04-30",
        "event_start_date": "2027-06-02",
        "official_url": "https://fellowship.mlh.io/",
        "status": "interested",
        "is_tentative": True,
        "notes": "Rolling admissions — apply earlier for better track availability.",
    },
    {
        "title": "LFX Mentorship — Fall 2027",
        "organization": "Linux Foundation",
        "category": "LFX Mentorship",
        "application_deadline": "2027-08-10",
        "event_start_date": "2027-09-01",
        "official_url": "https://mentorship.lfx.linuxfoundation.org/",
        "status": "interested",
        "is_tentative": True,
        "notes": "Fall term typically runs September–November.",
    },
    {
        "title": "Smart India Hackathon 2027 — Internal & Idea Submission",
        "organization": "Ministry of Education Innovation Cell",
        "category": "Smart India Hackathon",
        "application_deadline": "2027-09-15",
        "event_start_date": "2027-12-01",
        "official_url": "https://www.sih.gov.in/",
        "status": "interested",
        "is_tentative": True,
        "notes": "College internal hackathons usually happen August–September.",
    },
    {
        "title": "Outreachy — Dec 2027 Cohort",
        "organization": "Software Freedom Conservancy",
        "category": "Outreachy",
        "application_deadline": "2027-08-29",
        "event_start_date": "2027-12-06",
        "official_url": "https://www.outreachy.org/",
        "status": "interested",
        "is_tentative": True,
        "notes": "Winter cohort initial application usually opens in August.",
    },
    {
        "title": "Hacktoberfest 2027",
        "organization": "DigitalOcean",
        "category": "Open-source programs",
        "application_deadline": "2027-10-31",
        "event_start_date": "2027-10-01",
        "official_url": "https://hacktoberfest.com/",
        "status": "interested",
        "is_tentative": True,
        "notes": "Annual October open-source contribution month.",
    },
]


def _serialize_event(ev: Event) -> dict:
    return {
        "id": ev.id,
        "title": ev.title,
        "organization": ev.organization,
        "category": ev.category,
        "applicationDeadline": ev.application_deadline,
        "eventStartDate": ev.event_start_date,
        "status": ev.status,
        "isTentative": ev.is_tentative,
        "officialUrl": ev.official_url,
        "notes": ev.notes,
        "createdAt": ev.created_at,
    }


@router.get("/events")
async def list_events(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Event)
        .where(Event.user_id == auth.user.id, Event.deleted_at.is_(None))
        .order_by(asc(Event.application_deadline), asc(Event.event_start_date))
    )
    return {"ok": True, "data": [_serialize_event(ev) for ev in res.scalars().all()]}


@router.post("/events/seed-2027", status_code=status.HTTP_201_CREATED)
async def seed_2027_events(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Event.title).where(Event.user_id == auth.user.id, Event.deleted_at.is_(None))
    )
    existing_titles = {row[0].strip().lower() for row in res.all()}
    now = utc_now_iso()
    added = 0

    for item in DEFAULT_2027_TIMELINE:
        if item["title"].strip().lower() in existing_titles:
            continue
        db.add(
            Event(
                id=new_uuid(),
                user_id=auth.user.id,
                title=item["title"],
                organization=item["organization"],
                category=item["category"],
                application_deadline=item["application_deadline"],
                event_start_date=item["event_start_date"],
                official_url=item["official_url"],
                status=item["status"],
                is_tentative=item["is_tentative"],
                notes=item["notes"],
                created_at=now,
                updated_at=now,
            )
        )
        added += 1

    await db.commit()
    return {"ok": True, "data": {"added": added}}


@router.post("/events", status_code=status.HTTP_201_CREATED)
async def create_event(
    payload: CreateEventRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    now = utc_now_iso()
    ev = Event(
        id=new_uuid(),
        user_id=auth.user.id,
        title=payload.title.strip(),
        organization=payload.organization,
        category=payload.category,
        application_deadline=payload.applicationDeadline,
        event_start_date=payload.eventStartDate,
        status=payload.status,
        is_tentative=payload.isTentative,
        official_url=payload.officialUrl,
        notes=payload.notes,
        created_at=now,
        updated_at=now,
    )
    db.add(ev)
    await db.commit()
    await db.refresh(ev)
    return {"ok": True, "data": _serialize_event(ev)}


@router.patch("/events/{event_id}")
async def update_event(
    event_id: str,
    payload: UpdateEventRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Event).where(Event.id == event_id, Event.user_id == auth.user.id, Event.deleted_at.is_(None))
    )
    ev = res.scalar_one_or_none()
    if not ev:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Event not found."})

    if payload.title is not None:
        ev.title = payload.title.strip()
    if payload.organization is not None:
        ev.organization = payload.organization.strip() or None
    if payload.category is not None:
        ev.category = payload.category
    if payload.applicationDeadline is not None:
        ev.application_deadline = payload.applicationDeadline or None
    if payload.eventStartDate is not None:
        ev.event_start_date = payload.eventStartDate or None
    if payload.status is not None:
        ev.status = payload.status
    if payload.isTentative is not None:
        ev.is_tentative = payload.isTentative
    if payload.officialUrl is not None:
        ev.official_url = payload.officialUrl.strip() or None
    if payload.notes is not None:
        ev.notes = payload.notes.strip() or None
    ev.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(ev)
    return {"ok": True, "data": _serialize_event(ev)}


@router.delete("/events/{event_id}")
async def delete_event(
    event_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Event).where(Event.id == event_id, Event.user_id == auth.user.id))
    ev = res.scalar_one_or_none()
    if not ev:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Event not found."})
    ev.deleted_at = utc_now_iso()
    await db.commit()
    return {"ok": True, "data": {"deleted": True}}


# --- Thoughts ---
@router.get("/thoughts")
async def list_thoughts(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Thought)
        .where(Thought.user_id == auth.user.id, Thought.deleted_at.is_(None))
        .order_by(desc(Thought.is_pinned), desc(Thought.created_at))
        .limit(100)
    )
    return {
        "ok": True,
        "data": [
            {
                "id": th.id,
                "title": th.title,
                "content": th.content,
                "type": th.type,
                "mood": th.mood,
                "wordCount": th.word_count,
                "isPinned": th.is_pinned,
                "isFavorite": th.is_favorite,
                "createdAt": th.created_at,
                "updatedAt": th.updated_at,
            }
            for th in res.scalars().all()
        ],
    }


@router.post("/thoughts", status_code=status.HTTP_201_CREATED)
async def create_thought(
    payload: CreateThoughtRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    now = utc_now_iso()
    th = Thought(
        id=new_uuid(),
        user_id=auth.user.id,
        title=payload.title,
        content=payload.content.strip(),
        type=payload.type,
        mood=payload.mood,
        word_count=count_words(payload.content),
        created_at=now,
        updated_at=now,
    )
    db.add(th)
    await db.commit()
    await db.refresh(th)
    return {"ok": True, "data": {"id": th.id, "wordCount": th.word_count}}


@router.patch("/thoughts/{thought_id}")
async def update_thought(
    thought_id: str,
    payload: UpdateThoughtRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Thought).where(Thought.id == thought_id, Thought.user_id == auth.user.id, Thought.deleted_at.is_(None))
    )
    th = res.scalar_one_or_none()
    if not th:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Thought not found."})

    if payload.title is not None:
        th.title = payload.title.strip() or None
    if payload.content is not None:
        th.content = payload.content.strip()
        th.word_count = count_words(th.content)
    if payload.type is not None:
        th.type = payload.type
    if payload.isPinned is not None:
        th.is_pinned = payload.isPinned
    if payload.isFavorite is not None:
        th.is_favorite = payload.isFavorite
    th.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(th)
    return {
        "ok": True,
        "data": {
            "id": th.id,
            "content": th.content,
            "type": th.type,
            "isPinned": th.is_pinned,
            "wordCount": th.word_count,
        },
    }


@router.delete("/thoughts/{thought_id}")
async def delete_thought(
    thought_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Thought).where(Thought.id == thought_id, Thought.user_id == auth.user.id))
    th = res.scalar_one_or_none()
    if not th:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Thought not found."})
    th.deleted_at = utc_now_iso()
    await db.commit()
    return {"ok": True, "data": {"deleted": True}}


# --- Notifications ---
@router.get("/notifications")
async def list_notifications(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Notification)
        .where(Notification.user_id == auth.user.id)
        .order_by(desc(Notification.created_at))
        .limit(50)
    )
    return {
        "ok": True,
        "data": [
            {
                "id": n.id,
                "category": n.category,
                "title": n.title,
                "body": n.body,
                "actionUrl": n.action_url,
                "isRead": n.is_read,
                "createdAt": n.created_at,
            }
            for n in res.scalars().all()
        ],
    }


@router.post("/notifications/{notif_id}/read")
async def mark_notification_read(
    notif_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(
        update(Notification)
        .where(Notification.id == notif_id, Notification.user_id == auth.user.id)
        .values(is_read=True)
    )
    await db.commit()
    return {"ok": True, "data": {"read": True}}


@router.post("/notifications/read-all")
async def mark_all_notifications_read(
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    await db.execute(
        update(Notification).where(Notification.user_id == auth.user.id).values(is_read=True)
    )
    await db.commit()
    return {"ok": True, "data": {"readAll": True}}


# --- Lending & Borrowing (Separate from Expenses) ---
def _serialize_loan(row: Loan) -> dict:
    return {
        "id": row.id,
        "direction": row.direction,
        "personName": row.person_name,
        "amountPaise": row.amount_paise,
        "reason": row.reason,
        "dueDate": row.due_date,
        "status": row.status,
        "settledAt": row.settled_at,
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
    }


@router.get("/loans")
async def list_loans(auth: AuthContext = Depends(require_auth), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Loan)
        .where(Loan.user_id == auth.user.id, Loan.deleted_at.is_(None))
        .order_by(asc(Loan.status), desc(Loan.created_at))
    )
    return {"ok": True, "data": [_serialize_loan(r) for r in res.scalars().all()]}


@router.post("/loans", status_code=status.HTTP_201_CREATED)
async def create_loan(
    payload: CreateLoanRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    now = utc_now_iso()
    row = Loan(
        id=new_uuid(),
        user_id=auth.user.id,
        direction=payload.direction,
        person_name=payload.personName.strip(),
        amount_paise=payload.amountPaise,
        reason=payload.reason.strip() if payload.reason else None,
        due_date=payload.dueDate or None,
        status="open",
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return {"ok": True, "data": _serialize_loan(row)}


@router.patch("/loans/{loan_id}")
async def update_loan(
    loan_id: str,
    payload: UpdateLoanRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Loan).where(Loan.id == loan_id, Loan.user_id == auth.user.id, Loan.deleted_at.is_(None))
    )
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Entry not found."})

    if payload.direction is not None:
        row.direction = payload.direction
    if payload.personName is not None:
        row.person_name = payload.personName.strip()
    if payload.amountPaise is not None:
        row.amount_paise = payload.amountPaise
    if payload.reason is not None:
        row.reason = payload.reason.strip() or None
    if payload.dueDate is not None:
        row.due_date = payload.dueDate or None
    if payload.status is not None:
        row.status = payload.status
        row.settled_at = utc_now_iso() if payload.status == "settled" else None
    row.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(row)
    return {"ok": True, "data": _serialize_loan(row)}


@router.delete("/loans/{loan_id}")
async def delete_loan(
    loan_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Loan).where(Loan.id == loan_id, Loan.user_id == auth.user.id))
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Entry not found."})
    row.deleted_at = utc_now_iso()
    await db.commit()
    return {"ok": True, "data": {"deleted": True}}


# --- Idempotent Offline Sync Push ---
@router.post("/sync/push")
async def push_sync_batch(
    payload: PushSyncBatchRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    applied: list[str] = []
    skipped: list[str] = []
    now = utc_now_iso()

    for op in payload.operations:
        existing = await db.execute(
            select(SyncOperation.id).where(
                SyncOperation.id == op.id, SyncOperation.user_id == auth.user.id
            )
        )
        if existing.first():
            skipped.append(op.id)
            continue
        db.add(
            SyncOperation(
                id=op.id,
                user_id=auth.user.id,
                entity_type=op.entityType,
                entity_id=op.entityId,
                operation=op.operation,
                status="applied",
                client_timestamp=op.clientTimestamp,
                applied_at=now,
            )
        )
        applied.append(op.id)

    await db.commit()
    return {"ok": True, "data": {"applied": applied, "skipped": skipped, "serverTime": now}}
