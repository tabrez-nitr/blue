from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import AuthContext, ensure_user_settings, require_auth
from app.models import (
    DailyPriority,
    Event,
    Notification,
    PendingTransaction,
    Target,
    Thought,
    Transaction,
    utc_now_iso,
)
from app.utils import (
    get_days_remaining,
    get_event_urgency,
    get_local_today,
    get_year_progress,
    past_n_days,
)

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/dashboard")
async def get_dashboard(
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    user_id = auth.user.id
    user_settings = await ensure_user_settings(db, user_id)
    tz = user_settings.timezone
    active_year = user_settings.active_year
    monthly_budget = user_settings.monthly_budget_paise

    now = datetime.now(timezone.utc)
    today = get_local_today(tz, now)
    today_iso = today.isoformat()
    month_prefix = today_iso[:7]
    year_progress = get_year_progress(active_year, tz, now)

    # 1. Today's priorities
    prio_res = await db.execute(
        select(DailyPriority)
        .where(DailyPriority.user_id == user_id, DailyPriority.date == today_iso)
        .order_by(asc(DailyPriority.position), asc(DailyPriority.created_at))
    )
    priority_rows = prio_res.scalars().all()

    # 2. Targets
    target_res = await db.execute(
        select(Target).where(Target.user_id == user_id, Target.deleted_at.is_(None))
    )
    target_rows = target_res.scalars().all()
    target_map = {t.id: t.title for t in target_rows}
    active_targets = [t for t in target_rows if t.status == "active"]
    completed_targets = [t for t in target_rows if t.status == "completed"]

    def to_target_summary(t: Target) -> dict:
        pct = min(100, round((t.current_value / t.target_value) * 100)) if t.target_value > 0 else 0
        return {
            "id": t.id,
            "title": t.title,
            "category": t.category,
            "targetType": t.target_type,
            "priority": t.priority,
            "status": t.status,
            "currentValue": t.current_value,
            "targetValue": t.target_value,
            "unit": t.unit,
            "progressPct": pct,
            "deadline": t.deadline,
            "color": t.color,
            "icon": t.icon,
        }

    overall_pct = (
        round(sum(to_target_summary(t)["progressPct"] for t in active_targets) / len(active_targets))
        if active_targets
        else 0
    )
    upcoming_target_deadlines = [
        to_target_summary(t)
        for t in sorted([t for t in active_targets if t.deadline], key=lambda x: x.deadline or "")[:4]
    ]

    # 3. Finance (approved current-month transactions only; transfers excluded)
    tx_res = await db.execute(
        select(Transaction).where(
            Transaction.user_id == user_id,
            Transaction.approval_status == "approved",
            Transaction.deleted_at.is_(None),
            Transaction.occurred_at >= f"{month_prefix}-01T00:00:00Z",
        )
    )
    tx_rows = tx_res.scalars().all()
    monthly_expenses = 0
    monthly_income = 0
    daily_totals: dict[str, int] = {}

    for tx in tx_rows:
        day_key = tx.occurred_at[:10]
        if tx.type == "expense":
            monthly_expenses += tx.amount_paise
            daily_totals[day_key] = daily_totals.get(day_key, 0) + tx.amount_paise
        elif tx.type == "refund":
            monthly_expenses = max(0, monthly_expenses - tx.amount_paise)
            daily_totals[day_key] = max(0, daily_totals.get(day_key, 0) - tx.amount_paise)
        elif tx.type == "income":
            monthly_income += tx.amount_paise

    spending_trend = [
        {
            "date": d.isoformat(),
            "label": d.strftime("%d %b"),
            "amountPaise": daily_totals.get(d.isoformat(), 0),
        }
        for d in past_n_days(14, tz, now)
    ]

    pending_res = await db.execute(
        select(PendingTransaction.id).where(
            PendingTransaction.user_id == user_id, PendingTransaction.status == "pending"
        )
    )
    pending_count = len(pending_res.all())
    month_label = now.astimezone(ZoneInfo(tz)).strftime("%B %Y")

    # 4. Upcoming events (next 5)
    ev_res = await db.execute(
        select(Event).where(Event.user_id == user_id, Event.deleted_at.is_(None))
    )
    events = []
    for ev in ev_res.scalars().all():
        if ev.status in ("rejected", "missed", "completed"):
            continue
        target_date = ev.application_deadline or ev.event_start_date
        days_left = get_days_remaining(target_date, tz, now)
        events.append(
            {
                "id": ev.id,
                "title": ev.title,
                "organization": ev.organization,
                "category": ev.category,
                "applicationDeadline": ev.application_deadline,
                "eventStartDate": ev.event_start_date,
                "status": ev.status,
                "isTentative": ev.is_tentative,
                "daysRemaining": days_left,
                "urgency": get_event_urgency(days_left),
            }
        )
    events.sort(key=lambda e: (e["daysRemaining"] is None, e["daysRemaining"] or 999999))
    upcoming_events = events[:5]

    # 5. Recent thoughts
    th_res = await db.execute(
        select(Thought)
        .where(Thought.user_id == user_id, Thought.is_archived.is_(False), Thought.deleted_at.is_(None))
        .order_by(desc(Thought.created_at))
        .limit(5)
    )
    recent_thoughts = [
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
        for th in th_res.scalars().all()
    ]

    # 6. Activity Heatmap (16 weeks = 112 days)
    counts: dict[str, int] = {}
    all_done_prio = await db.execute(
        select(DailyPriority.date).where(DailyPriority.user_id == user_id, DailyPriority.completed.is_(True))
    )
    for (d_str,) in all_done_prio.all():
        counts[d_str[:10]] = counts.get(d_str[:10], 0) + 1

    all_th_dates = await db.execute(
        select(Thought.created_at).where(Thought.user_id == user_id, Thought.deleted_at.is_(None))
    )
    for (c_at,) in all_th_dates.all():
        counts[c_at[:10]] = counts.get(c_at[:10], 0) + 1

    heatmap = []
    for d in past_n_days(112, tz, now):
        k = d.isoformat()
        cnt = counts.get(k, 0)
        lvl = 0 if cnt == 0 else 1 if cnt == 1 else 2 if cnt <= 3 else 3 if cnt <= 5 else 4
        heatmap.append({"date": k, "count": cnt, "level": lvl})

    # 7. Unread notifications
    notif_res = await db.execute(
        select(Notification.id).where(Notification.user_id == user_id, Notification.is_read.is_(False))
    )
    unread_count = len(notif_res.all())

    return {
        "ok": True,
        "data": {
            "yearProgress": year_progress,
            "priorities": [
                {
                    "id": p.id,
                    "date": p.date,
                    "title": p.title,
                    "completed": p.completed,
                    "position": p.position,
                    "targetId": p.target_id,
                    "targetTitle": target_map.get(p.target_id) if p.target_id else None,
                    "createdAt": p.created_at,
                    "updatedAt": p.updated_at,
                }
                for p in priority_rows
            ],
            "targets": {
                "activeCount": len(active_targets),
                "completedCount": len(completed_targets),
                "overallProgressPct": overall_pct,
                "upcomingDeadlines": upcoming_target_deadlines,
            },
            "finance": {
                "monthLabel": month_label,
                "monthlyExpensesPaise": monthly_expenses,
                "monthlyIncomePaise": monthly_income,
                "savingsPaise": monthly_income - monthly_expenses,
                "monthlyBudgetPaise": monthly_budget,
                "remainingBudgetPaise": monthly_budget - monthly_expenses,
                "pendingCount": pending_count,
                "spendingTrend": spending_trend,
            },
            "upcomingEvents": upcoming_events,
            "recentThoughts": recent_thoughts,
            "activityHeatmap": heatmap,
            "unreadNotifications": unread_count,
            "syncedAt": utc_now_iso(),
        },
    }
