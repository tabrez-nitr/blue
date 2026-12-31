export interface ParsedTx {
  amountPaise: number | null;
  direction: 'debit' | 'credit' | 'refund' | 'unknown';
  merchant: string | null;
  upiId: string | null;
  suggestedCategory: string;
  bankName: string | null;
  maskedAccount: string | null;
  utrReference: string | null;
  confidence: number;
}

const CATEGORY_RULES: Array<[RegExp, string]> = [
  [/\b(zomato|swiggy|blinkit|zepto|dominos|starbucks|cafe|restaurant|food)\b/i, 'Food and Dining'],
  [/\b(bigbasket|dmart|jiomart|grocery|supermarket)\b/i, 'Groceries'],
  [/\b(uber|ola|rapido|metro|irctc|redbus|fuel|petrol|hpcl|bpcl|ioc)\b/i, 'Transportation'],
  [/\b(amazon|flipkart|myntra|ajio|meesho|nykaa|croma)\b/i, 'Shopping'],
  [/\b(netflix|spotify|prime|youtube|hotstar|icloud|google one|notion|chatgpt|openai|github)\b/i, 'Subscriptions'],
  [/\b(udemy|coursera|books|tuition|college|exam|leetcode)\b/i, 'Education'],
  [/\b(apollo|pharmeasy|1mg|hospital|clinic|medical|pharmacy)\b/i, 'Health'],
  [/\b(rent|broker|nobroker|housing)\b/i, 'Rent'],
  [/\b(electricity|bescom|water|gas|airtel|jio|vi|broadband|recharge)\b/i, 'Utilities'],
  [/\b(zerodha|groww|upstox|sip|mutual fund|ppf|nps)\b/i, 'Investments'],
];

const BANK_SENDERS: Record<string, string> = {
  hdfcbank: 'HDFC Bank',
  'sbi.co.in': 'SBI',
  'sbi.bank.in': 'SBI',
  icicibank: 'ICICI Bank',
  axisbank: 'Axis Bank',
  kotak: 'Kotak Mahindra Bank',
};

// Official Indian bank domains (supports both legacy .net/.com/.co.in and RBI .bank.in domains)
export const BANK_ALLOWED_DOMAINS = [
  'hdfcbank.net',
  'hdfcbank.bank.in',
  'sbi.co.in',
  'sbi.bank.in',
  'icicibank.com',
  'icicibank.bank.in',
  'axisbank.com',
  'axisbank.bank.in',
  'kotak.com',
  'kotak.co.in',
  'kotak.bank.in',
];

// Kept for backward compatibility
export const BANK_SENDER_ALLOWLIST = BANK_ALLOWED_DOMAINS;

const SENSITIVE_SUBJECT_RE =
  /\b(otp|one[\s-]?time[\s-]?password|verification\s*code|security\s*code|cvv|mpin|password|passcode|login\s*alert|e-?statement|account\s*statement|aadhaar|pan\s*card|kyc|income\s*tax|salary\s*slip)\b/i;

const SENSITIVE_DELIVERY_RE =
  /(?:your|the|use)\s+(?:otp|one[\s-]?time[\s-]?password|verification\s*code|security\s*code|mpin|pin|passcode)\s*(?:is|:)/i;

const TRANSACTION_VERB_RE = /\b(debited|credited|paid to|spent|withdrawn|sent to|received from|upi\s*txn|upi\s*transaction)\b/i;

export function isSensitiveEmail(subject: string, body: string): boolean {
  if (SENSITIVE_SUBJECT_RE.test(subject)) return true;
  if (SENSITIVE_DELIVERY_RE.test(body)) return true;
  // If email is NOT a transaction alert at all and mentions KYC/statements/password, skip it
  if (!TRANSACTION_VERB_RE.test(`${subject}\n${body}`) && SENSITIVE_SUBJECT_RE.test(body)) {
    return true;
  }
  return false;
}

