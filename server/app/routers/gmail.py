from __future__ import annotations

import random
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.deps import AuthContext, require_auth
from app.models import (
    GmailConnection,
    Notification,
    PendingTransaction,
    Transaction,
    new_uuid,
    utc_now_iso,
)
from app.parsers.bank_parser import parse_transaction_email
from app.utils import create_pkce_pair, encrypt_secret, generate_token

router = APIRouter(tags=["gmail-automation"])

GMAIL_STATE_COOKIE = "orbit_gmail_oauth_state"
GMAIL_VERIFIER_COOKIE = "orbit_gmail_oauth_verifier"

ANONYMIZED_SAMPLES = [
    (
        "alerts@hdfcbank.net",
        "HDFC Bank: UPI Transaction Alert",
        "Rs. 240.00 debited from A/c XX4821 towards Zomato on 31-12-26 via UPI Ref No 636512984512.",
    ),
    (
        "onlinesbi@sbi.co.in",
        "SBI Debit Alert",
        "Your A/c XX1094 is debited by INR 185.00 on 31Dec26 towards Swiggy. UPI Ref: 636519874321.",
    ),
    (
        "alerts@icicibank.com",
        "ICICI Bank Transaction Alert",
        "INR 499.00 spent on ICICI Card XX7712 at Spotify on 31-Dec-2026. Ref No 636522119988.",
    ),
    (
        "alerts@axisbank.com",
        "Axis Bank: INR 120.00 Debited",
        "Rs 120.00 debited from A/c XX3309 paid to Uber India via UPI. UTR 636544556677.",
    ),
    (
        "alerts@kotak.com",
        "Kotak Bank UPI Alert",
        "Rs. 320.00 debited from A/c XX9901 towards Blinkit on 31-12-26. Ref 636588990011.",
    ),
]


class UpdatePendingRequest(BaseModel):
    amountPaise: int | None = Field(default=None, gt=0)
    merchant: str | None = Field(default=None, min_length=1, max_length=120)
    category: str | None = Field(default=None, min_length=1, max_length=60)
    direction: str | None = None


def _serialize_pending(row: PendingTransaction) -> dict:
    return {
        "id": row.id,
        "amountPaise": row.amount_paise,
        "direction": row.direction,
        "merchant": row.merchant or "Unknown merchant",
        "upiId": row.upi_id,
        "suggestedCategory": row.suggested_category,
        "bankName": row.bank_name,
        "maskedAccount": row.masked_account,
        "utrReference": row.utr_reference,
        "status": row.status,
        "parseConfidence": row.parse_confidence,
        "occurredAt": row.occurred_at,
        "createdAt": row.created_at,
    }


def _format_paise_short(paise: int | None) -> str:
    if paise is None:
        return "Amount unknown"
    rupees = paise / 100
    return f"₹{int(rupees)}" if rupees == int(rupees) else f"₹{rupees:.2f}"


# ------------------------------------------------------------
# Pending Transaction Approval Inbox
# ------------------------------------------------------------
@router.get("/api/pending-transactions")
async def list_pending(
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PendingTransaction)
        .where(PendingTransaction.user_id == auth.user.id, PendingTransaction.status == "pending")
        .order_by(desc(PendingTransaction.created_at))
        .limit(50)
    )
    return {"ok": True, "data": [_serialize_pending(r) for r in res.scalars().all()]}


@router.patch("/api/pending-transactions/{pending_id}")
async def update_pending(
    pending_id: str,
    payload: UpdatePendingRequest,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PendingTransaction).where(
            PendingTransaction.id == pending_id,
            PendingTransaction.user_id == auth.user.id,
            PendingTransaction.status == "pending",
        )
    )
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Pending transaction not found."})
    if payload.amountPaise is not None:
        row.amount_paise = payload.amountPaise
    if payload.merchant is not None:
        row.merchant = payload.merchant.strip()
    if payload.category is not None:
        row.suggested_category = payload.category
    if payload.direction is not None:
        row.direction = payload.direction
    row.updated_at = utc_now_iso()
    await db.commit()
    await db.refresh(row)
    return {"ok": True, "data": _serialize_pending(row)}


