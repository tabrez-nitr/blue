"""
Deterministic, modular Indian bank & UPI transaction email parser.
Supports anonymized alert formats for:
- HDFC Bank
- SBI (State Bank of India)
- ICICI Bank
- Axis Bank
- Kotak Mahindra Bank

Safety rules:
- Never auto-approves uncertain transactions.
- Marks failed/declined transactions clearly.
- Extracts monetary amounts strictly as integer paise.
- Never stores full raw email bodies unnecessarily.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field


MERCHANT_CATEGORY_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(zomato|swiggy|blinkit|zepto|dominos|starbucks|cafe|restaurant|food)\b", re.I), "Food and Dining"),
    (re.compile(r"\b(bigbasket|dmart|jiomart|grocery|supermarket)\b", re.I), "Groceries"),
    (re.compile(r"\b(uber|ola|rapido|metro|irctc|redbus|fuel|petrol|hpcl|bpcl|ioc)\b", re.I), "Transportation"),
    (re.compile(r"\b(amazon|flipkart|myntra|ajio|meesho|nykaa|croma)\b", re.I), "Shopping"),
    (re.compile(r"\b(netflix|spotify|prime|youtube|hotstar|icloud|google one|notion|chatgpt|openai|github)\b", re.I), "Subscriptions"),
    (re.compile(r"\b(udemy|coursera|books|tuition|college|exam|leetcode)\b", re.I), "Education"),
    (re.compile(r"\b(apollo|pharmeasy|1mg|hospital|clinic|medical|pharmacy)\b", re.I), "Health"),
    (re.compile(r"\b(rent|broker|nobroker|housing)\b", re.I), "Rent"),
    (re.compile(r"\b(electricity|bescom|water|gas|airtel|jio|vi|broadband|recharge)\b", re.I), "Utilities"),
    (re.compile(r"\b(zerodha|groww|upstox|sip|mutual fund|ppf|nps)\b", re.I), "Investments"),
]

SUPPORTED_BANK_SENDERS: dict[str, str] = {
    "hdfcbank": "HDFC Bank",
    "sbi.co.in": "SBI",
    "sbi.bank.in": "SBI",
    "icicibank": "ICICI Bank",
    "axisbank": "Axis Bank",
    "kotak": "Kotak Mahindra Bank",
}

AMOUNT_RE = re.compile(r"(?:Rs\.?|INR|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)", re.I)
UPI_ID_RE = re.compile(r"([a-zA-Z0-9.*_-]+@[a-zA-Z0-9.-]{2,})")
UTR_RE = re.compile(r"(?:UPI\s*(?:transaction\s*)?ref(?:erence)?\s*(?:no\.?|#)?|UTR|Ref(?:erence)?\s*(?:No\.?|#)?)\s*[:.\-]*\s*([A-Z0-9]{8,22})", re.I)
MASKED_ACC_RE = re.compile(r"(?:A/c|Account|Card)\s*(?:no\.?|ending(?:\s+with)?|xx+|\*+)?\s*([xX*]*\d{3,4})", re.I)
VPA_PAREN_MERCHANT_RE = re.compile(r"\bVPA\s+[a-zA-Z0-9.*_-]+@[a-zA-Z0-9.-]+\s*\(([^)]{2,60})\)", re.I)
MERCHANT_TO_RE = re.compile(r"\b(?:to|at|towards)\s+(?:VPA\s+)?([A-Za-z0-9*][A-Za-z0-9* &.'\-@]{1,50}?)(?:\s+(?:on|via|ref|upi|utr|dated|avl|info|\.)|$)", re.I)
MERCHANT_FROM_RE = re.compile(r"\b(?:from)\s+([A-Za-z0-9*][A-Za-z0-9* &.'\-@]{1,50}?)(?:\s+(?:on|via|ref|upi|utr|dated|avl|\.)|$)", re.I)


@dataclass
class ParsedTransaction:
    amount_paise: int | None
    direction: str  # debit | credit | refund | unknown
    merchant: str | None
    upi_id: str | None
    suggested_category: str
    bank_name: str | None
    masked_account: str | None
    utr_reference: str | None
    confidence: float
    flags: list[str] = field(default_factory=list)


def detect_bank_name(sender: str, text: str) -> str | None:
    haystack = f"{sender} {text}".lower()
    for token, bank_name in SUPPORTED_BANK_SENDERS.items():
        if token in haystack:
            return bank_name
    return None


def suggest_category(merchant: str | None, text: str) -> str:
    target = f"{merchant or ''} {text}"
    for pattern, category in MERCHANT_CATEGORY_RULES:
        if pattern.search(target):
            return category
    return "Other"


def parse_amount_paise(text: str) -> int | None:
    match = AMOUNT_RE.search(text)
    if not match:
        return None
    raw = match.group(1).replace(",", "")
    try:
        rupees = float(raw)
    except ValueError:
        return None
    if rupees <= 0:
        return None
    return round(rupees * 100)


def parse_transaction_email(sender: str, subject: str, body: str) -> ParsedTransaction:
    combined = f"{subject}\n{body}"
    lower = combined.lower()
    flags: list[str] = []

    bank_name = detect_bank_name(sender, combined)
    amount_paise = parse_amount_paise(combined)
    upi_match = UPI_ID_RE.search(combined)
    upi_id = upi_match.group(1) if upi_match else None
    utr_match = UTR_RE.search(combined)
    utr_reference = utr_match.group(1) if utr_match else None
    acc_match = MASKED_ACC_RE.search(combined)
    masked_account = f"XX{acc_match.group(1)[-4:]}" if acc_match else None

    # Failed / declined detection
    if any(word in lower for word in ("failed", "declined", "unsuccessful", "reversed")):
        flags.append("failed_or_reversed")

    # Direction detection
    if "refund" in lower:
        direction = "refund"
    elif any(word in lower for word in ("debited", "paid to", "spent", "withdrawn", "sent to")):
        direction = "debit"
    elif any(word in lower for word in ("credited", "received from", "deposited")):
        direction = "credit"
    else:
        direction = "unknown"
        flags.append("unknown_direction")

    # Merchant extraction (prefer human-readable name in parentheses after VPA)
    merchant: str | None = None
    vpa_paren = VPA_PAREN_MERCHANT_RE.search(combined)
    if vpa_paren:
        merchant = vpa_paren.group(1).strip()
    elif direction in ("debit", "unknown"):
        m = MERCHANT_TO_RE.search(combined)
        if m:
            merchant = m.group(1).strip(" .,-")
    elif direction in ("credit", "refund"):
        m = MERCHANT_FROM_RE.search(combined)
        if m:
            merchant = m.group(1).strip(" .,-")

    if not merchant and upi_id:
        merchant = upi_id.split("@")[0].replace(".", " ").title()

    if not merchant:
        flags.append("missing_merchant")

    if amount_paise is None:
        flags.append("missing_amount")

    # Self-transfer heuristic
    if "self" in lower or "own account" in lower:
        flags.append("possible_self_transfer")

    suggested_category = suggest_category(merchant, combined)

    confidence = 0.0
    if amount_paise is not None:
        confidence += 0.4
    if direction != "unknown":
        confidence += 0.25
    if merchant:
        confidence += 0.2
    if bank_name:
        confidence += 0.1
    if utr_reference:
        confidence += 0.05
    if "failed_or_reversed" in flags:
        confidence = min(confidence, 0.35)

    return ParsedTransaction(
        amount_paise=amount_paise,
        direction=direction,
        merchant=merchant,
        upi_id=upi_id,
        suggested_category=suggested_category,
        bank_name=bank_name,
        masked_account=masked_account,
        utr_reference=utr_reference,
        confidence=round(min(1.0, confidence), 2),
        flags=flags,
    )
