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
  icicibank: 'ICICI Bank',
  axisbank: 'Axis Bank',
  kotak: 'Kotak Mahindra Bank',
};

// Strict allowlist of official Indian bank alert senders queried from Gmail API.
// Orbit NEVER searches or reads personal emails outside this list.
export const BANK_SENDER_ALLOWLIST = [
  'alerts@hdfcbank.net',
  'onlinesbi@sbi.co.in',
  'alerts@icicibank.com',
  'alerts@axisbank.com',
  'alerts@kotak.com',
  'alerts@kotak.co.in',
];

// Hard blocklist: any email matching these sensitive keywords is skipped immediately
// without extracting or storing any content.
const SENSITIVE_CONTENT_RE =
  /\b(otp|one[\s-]?time[\s-]?password|verification\s*code|security\s*code|cvv|mpin|pin\s*number|password|passcode|login\s*alert|e-?statement|account\s*statement|aadhaar|pan\s*card|kyc|income\s*tax|salary\s*slip)\b/i;

export function isSensitiveEmail(subject: string, body: string): boolean {
  return SENSITIVE_CONTENT_RE.test(`${subject}\n${body}`);
}

export function isAllowedBankSender(fromHeader: string): boolean {
  const lower = fromHeader.toLowerCase();
  return BANK_SENDER_ALLOWLIST.some((sender) => lower.includes(sender));
}

export const ANONYMIZED_SAMPLES: Array<[string, string, string]> = [
  ['alerts@hdfcbank.net', 'HDFC Bank: UPI Transaction Alert', 'Rs. 240.00 debited from A/c XX4821 towards Zomato on 31-12-26 via UPI Ref No 636512984512.'],
  ['onlinesbi@sbi.co.in', 'SBI Debit Alert', 'Your A/c XX1094 is debited by INR 185.00 on 31Dec26 towards Swiggy. UPI Ref: 636519874321.'],
  ['alerts@icicibank.com', 'ICICI Bank Transaction Alert', 'INR 499.00 spent on ICICI Card XX7712 at Spotify on 31-Dec-2026. Ref No 636522119988.'],
  ['alerts@axisbank.com', 'Axis Bank: INR 120.00 Debited', 'Rs 120.00 debited from A/c XX3309 paid to Uber India via UPI. UTR 636544556677.'],
  ['alerts@kotak.com', 'Kotak Bank UPI Alert', 'Rs. 320.00 debited from A/c XX9901 towards Blinkit on 31-12-26. Ref 636588990011.'],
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

  const upiMatch = combined.match(/([a-zA-Z0-9._-]+@[a-zA-Z]{2,})/);
  const upiId = upiMatch ? upiMatch[1] : null;

  const utrMatch = combined.match(/(?:UPI\s*Ref(?:\s*No\.?)?|UTR|Ref(?:erence)?\s*(?:No\.?|#)?)\s*[:\-]?\s*([A-Z0-9]{8,22})/i);
  const utrReference = utrMatch ? utrMatch[1] : null;

  const accMatch = combined.match(/(?:A\/c|Account|Card)\s*(?:no\.?|ending\s*with|xx+|\*+)?\s*([xX*]*\d{3,4})/i);
  const maskedAccount = accMatch ? `XX${accMatch[1].slice(-4)}` : null;

  const failed = /failed|declined|unsuccessful|reversed/.test(lower);
  const direction: ParsedTx['direction'] = lower.includes('refund')
    ? 'refund'
    : /debited|paid to|spent|withdrawn|sent to/.test(lower)
    ? 'debit'
    : /credited|received from|deposited/.test(lower)
    ? 'credit'
    : 'unknown';

  const merchMatch =
    direction === 'credit' || direction === 'refund'
      ? combined.match(/\bfrom\s+([A-Za-z0-9][A-Za-z0-9 &.'\-]{1,40}?)(?:\s+(?:on|via|ref|upi|utr|dated|avl|\.)|$)/i)
      : combined.match(/\b(?:to|at|towards)\s+([A-Za-z0-9][A-Za-z0-9 &.'\-]{1,40}?)(?:\s+(?:on|via|ref|upi|utr|dated|avl|info|\.)|$)/i);
  const merchant = merchMatch ? merchMatch[1].trim().replace(/[.,\-\s]+$/, '') : upiId ? upiId.split('@')[0] : null;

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