@router.post("/api/pending-transactions/{pending_id}/approve", status_code=status.HTTP_201_CREATED)
async def approve_pending(
    pending_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PendingTransaction).where(
            PendingTransaction.id == pending_id,
            PendingTransaction.user_id == auth.user.id,
            PendingTransaction.status == "pending",
        )
    )
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Pending transaction not found."})
    if not row.amount_paise or row.amount_paise <= 0:
        raise HTTPException(
            status_code=400,
            detail={"code": "MISSING_AMOUNT", "message": "Edit and add a valid amount before approving."},
        )

    now = utc_now_iso()
    tx_type = "income" if row.direction == "credit" else "refund" if row.direction == "refund" else "expense"
    tx = Transaction(
        id=new_uuid(),
        user_id=auth.user.id,
        type=tx_type,
        amount_paise=row.amount_paise,
        merchant=row.merchant or "Unknown merchant",
        category=row.suggested_category or "Other",
        payment_method="upi" if row.upi_id or row.utr_reference else "other",
        reference=row.utr_reference,
        account_alias=f"{row.bank_name} {row.masked_account}".strip() if row.bank_name else None,
        source="gmail",
        approval_status="approved",
        occurred_at=row.occurred_at or now,
        created_at=now,
        updated_at=now,
    )
    row.status = "approved"
    row.updated_at = now
    db.add(tx)
    await db.commit()
    await db.refresh(tx)
    return {"ok": True, "data": {"transactionId": tx.id, "amountPaise": tx.amount_paise, "merchant": tx.merchant}}


@router.post("/api/pending-transactions/{pending_id}/ignore")
async def ignore_pending(
    pending_id: str,
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PendingTransaction).where(
            PendingTransaction.id == pending_id,
            PendingTransaction.user_id == auth.user.id,
        )
    )
    row = res.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Pending transaction not found."})
    row.status = "ignored"
    row.updated_at = utc_now_iso()
    await db.commit()
    return {"ok": True, "data": {"ignored": True}}


