from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.database import init_db
from app.main import app
from app.utils import (
    count_words,
    decrypt_secret,
    encrypt_secret,
    get_days_remaining,
    get_event_urgency,
    get_year_progress,
    is_email_allowed,
    is_leap_year,
)


def test_year_progress_and_timezone():
    assert is_leap_year(2027) is False
    assert is_leap_year(2028) is True

    before = datetime(2026, 12, 31, 6, 0, tzinfo=timezone.utc)
    yp = get_year_progress(2027, "Asia/Kolkata", before)
    assert yp["totalDays"] == 365
    assert yp["daysElapsed"] == 0
    assert yp["percentage"] == 0.0

    jan1 = datetime(2027, 1, 1, 0, 0, tzinfo=timezone.utc)
    assert get_year_progress(2027, "Asia/Kolkata", jan1)["daysElapsed"] == 1


def test_event_urgency_and_words():
    now = datetime(2027, 3, 1, 6, 0, tzinfo=timezone.utc)
    assert get_days_remaining("2027-03-03", "Asia/Kolkata", now) == 2
    assert get_event_urgency(2) == "critical"
    assert get_event_urgency(10) == "soon"
    assert get_event_urgency(30) == "upcoming"
    assert count_words("  hello  orbit 2027 ") == 3


def test_allowlist_and_aes_gcm():
    assert is_email_allowed("x@y.com", set(), is_dev=False) is False
    assert is_email_allowed("Sam@Example.com", {"sam@example.com"}, is_dev=False) is True

    key = "a" * 64
    encrypted = encrypt_secret("refresh-token-123", key)
    assert encrypted != "refresh-token-123"
    assert decrypt_secret(encrypted, key) == "refresh-token-123"


@pytest.mark.asyncio
async def test_api_end_to_end_flow():
    await init_db()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Health
        r = await client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["ok"] is True

        # Unauthenticated dashboard fails closed
        r = await client.get("/api/dashboard")
        assert r.status_code == 401

        # Dev login
        r = await client.post("/api/auth/dev-login", json={"name": "Sam", "email": "test@orbit.local"})
        assert r.status_code == 200
        assert r.json()["data"]["user"]["name"] == "Sam"

        # Add a transaction (₹240 = 24000 paise)
        r = await client.post(
            "/api/transactions",
            json={"type": "expense", "amountPaise": 24000, "merchant": "Zomato", "category": "Food and Dining"},
        )
        assert r.status_code == 201

        # Dashboard aggregates real DB data
        r = await client.get("/api/dashboard")
        assert r.status_code == 200
        data = r.json()["data"]
        assert data["yearProgress"]["year"] == 2027
        assert data["finance"]["monthlyExpensesPaise"] >= 24000


@pytest.mark.asyncio
async def test_username_password_auth_flow():
    await init_db()
    username = f"orbit_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Register with username + password
        r = await client.post(
            "/api/auth/register",
            json={"name": "Orbit User", "username": username, "password": "strong-password-123"},
        )
        assert r.status_code == 201
        assert r.json()["data"]["user"]["username"] == username

        # Duplicate username rejected
        r = await client.post(
            "/api/auth/register",
            json={"name": "Dup", "username": username, "password": "strong-password-123"},
        )
        assert r.status_code == 409

        # Wrong password rejected
        r = await client.post(
            "/api/auth/login",
            json={"username": username, "password": "wrong-password"},
        )
        assert r.status_code == 401

        # Valid login succeeds (case-insensitive username)
        r = await client.post(
            "/api/auth/login",
            json={"username": username.upper(), "password": "strong-password-123"},
        )
        assert r.status_code == 200
        assert r.json()["data"]["user"]["name"] == "Orbit User"
        set_cookie = r.headers.get("set-cookie", "")
        assert "Max-Age=2592000" in set_cookie
        assert "expires=" in set_cookie.lower()

        # Authenticated session works
        r = await client.get("/api/auth/me")
        assert r.status_code == 200
        assert r.json()["data"]["authenticated"] is True
        assert r.json()["data"]["sessionExpiresAt"] is not None


@pytest.mark.asyncio
async def test_timeline_seed_and_crud():
    await init_db()
    username = f"tl_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/auth/register",
            json={"name": "Sam", "username": username, "password": "password123"},
        )
        assert r.status_code == 201

        # Seed 2027 timeline (idempotent)
        r = await client.post("/api/events/seed-2027")
        assert r.status_code == 201
        assert r.json()["data"]["added"] >= 8

        r2 = await client.post("/api/events/seed-2027")
        assert r2.status_code == 201
        assert r2.json()["data"]["added"] == 0

        # List events and update one
        events = (await client.get("/api/events")).json()["data"]
        assert len(events) >= 8
        first_id = events[0]["id"]

        r = await client.patch(f"/api/events/{first_id}", json={"status": "applied"})
        assert r.status_code == 200
        assert r.json()["data"]["status"] == "applied"

        # Soft delete
        r = await client.delete(f"/api/events/{first_id}")
        assert r.status_code == 200