export function isAllowedBankSender(fromHeader: string): boolean {
  // Extract email inside <...> if present to prevent display-name spoofing
  const emailMatch = fromHeader.match(/<([^>]+)>/) ?? fromHeader.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+)/);
  const email = (emailMatch ? emailMatch[1] : fromHeader).trim().toLowerCase();
  const domain = email.split('@')[1] ?? '';
  if (!domain) return false;
  return BANK_ALLOWED_DOMAINS.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`));
}

export const ANONYMIZED_SAMPLES: Array<[string, string, string]> = [
  ['alerts@hdfcbank.bank.in', 'You have done a UPI txn. Check details!', 'Rs.10.00 is debited from your account ending 8114 towards VPA ******5384@ybl (Sample Merchant) on 31-12-26. UPI transaction reference no.: 568317659115.'],
  ['alerts@hdfcbank.net', 'HDFC Bank: UPI Transaction Alert', 'Rs. 240.00 debited from A/c XX4821 towards Zomato on 31-12-26 via UPI Ref No 636512984512.'],
  ['onlinesbi@sbi.co.in', 'SBI Debit Alert', 'Your A/c XX1094 is debited by INR 185.00 on 31Dec26 towards Swiggy. UPI Ref: 636519874321.'],
  ['alerts@icicibank.com', 'ICICI Bank Transaction Alert', 'INR 499.00 spent on ICICI Card XX7712 at Spotify on 31-Dec-2026. Ref No 636522119988.'],
  ['alerts@axisbank.com', 'Axis Bank: INR 120.00 Debited', 'Rs 120.00 debited from A/c XX3309 paid to Uber India via UPI. UTR 636544556677.'],
];

export function parseTransactionEmail(sender: string, subject: string, body: string): ParsedTx {
  const combined = `${subject}\n${body}`;
  const lower = combined.toLowerCase();

  let bankName: string | null = null;
  for (const [token, name] of Object.entries(BANK_SENDERS)) {
    if (`${sender} ${combined}`.toLowerCase().includes(token)) {
      bankName = name;
      break;
    }
  }

  const amtMatch = combined.match(/(?:Rs\.?|INR|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const amountPaise = amtMatch ? Math.round(Number.parseFloat(amtMatch[1].replace(/,/g, '')) * 100) : null;

  const upiMatch = combined.match(/([a-zA-Z0-9.*_-]+@[a-zA-Z0-9.-]{2,})/);
  const upiId = upiMatch ? upiMatch[1] : null;

  const utrMatch = combined.match(
    /(?:UPI\s*(?:transaction\s*)?ref(?:erence)?\s*(?:no\.?|#)?|UTR|Ref(?:erence)?\s*(?:No\.?|#)?)\s*[:.\-]*\s*([A-Z0-9]{8,22})/i
  );
  const utrReference = utrMatch ? utrMatch[1] : null;

  const accMatch = combined.match(
    /(?:A\/c|Account|Card)\s*(?:no\.?|ending(?:\s+with)?|xx+|\*+)?\s*([xX*]*\d{3,4})/i
  );
  const maskedAccount = accMatch ? `XX${accMatch[1].slice(-4)}` : null;

  const failed = /failed|declined|unsuccessful|reversed/.test(lower);
  const direction: ParsedTx['direction'] = lower.includes('refund')
    ? 'refund'
    : /debited|paid to|spent|withdrawn|sent to/.test(lower)
    ? 'debit'
    : /credited|received from|deposited/.test(lower)
    ? 'credit'
    : 'unknown';

  // Prefer human-readable name in parentheses after VPA, e.g. "VPA ******5384@ybl (Bhagirathi sahoo)"
  let merchant: string | null = null;
  const vpaParenMatch = combined.match(/\bVPA\s+[a-zA-Z0-9.*_-]+@[a-zA-Z0-9.-]+\s*\(([^)]{2,60})\)/i);
  if (vpaParenMatch) {
    merchant = vpaParenMatch[1].trim();
  }

  if (!merchant) {
    const merchMatch =
      direction === 'credit' || direction === 'refund'
        ? combined.match(/\bfrom\s+([A-Za-z0-9*][A-Za-z0-9* &.'\-@]{1,50}?)(?:\s+(?:on|via|ref|upi|utr|dated|avl|\.)|$)/i)
        : combined.match(/\b(?:to|at|towards)\s+(?:VPA\s+)?([A-Za-z0-9*][A-Za-z0-9* &.'\-@]{1,50}?)(?:\s+(?:on|via|ref|upi|utr|dated|avl|info|\.)|$)/i);
    if (merchMatch) {
      merchant = merchMatch[1].trim().replace(/[.,\-\s]+$/, '');
    }
  }

  if (!merchant && upiId) {
    merchant = upiId.split('@')[0];
  }

  let suggestedCategory = 'Other';
  for (const [regex, cat] of CATEGORY_RULES) {
    if (regex.test(`${merchant ?? ''} ${combined}`)) {
      suggestedCategory = cat;
      break;
    }
  }

  let confidence = 0;
  if (amountPaise && amountPaise > 0) confidence += 0.4;
  if (direction !== 'unknown') confidence += 0.25;
  if (merchant) confidence += 0.2;
  if (bankName) confidence += 0.1;
  if (utrReference) confidence += 0.05;
  if (failed) confidence = Math.min(confidence, 0.35);

  return {
    amountPaise: amountPaise && amountPaise > 0 ? amountPaise : null,
    direction,
    merchant,
    upiId,
    suggestedCategory,
    bankName,
    maskedAccount,
    utrReference,
    confidence: Math.round(Math.min(1, confidence) * 100) / 100,
  };
}