@router.post("/api/pending-transactions/simulate", status_code=status.HTTP_201_CREATED)
async def simulate_bank_email(
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    if not settings.is_dev:
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Simulation is dev-only."})

    sender, subject, body = random.choice(ANONYMIZED_SAMPLES)
    parsed = parse_transaction_email(sender, subject, body)
    now = utc_now_iso()
    msg_id = f"sim-{new_uuid()}"

    row = PendingTransaction(
        id=new_uuid(),
        user_id=auth.user.id,
        email_message_id=msg_id,
        amount_paise=parsed.amount_paise,
        direction=parsed.direction,
        merchant=parsed.merchant,
        upi_id=parsed.upi_id,
        suggested_category=parsed.suggested_category,
        bank_name=parsed.bank_name,
        masked_account=parsed.masked_account,
        utr_reference=parsed.utr_reference,
        status="pending",
        parse_confidence=parsed.confidence,
        occurred_at=now,
        created_at=now,
        updated_at=now,
    )
    db.add(row)

    title = f"{_format_paise_short(parsed.amount_paise)} paid to {parsed.merchant or 'Unknown'}"
    notif = Notification(
        id=new_uuid(),
        user_id=auth.user.id,
        category="transaction",
        title=title,
        body=f"Suggested category: {parsed.suggested_category} · {parsed.bank_name or 'Bank alert'}",
        action_url="/expenses",
        is_read=False,
        created_at=now,
    )
    db.add(notif)
    await db.commit()
    await db.refresh(row)
    return {"ok": True, "data": _serialize_pending(row)}


# ------------------------------------------------------------
# Optional Gmail OAuth 2.0 Connection (gmail.readonly)
# ------------------------------------------------------------
@router.get("/api/gmail/status")
async def gmail_status(
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GmailConnection).where(GmailConnection.user_id == auth.user.id))
    conn = res.scalar_one_or_none()
    return {
        "ok": True,
        "data": {
            "oauthConfigured": settings.is_google_configured and len(settings.encryption_key) == 64,
            "connected": bool(conn and conn.is_active),
            "email": conn.email if conn else None,
            "lastSyncedAt": conn.last_synced_at if conn else None,
            "supportedBanks": ["HDFC Bank", "SBI", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank"],
            "devSimulationEnabled": settings.is_dev,
        },
    }


@router.get("/api/gmail/connect")
async def gmail_connect(auth: AuthContext = Depends(require_auth)):
    if not settings.is_google_configured:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "GMAIL_OAUTH_NOT_CONFIGURED",
                "message": "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and 64-char hex ENCRYPTION_KEY in server/.env.",
            },
        )
    if len(settings.encryption_key) != 64:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "ENCRYPTION_KEY_MISSING",
                "message": "Set a 64-character hex ENCRYPTION_KEY in server/.env to encrypt Gmail tokens at rest.",
            },
        )

    state = f"{auth.user.id}:{generate_token(16)}"
    verifier, challenge = create_pkce_pair()
    redirect_uri = f"{settings.app_url.rstrip('/')}/api/gmail/callback"
    params = urlencode(
        {
            "client_id": settings.google_client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "https://www.googleapis.com/auth/gmail.readonly openid email",
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    )
    resp = RedirectResponse(f"https://accounts.google.com/o/oauth2/v2/auth?{params}")
    secure = not settings.is_dev and settings.app_url.startswith("https://")
    resp.set_cookie(GMAIL_STATE_COOKIE, state, httponly=True, samesite="lax", secure=secure, max_age=600)
    resp.set_cookie(GMAIL_VERIFIER_COOKIE, verifier, httponly=True, samesite="lax", secure=secure, max_age=600)
    return resp


@router.get("/api/gmail/callback")
async def gmail_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    expected_state = request.cookies.get(GMAIL_STATE_COOKIE)
    verifier = request.cookies.get(GMAIL_VERIFIER_COOKIE)
    expenses_url = f"{settings.app_url.rstrip('/')}/expenses"

    if not code or not state or not expected_state or state != expected_state or not verifier:
        return RedirectResponse(f"{expenses_url}?gmail=error")

    user_id = state.split(":", 1)[0]
    redirect_uri = f"{settings.app_url.rstrip('/')}/api/gmail/callback"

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
            return RedirectResponse(f"{expenses_url}?gmail=exchange_failed")
        tokens = token_res.json()
        refresh_token = tokens.get("refresh_token")
        access_token = tokens.get("access_token")
        if not refresh_token or not access_token:
            return RedirectResponse(f"{expenses_url}?gmail=missing_token")

        userinfo = await client.get(
            "https://openidconnect.googleapis.com/v1/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        email = userinfo.json().get("email", "connected@gmail.com") if userinfo.status_code == 200 else "connected@gmail.com"

    encrypted = encrypt_secret(refresh_token, settings.encryption_key)
    now = utc_now_iso()
    res = await db.execute(select(GmailConnection).where(GmailConnection.user_id == user_id))
    conn = res.scalar_one_or_none()
    if conn:
        conn.email = email
        conn.encrypted_refresh_token = encrypted
        conn.is_active = True
        conn.updated_at = now
    else:
        db.add(
            GmailConnection(
                id=new_uuid(),
                user_id=user_id,
                email=email,
                encrypted_refresh_token=encrypted,
                scope="https://www.googleapis.com/auth/gmail.readonly",
                is_active=True,
                created_at=now,
                updated_at=now,
            )
        )
    await db.commit()

    resp = RedirectResponse(f"{expenses_url}?gmail=connected")
    resp.delete_cookie(GMAIL_STATE_COOKIE)
    resp.delete_cookie(GMAIL_VERIFIER_COOKIE)
    return resp


@router.post("/api/gmail/disconnect")
async def gmail_disconnect(
    auth: AuthContext = Depends(require_auth),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(GmailConnection).where(GmailConnection.user_id == auth.user.id))
    conn = res.scalar_one_or_none()
    if conn:
        await db.delete(conn)
        await db.commit()
    return {"ok": True, "data": {"disconnected": True}}