def test_indian_bank_email_parser():
    from app.parsers.bank_parser import parse_transaction_email

    # HDFC UPI Debit
    p = parse_transaction_email(
        "alerts@hdfcbank.net",
        "HDFC Bank: UPI Alert",
        "Rs. 240.00 debited from A/c XX4821 towards Zomato on 31-12-26 via UPI Ref No 636512984512.",
    )
    assert p.amount_paise == 24000
    assert p.direction == "debit"
    assert p.merchant == "Zomato"
    assert p.suggested_category == "Food and Dining"
    assert p.bank_name == "HDFC Bank"
    assert p.masked_account == "XX4821"
    assert p.confidence >= 0.9

    # Failed transaction must get low confidence
    failed = parse_transaction_email(
        "alerts@icicibank.com",
        "Transaction failed",
        "Your payment of INR 500.00 to Amazon has failed.",
    )
    assert "failed_or_reversed" in failed.flags
    assert failed.confidence <= 0.35


@pytest.mark.asyncio
async def test_pending_expense_simulate_and_approve():
    await init_db()
    username = f"exp_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/auth/register",
            json={"name": "Sam", "username": username, "password": "password123"},
        )
        assert r.status_code == 201

        # Simulate bank alert
        r = await client.post("/api/pending-transactions/simulate")
        assert r.status_code == 201
        pending = r.json()["data"]
        assert pending["amountPaise"] > 0

        # Edit category before approving
        r = await client.patch(
            f"/api/pending-transactions/{pending['id']}",
            json={"category": "Food and Dining"},
        )
        assert r.status_code == 200

        # Approve creates real transaction
        r = await client.post(f"/api/pending-transactions/{pending['id']}/approve")
        assert r.status_code == 201
        assert r.json()["data"]["amountPaise"] == pending["amountPaise"]

        # Pending list is now empty
        remaining = (await client.get("/api/pending-transactions")).json()["data"]
        assert len(remaining) == 0


@pytest.mark.asyncio
async def test_todays_focus_priorities_flow():
    await init_db()
    username = f"focus_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/auth/register",
            json={"name": "Sam", "username": username, "password": "password123"},
        )
        assert r.status_code == 201

        # Add 3 priorities
        ids = []
        for idx in range(3):
            r = await client.post("/api/priorities", json={"title": f"Priority {idx + 1}"})
            assert r.status_code == 201
            ids.append(r.json()["data"]["id"])

        # 4th priority rejected (max 3)
        r = await client.post("/api/priorities", json={"title": "Overflow"})
        assert r.status_code == 400

        # Toggle complete
        r = await client.patch(f"/api/priorities/{ids[0]}", json={"completed": True})
        assert r.status_code == 200
        assert r.json()["data"]["completed"] is True

        # Dashboard returns priorities
        dash = (await client.get("/api/dashboard")).json()["data"]
        assert len(dash["priorities"]) == 3
        assert dash["priorities"][0]["completed"] is True

        # Delete
        r = await client.delete(f"/api/priorities/{ids[0]}")
        assert r.status_code == 200


@pytest.mark.asyncio
async def test_loans_separate_from_expenses():
    await init_db()
    username = f"loan_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.post(
            "/api/auth/register",
            json={"name": "Sam", "username": username, "password": "password123"},
        )
        assert r.status_code == 201

        # Create lent & borrowed entries
        r1 = await client.post(
            "/api/loans",
            json={"direction": "lent", "personName": "Rohan", "amountPaise": 50000, "reason": "Dinner split"},
        )
        assert r1.status_code == 201
        loan_id = r1.json()["data"]["id"]

        r2 = await client.post(
            "/api/loans",
            json={"direction": "borrowed", "personName": "Aarav", "amountPaise": 20000},
        )
        assert r2.status_code == 201

        # Verify loans do NOT affect dashboard expenses
        dash = (await client.get("/api/dashboard")).json()["data"]
        assert dash["finance"]["monthlyExpensesPaise"] == 0

        # Settle loan
        r = await client.patch(f"/api/loans/{loan_id}", json={"status": "settled"})
        assert r.status_code == 200
        assert r.json()["data"]["status"] == "settled"
        assert r.json()["data"]["settledAt"] is not None

        # Delete
        r = await client.delete(f"/api/loans/{loan_id}")
        assert r.status_code == 200
