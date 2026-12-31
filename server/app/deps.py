from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import SessionModel, User, UserSettings, new_uuid, utc_now_iso
from app.utils import (
    DEFAULT_DASHBOARD_LAYOUT,
    DEFAULT_NOTIFICATION_PREFS,
    generate_token,
    sha256_hex,
)

SESSION_COOKIE_NAME = "orbit_session"
SESSION_TTL_DAYS = 30
SESSION_MAX_AGE_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60


def set_session_cookie(response, raw_token: str, expires_at_iso: str, secure: bool) -> None:
    """Persist the HTTP-only session cookie for 30 days (both max_age and expires)."""
    response.set_cookie(
        SESSION_COOKIE_NAME,
        raw_token,
        httponly=True,
        samesite="lax",
        secure=secure,
        max_age=SESSION_MAX_AGE_SECONDS,
        expires=datetime.fromisoformat(expires_at_iso.replace("Z", "+00:00")),
        path="/",
    )


@dataclass
class AuthContext:
    user: User
    session: SessionModel


async def ensure_user_settings(db: AsyncSession, user_id: str) -> UserSettings:
    result = await db.execute(select(UserSettings).where(UserSettings.user_id == user_id))
    row = result.scalar_one_or_none()
    if row:
        return row

    row = UserSettings(
        user_id=user_id,
        theme="dark",
        currency=settings.default_currency,
        timezone=settings.default_timezone,
        active_year=settings.default_year,
        monthly_budget_paise=settings.default_monthly_budget_paise,
        budget_alert_threshold_pct=80,
        hide_financials_on_lock_screen=True,
        show_year_dot_grid=True,
        dashboard_layout_json=json.dumps(DEFAULT_DASHBOARD_LAYOUT),
        notification_prefs_json=json.dumps(DEFAULT_NOTIFICATION_PREFS),
        updated_at=utc_now_iso(),
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


async def create_session(
    db: AsyncSession,
    user_id: str,
    user_agent: str | None = None,
    device_label: str | None = None,
) -> tuple[SessionModel, str]:
    raw_token = generate_token(32)
    token_hash = sha256_hex(raw_token)
    csrf_token = generate_token(24)
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(days=SESSION_TTL_DAYS)).isoformat().replace("+00:00", "Z")

    session_row = SessionModel(
        id=new_uuid(),
        user_id=user_id,
        token_hash=token_hash,
        csrf_token=csrf_token,
        user_agent=user_agent[:255] if user_agent else None,
        device_label=device_label[:100] if device_label else None,
        expires_at=expires_at,
        last_active_at=utc_now_iso(),
        created_at=utc_now_iso(),
    )
    db.add(session_row)
    await db.commit()
    await db.refresh(session_row)
    return session_row, raw_token


async def get_optional_auth(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> AuthContext | None:
    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    if not raw_token:
        return None
    token_hash = sha256_hex(raw_token)
    now_iso = utc_now_iso()

    stmt = (
        select(SessionModel, User)
        .join(User, SessionModel.user_id == User.id)
        .where(SessionModel.token_hash == token_hash, SessionModel.expires_at > now_iso)
    )
    res = await db.execute(stmt)
    row = res.first()
    if not row:
        return None
    return AuthContext(session=row[0], user=row[1])


async def require_auth(
    request: Request,
    auth: AuthContext | None = Depends(get_optional_auth),
) -> AuthContext:
    if not auth:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "Authentication required."},
        )

    # Enforce CSRF header for mutating requests in non-dev environments
    if request.method not in ("GET", "HEAD", "OPTIONS") and not settings.is_dev:
        csrf_header = request.headers.get("X-CSRF-Token")
        origin = request.headers.get("Origin")
        if csrf_header != auth.session.csrf_token and origin != settings.app_url.rstrip("/"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "CSRF_INVALID", "message": "Invalid CSRF token."},
            )

    return auth
