from __future__ import annotations

from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import delete, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.deps import (
    SESSION_COOKIE_NAME,
    AuthContext,
    create_session,
    ensure_user_settings,
    get_optional_auth,
    require_auth,
    set_session_cookie,
)
from app.models import SessionModel, User, new_uuid, utc_now_iso
from app.schemas import DevLoginRequest, LoginRequest, RegisterRequest
from app.utils import (
    create_pkce_pair,
    generate_token,
    hash_password,
    is_email_allowed,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

OAUTH_STATE_COOKIE = "orbit_oauth_state"
OAUTH_VERIFIER_COOKIE = "orbit_oauth_verifier"


def serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "username": user.username or user.email.split("@")[0],
        "email": user.email,
        "name": user.name,
        "avatarUrl": user.avatar_url,
        "createdAt": user.created_at,
    }


async def upsert_user(
    db: AsyncSession, email: str, name: str, google_sub: str, avatar_url: str | None = None
) -> User:
    normalized = email.strip().lower()
    res = await db.execute(select(User).where(User.email == normalized))
    user = res.scalar_one_or_none()
    now = utc_now_iso()

    if user:
        user.name = name or user.name
        user.avatar_url = avatar_url if avatar_url is not None else user.avatar_url
        user.google_sub = google_sub or user.google_sub
        user.updated_at = now
        await db.commit()
        await db.refresh(user)
    else:
        user = User(
            id=new_uuid(),
            email=normalized,
            name=name or normalized.split("@")[0],
            avatar_url=avatar_url,
            google_sub=google_sub,
            created_at=now,
            updated_at=now,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    await ensure_user_settings(db, user.id)
    return user


@router.get("/me")
async def get_me(auth: AuthContext | None = Depends(get_optional_auth)):
    return {
        "ok": True,
        "data": {
            "authenticated": auth is not None,
            "user": serialize_user(auth.user) if auth else None,
            "csrfToken": auth.session.csrf_token if auth else None,
            "sessionExpiresAt": auth.session.expires_at if auth else None,
            "authConfig": {
                "googleEnabled": settings.is_google_configured,
                "devLoginEnabled": settings.is_dev,
            },
        },
    }


@router.get("/google")
async def google_login():
    if not settings.is_google_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "OAUTH_NOT_CONFIGURED",
                "message": "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured.",
            },
        )

    state = generate_token(24)
    verifier, challenge = create_pkce_pair()
    redirect_uri = f"{settings.app_url.rstrip('/')}/api/auth/google/callback"
    params = urlencode(
        {
            "client_id": settings.google_client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )
    resp = RedirectResponse(f"https://accounts.google.com/o/oauth2/v2/auth?{params}")
    secure = not settings.is_dev and settings.app_url.startswith("https://")
    resp.set_cookie(OAUTH_STATE_COOKIE, state, httponly=True, samesite="lax", secure=secure, max_age=600)
    resp.set_cookie(OAUTH_VERIFIER_COOKIE, verifier, httponly=True, samesite="lax", secure=secure, max_age=600)
    return resp


@router.get("/google/callback")
async def google_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    expected_state = request.cookies.get(OAUTH_STATE_COOKIE)
    verifier = request.cookies.get(OAUTH_VERIFIER_COOKIE)
    login_url = f"{settings.app_url.rstrip('/')}/"

    if not code or not state or not expected_state or state != expected_state or not verifier:
        return RedirectResponse(f"{login_url}?error=invalid_oauth_state")

    redirect_uri = f"{settings.app_url.rstrip('/')}/api/auth/google/callback"
    async with httpx.AsyncClient(timeout=15.0) as client:
        token_res = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": verifier,
            },
        )
        if token_res.status_code != 200:
            return RedirectResponse(f"{login_url}?error=oauth_exchange_failed")
        access_token = token_res.json().get("access_token")
        if not access_token:
            return RedirectResponse(f"{login_url}?error=missing_access_token")

        userinfo_res = await client.get(
            "https://openidconnect.googleapis.com/v1/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if userinfo_res.status_code != 200:
            return RedirectResponse(f"{login_url}?error=userinfo_failed")
        profile = userinfo_res.json()

    email = profile.get("email", "")
    if not email or profile.get("email_verified") is False:
        return RedirectResponse(f"{login_url}?error=email_unverified")

    if not is_email_allowed(email, settings.allowed_emails_set, settings.is_dev):
        return RedirectResponse(f"{login_url}?error=email_not_authorized")

    user = await upsert_user(
        db,
        email=email,
        name=profile.get("name") or email.split("@")[0],
        google_sub=profile.get("sub", ""),
        avatar_url=profile.get("picture"),
    )
    session_row, raw_token = await create_session(
        db,
        user.id,
        user_agent=request.headers.get("User-Agent"),
        device_label="Web Browser",
    )

    resp = RedirectResponse(login_url)
    secure = not settings.is_dev and settings.app_url.startswith("https://")
    set_session_cookie(resp, raw_token, session_row.expires_at, secure=secure)
    resp.delete_cookie(OAUTH_STATE_COOKIE)
    resp.delete_cookie(OAUTH_VERIFIER_COOKIE)
    return resp


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    username = payload.username.strip().lower()
    internal_email = f"{username}@orbit.local"

    existing = await db.execute(
        select(User).where((User.username == username) | (User.email == internal_email))
    )
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "USERNAME_EXISTS", "message": "This username is already taken."},
        )

    now = utc_now_iso()
    display_name = payload.name.strip() or username
    user = User(
        id=new_uuid(),
        username=username,
        email=internal_email,
        name=display_name,
        password_hash=hash_password(payload.password),
        created_at=now,
        updated_at=now,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    await ensure_user_settings(db, user.id)

    session_row, raw_token = await create_session(
        db,
        user.id,
        user_agent=request.headers.get("User-Agent"),
        device_label="Web Browser",
    )
    secure = not settings.is_dev and settings.app_url.startswith("https://")
    set_session_cookie(response, raw_token, session_row.expires_at, secure=secure)
    return {
        "ok": True,
        "data": {
            "user": serialize_user(user),
            "csrfToken": session_row.csrf_token,
        },
    }


@router.post("/login")
async def login_with_password(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    username = payload.username.strip().lower()
    res = await db.execute(
        select(User).where((User.username == username) | (User.email == username))
    )
    user = res.scalar_one_or_none()

    if not user or not user.password_hash or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid username or password."},
        )

    await ensure_user_settings(db, user.id)
    session_row, raw_token = await create_session(
        db,
        user.id,
        user_agent=request.headers.get("User-Agent"),
        device_label="Web Browser",
    )
    secure = not settings.is_dev and settings.app_url.startswith("https://")
    set_session_cookie(response, raw_token, session_row.expires_at, secure=secure)
    return {
        "ok": True,
        "data": {
            "user": serialize_user(user),
            "csrfToken": session_row.csrf_token,
        },
    }


@router.post("/dev-login")
async def dev_login(
    payload: DevLoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    if not settings.is_dev:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "Dev login is disabled in production."},
        )

    email = payload.email.strip().lower()
    user = await upsert_user(db, email=email, name=payload.name.strip(), google_sub=f"dev:{email}")
    session_row, raw_token = await create_session(
        db,
        user.id,
        user_agent=request.headers.get("User-Agent"),
        device_label="Local Dev Session",
    )

    set_session_cookie(response, raw_token, session_row.expires_at, secure=False)
    return {
        "ok": True,
        "data": {
            "user": serialize_user(user),
            "csrfToken": session_row.csrf_token,
        },
    }


@router.post("/logout")
async def logout(
    response: Response,
    auth: AuthContext | None = Depends(get_optional_auth),
    db: AsyncSession = Depends(get_db),
):
    if auth:
        await db.execute(delete(SessionModel).where(SessionModel.id == auth.session.id))
        await db.commit()
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        samesite="lax",
    )
    return {"ok": True, "data": {"loggedOut": True}}


@router.get("/sessions")
async def list_sessions(
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(SessionModel)
        .where(SessionModel.user_id == auth.user.id)
        .order_by(desc(SessionModel.last_active_at))
    )
    rows = res.scalars().all()
    return {
        "ok": True,
        "data": [
            {
                "id": r.id,
                "deviceLabel": r.device_label,
                "userAgent": r.user_agent,
                "lastActiveAt": r.last_active_at,
                "createdAt": r.created_at,
                "expiresAt": r.expires_at,
                "isCurrent": r.id == auth.session.id,
            }
            for r in rows
        ],
    }
