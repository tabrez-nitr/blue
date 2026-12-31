from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

DEFAULT_DASHBOARD_LAYOUT = [
    {"id": "year_progress", "label": "Year Progress", "visible": True, "order": 0},
    {"id": "today_focus", "label": "Today's Focus", "visible": True, "order": 1},
    {"id": "targets_overview", "label": "Targets Overview", "visible": True, "order": 2},
    {"id": "financial_overview", "label": "Financial Overview", "visible": True, "order": 3},
    {"id": "upcoming_events", "label": "Upcoming Events", "visible": True, "order": 4},
    {"id": "quick_thoughts", "label": "Quick Thoughts", "visible": True, "order": 5},
    {"id": "activity_heatmap", "label": "Activity Heatmap", "visible": True, "order": 6},
]

DEFAULT_NOTIFICATION_PREFS = {
    "pendingTransactions": True,
    "targetDeadlines": True,
    "habitReminders": True,
    "opportunityDeadlines": True,
    "budgetWarnings": True,
    "dailyReflection": True,
    "weeklyReview": True,
    "quietHoursStart": "23:00",
    "quietHoursEnd": "07:00",
}


def generate_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def hash_password(password: str) -> str:
    """Hash a password with stdlib scrypt and a random 16-byte salt."""
    salt = os.urandom(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32
    )
    return f"scrypt${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Constant-time verification against a stored scrypt hash."""
    try:
        scheme, salt_hex, expected_hex = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(expected_hex)
    except (ValueError, TypeError):
        return False
    derived = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=len(expected)
    )
    return hmac.compare_digest(derived, expected)


def create_pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def encrypt_secret(plaintext: str, hex_key: str) -> str:
    if len(hex_key) != 64:
        raise ValueError("ENCRYPTION_KEY must be a 64-character hex string (32 bytes)")
    key = bytes.fromhex(hex_key)
    iv = os.urandom(12)
    aesgcm = AESGCM(key)
    ct = aesgcm.encrypt(iv, plaintext.encode("utf-8"), None)
    return f"{base64.urlsafe_b64encode(iv).decode()}.{base64.urlsafe_b64encode(ct).decode()}"


def decrypt_secret(payload: str, hex_key: str) -> str:
    if len(hex_key) != 64:
        raise ValueError("ENCRYPTION_KEY must be a 64-character hex string (32 bytes)")
    iv_b64, ct_b64 = payload.split(".", 1)
    key = bytes.fromhex(hex_key)
    iv = base64.urlsafe_b64decode(iv_b64)
    ct = base64.urlsafe_b64decode(ct_b64)
    aesgcm = AESGCM(key)
    return aesgcm.decrypt(iv, ct, None).decode("utf-8")


def is_email_allowed(email: str, allowed_set: set[str], is_dev: bool) -> bool:
    normalized = email.strip().lower()
    if not allowed_set:
        return is_dev  # Fail closed in production!
    return normalized in allowed_set


def is_leap_year(year: int) -> bool:
    return (year % 4 == 0 and year % 100 != 0) or year % 400 == 0


def get_local_today(tz_name: str = "Asia/Kolkata", now: datetime | None = None) -> date:
    dt = now or datetime.now(timezone.utc)
    return dt.astimezone(ZoneInfo(tz_name)).date()


def get_year_progress(target_year: int, tz_name: str = "Asia/Kolkata", now: datetime | None = None) -> dict:
    total_days = 366 if is_leap_year(target_year) else 365
    today = get_local_today(tz_name, now)
    today_iso = today.isoformat()

    if today.year < target_year:
        return {
            "year": target_year,
            "totalDays": total_days,
            "daysElapsed": 0,
            "daysRemaining": total_days,
            "percentage": 0.0,
            "todayIso": today_iso,
        }
    if today.year > target_year:
        return {
            "year": target_year,
            "totalDays": total_days,
            "daysElapsed": total_days,
            "daysRemaining": 0,
            "percentage": 100.0,
            "todayIso": today_iso,
        }

    elapsed = (today - date(target_year, 1, 1)).days + 1
    elapsed = max(0, min(elapsed, total_days))
    remaining = total_days - elapsed
    percentage = round((elapsed / total_days) * 100, 1)
    return {
        "year": target_year,
        "totalDays": total_days,
        "daysElapsed": elapsed,
        "daysRemaining": remaining,
        "percentage": percentage,
        "todayIso": today_iso,
    }


def get_days_remaining(deadline_iso: str | None, tz_name: str = "Asia/Kolkata", now: datetime | None = None) -> int | None:
    if not deadline_iso:
        return None
    try:
        target = date.fromisoformat(deadline_iso[:10])
    except ValueError:
        return None
    today = get_local_today(tz_name, now)
    return (target - today).days


def get_event_urgency(days_remaining: int | None) -> str:
    if days_remaining is None:
        return "none"
    if days_remaining <= 3:
        return "critical"
    if days_remaining <= 14:
        return "soon"
    if days_remaining <= 45:
        return "upcoming"
    return "later"


def count_words(text: str) -> int:
    return len(text.strip().split()) if text.strip() else 0


def past_n_days(n: int, tz_name: str = "Asia/Kolkata", now: datetime | None = None) -> list[date]:
    today = get_local_today(tz_name, now)
    return [today - timedelta(days=i) for i in range(n - 1, -1, -1)]
