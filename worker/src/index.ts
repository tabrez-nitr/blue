import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  createPkcePair,
  decryptSecret,
  encryptSecret,
  generateToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from './crypto';
import {
  ANONYMIZED_SAMPLES,
  BANK_ALLOWED_DOMAINS,
  isAllowedBankSender,
  isSensitiveEmail,
  parseTransactionEmail,
} from './bankParser';
import {
  DEFAULT_2027_TIMELINE,
  DEFAULT_DASHBOARD_LAYOUT,
  DEFAULT_NOTIFICATION_PREFS,
  countWords,
  getDaysRemaining,
  getLocalDateStr,
  getUrgency,
  getYearProgress,
  nowIso,
} from './utils';
import { sendWebPush } from './webPush';

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT?: string;
  APP_URL?: string;
  ALLOWED_EMAILS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ENCRYPTION_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

interface AuthUser {
  id: string;
  username: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}

type AppEnv = {
  Bindings: Env;
  Variables: {
    user: AuthUser | null;
    sessionId: string | null;
    csrfToken: string | null;
    sessionExpiresAt: string | null;
  };
};

const SESSION_COOKIE = 'orbit_session';
const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // 30 days

const app = new Hono<AppEnv>();

function isSecureRequest(c: any): boolean {
  const proto = c.req.header('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return c.env.ENVIRONMENT !== 'development';
  }
}

function setSessionCookie(c: any, rawToken: string, expiresAtIso: string) {
  setCookie(c, SESSION_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    maxAge: SESSION_MAX_AGE,
    expires: new Date(expiresAtIso),
    path: '/',
  });
}

async function ensureSettings(db: D1Database, userId: string) {
  const row = await db.prepare('SELECT * FROM user_settings WHERE user_id = ?').bind(userId).first<any>();
  if (row) return row;
  const now = nowIso();
  await db
    .prepare(
      `INSERT INTO user_settings (user_id, theme, currency, timezone, active_year, monthly_budget_paise, budget_alert_threshold_pct, hide_financials_on_lock_screen, show_year_dot_grid, dashboard_layout_json, notification_prefs_json, updated_at)
       VALUES (?, 'dark', 'INR', 'Asia/Kolkata', 2027, 1500000, 80, 1, 1, ?, ?, ?)`
    )
    .bind(userId, JSON.stringify(DEFAULT_DASHBOARD_LAYOUT), JSON.stringify(DEFAULT_NOTIFICATION_PREFS), now)
    .run();
  return db.prepare('SELECT * FROM user_settings WHERE user_id = ?').bind(userId).first<any>();
}

async function createSession(db: D1Database, userId: string, ua?: string | null) {
  const rawToken = generateToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const csrfToken = generateToken(24);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE * 1000).toISOString();
  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, token_hash, csrf_token, user_agent, device_label, expires_at, last_active_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'Web Browser', ?, ?, ?)`
    )
    .bind(crypto.randomUUID(), userId, tokenHash, csrfToken, (ua ?? '').slice(0, 255), expiresAt, now.toISOString(), now.toISOString())
    .run();
  return { rawToken, csrfToken, expiresAt };
}

function serializeUser(u: any): AuthUser {
  return {
    id: u.id,
    username: u.username || String(u.email).split('@')[0],
    email: u.email,
    name: u.name,
    avatarUrl: u.avatar_url ?? null,
    createdAt: u.created_at,
  };
}

function serializeSettings(row: any) {
  let layout = DEFAULT_DASHBOARD_LAYOUT;
  let prefs = DEFAULT_NOTIFICATION_PREFS;
  try { layout = JSON.parse(row.dashboard_layout_json); } catch {}
  try { prefs = { ...DEFAULT_NOTIFICATION_PREFS, ...JSON.parse(row.notification_prefs_json) }; } catch {}
  return {
    theme: row.theme,
    currency: row.currency,
    timezone: row.timezone,
    activeYear: row.active_year,
    monthlyBudgetPaise: row.monthly_budget_paise,
    budgetAlertThresholdPct: row.budget_alert_threshold_pct,
    hideFinancialsOnLockScreen: Boolean(row.hide_financials_on_lock_screen),
    showYearDotGrid: Boolean(row.show_year_dot_grid),
    dashboardLayout: layout,
    notificationPrefs: prefs,
  };
}

function serializeEvent(ev: any) {
  return {
    id: ev.id,
    title: ev.title,
    organization: ev.organization,
    category: ev.category,
    applicationDeadline: ev.application_deadline,
    eventStartDate: ev.event_start_date,
    status: ev.status,
    isTentative: Boolean(ev.is_tentative),
    officialUrl: ev.official_url,
    notes: ev.notes,
    createdAt: ev.created_at,
  };
}

function serializePending(row: any) {
  return {
    id: row.id,
    amountPaise: row.amount_paise,
    direction: row.direction,
    merchant: row.merchant || 'Unknown merchant',
    upiId: row.upi_id,
    suggestedCategory: row.suggested_category,
    bankName: row.bank_name,
    maskedAccount: row.masked_account,
    utrReference: row.utr_reference,
    status: row.status,
    parseConfidence: row.parse_confidence,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
  };
}

// Security headers & session middleware
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

app.use('/api/*', async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) {
    c.set('user', null);
    c.set('sessionId', null);
    c.set('csrfToken', null);
    c.set('sessionExpiresAt', null);
    return next();
  }
  const hash = await sha256Hex(token);
  let row: any = null;
  try {
    row = await c.env.DB.prepare(
      `SELECT s.id AS sid, s.csrf_token, s.expires_at, u.*
       FROM sessions s JOIN users u ON s.user_id = u.id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
      .bind(hash, nowIso())
      .first<any>();
  } catch {
    row = null;
  }

  if (!row) {
    c.set('user', null);
    c.set('sessionId', null);
    c.set('csrfToken', null);
    c.set('sessionExpiresAt', null);
    return next();
  }

  c.set('user', serializeUser(row));
  c.set('sessionId', row.sid);
  c.set('csrfToken', row.csrf_token);
  c.set('sessionExpiresAt', row.expires_at);
  return next();
});

const requireAuth = (c: any): AuthUser | Response => {
  const user = c.get('user');
  if (!user) return c.json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } }, 401);
  return user;
};

// Health (includes D1 readiness check)
app.get('/api/health', async (c) => {
  let dbReady = false;
  let dbError: string | null = null;
  try {
    await c.env.DB.prepare('SELECT 1 FROM users LIMIT 1').first();
    dbReady = true;
  } catch (err: any) {
    dbError = String(err?.message ?? err);
  }
  return c.json({
    ok: true,
    data: {
      service: 'orbit-cloudflare-worker',
      dbReady,
      dbError,
      timestamp: nowIso(),
    },
  });
});

app.onError((err, c) => {
  const msg = String(err?.message ?? err);
  if (msg.includes('no such table')) {
    return c.json(
      {
        ok: false,
        error: {
          code: 'DB_NOT_INITIALIZED',
          message: 'Database tables are missing. Run: npm run db:init:remote',
        },
      },
      500
    );
  }
  return c.json(
    {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: c.env.ENVIRONMENT === 'development' ? msg : 'Server error while handling request.',
      },
    },
    500
  );
});

// Auth
app.get('/api/auth/me', (c) =>
  c.json({
    ok: true,
    data: {
      authenticated: Boolean(c.get('user')),
      user: c.get('user'),
      csrfToken: c.get('csrfToken'),
      sessionExpiresAt: c.get('sessionExpiresAt'),
      authConfig: {
        googleEnabled: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
        devLoginEnabled: c.env.ENVIRONMENT === 'development',
      },
    },
  })
);

app.post('/api/auth/register', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { name?: string; username?: string; password?: string };
  const username = (body.username ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return c.json({ ok: false, error: { code: 'INVALID_USERNAME', message: 'Username must be 3–32 characters (letters, numbers, . _ -).' } }, 400);
  }
  if (password.length < 6) {
    return c.json({ ok: false, error: { code: 'WEAK_PASSWORD', message: 'Password must be at least 6 characters.' } }, 400);
  }
  const email = `${username}@orbit.local`;
  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE username = ? OR email = ?').bind(username, email).first();
  if (existing) {
    return c.json({ ok: false, error: { code: 'USERNAME_EXISTS', message: 'This username is already taken.' } }, 409);
  }

  const id = crypto.randomUUID();
  const now = nowIso();
  const pwHash = await hashPassword(password);
  await c.env.DB.prepare(
    'INSERT INTO users (id, username, email, name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, username, email, (body.name ?? '').trim() || username, pwHash, now, now)
    .run();
  await ensureSettings(c.env.DB, id);
  const sess = await createSession(c.env.DB, id, c.req.header('User-Agent'));
  setSessionCookie(c, sess.rawToken, sess.expiresAt);
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<any>();
  return c.json({ ok: true, data: { user: serializeUser(user), csrfToken: sess.csrfToken } }, 201);
});

app.post('/api/auth/login', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { username?: string; password?: string };
  const username = (body.username ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE username = ? OR email = ?').bind(username, username).first<any>();
  if (!user || !user.password_hash || !(await verifyPassword(password, user.password_hash))) {
    return c.json({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' } }, 401);
  }
  await ensureSettings(c.env.DB, user.id);
  const sess = await createSession(c.env.DB, user.id, c.req.header('User-Agent'));
  setSessionCookie(c, sess.rawToken, sess.expiresAt);
  return c.json({ ok: true, data: { user: serializeUser(user), csrfToken: sess.csrfToken } });
});

app.post('/api/auth/logout', async (c) => {
  const sid = c.get('sessionId');
  if (sid) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
  deleteCookie(c, SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'Lax', secure: isSecureRequest(c) });
  return c.json({ ok: true, data: { loggedOut: true } });
});

// Settings
app.get('/api/settings', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const row = await ensureSettings(c.env.DB, user.id);
  return c.json({ ok: true, data: serializeSettings(row) });
});

app.patch('/api/settings', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  await ensureSettings(c.env.DB, user.id);
  const fields: string[] = ['updated_at = ?'];
  const vals: any[] = [nowIso()];
  if (b.theme !== undefined) { fields.push('theme = ?'); vals.push(b.theme); }
  if (b.activeYear !== undefined) { fields.push('active_year = ?'); vals.push(b.activeYear); }
  if (b.monthlyBudgetPaise !== undefined) { fields.push('monthly_budget_paise = ?'); vals.push(b.monthlyBudgetPaise); }
  if (b.showYearDotGrid !== undefined) { fields.push('show_year_dot_grid = ?'); vals.push(b.showYearDotGrid ? 1 : 0); }
  if (b.dashboardLayout !== undefined) { fields.push('dashboard_layout_json = ?'); vals.push(JSON.stringify(b.dashboardLayout)); }
  if (b.notificationPrefs !== undefined) { fields.push('notification_prefs_json = ?'); vals.push(JSON.stringify(b.notificationPrefs)); }
  vals.push(user.id);
  await c.env.DB.prepare(`UPDATE user_settings SET ${fields.join(', ')} WHERE user_id = ?`).bind(...vals).run();
  const updated = await c.env.DB.prepare('SELECT * FROM user_settings WHERE user_id = ?').bind(user.id).first<any>();
  return c.json({ ok: true, data: serializeSettings(updated) });
});

// Dashboard
app.get('/api/dashboard', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const s = await ensureSettings(c.env.DB, user.id);
  const tz = s.timezone || 'Asia/Kolkata';
  const todayIso = getLocalDateStr(new Date(), tz);
  const monthPrefix = todayIso.slice(0, 7);
  const yearProgress = getYearProgress(s.active_year || 2027, tz);

  const [prioRes, tgtRes, txRes, pendRes, evRes, thRes, notifRes] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM daily_priorities WHERE user_id = ? AND date = ? ORDER BY position, created_at').bind(user.id, todayIso).all<any>(),
    c.env.DB.prepare('SELECT * FROM targets WHERE user_id = ? AND deleted_at IS NULL').bind(user.id).all<any>(),
    c.env.DB.prepare('SELECT * FROM transactions WHERE user_id = ? AND approval_status = ? AND deleted_at IS NULL AND occurred_at >= ?').bind(user.id, 'approved', `${monthPrefix}-01T00:00:00Z`).all<any>(),
    c.env.DB.prepare('SELECT COUNT(*) as cnt FROM pending_transactions WHERE user_id = ? AND status = ?').bind(user.id, 'pending').first<any>(),
    c.env.DB.prepare('SELECT * FROM events WHERE user_id = ? AND deleted_at IS NULL').bind(user.id).all<any>(),
    c.env.DB.prepare('SELECT * FROM thoughts WHERE user_id = ? AND is_archived = 0 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 5').bind(user.id).all<any>(),
    c.env.DB.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0').bind(user.id).first<any>(),
  ]);

  const targets = tgtRes.results ?? [];
  const activeTargets = targets.filter((t: any) => t.status === 'active');
  const completedTargets = targets.filter((t: any) => t.status === 'completed');
  const toPct = (t: any) => (t.target_value > 0 ? Math.min(100, Math.round((t.current_value / t.target_value) * 100)) : 0);
  const overallProgressPct = activeTargets.length ? Math.round(activeTargets.reduce((sum: number, t: any) => sum + toPct(t), 0) / activeTargets.length) : 0;

  let monthlyExpensesPaise = 0;
  let monthlyIncomePaise = 0;
  const dailyTotals = new Map<string, number>();
  for (const tx of txRes.results ?? []) {
    const dk = String(tx.occurred_at).slice(0, 10);
    if (tx.type === 'expense') {
      monthlyExpensesPaise += tx.amount_paise;
      dailyTotals.set(dk, (dailyTotals.get(dk) ?? 0) + tx.amount_paise);
    } else if (tx.type === 'refund') {
      monthlyExpensesPaise = Math.max(0, monthlyExpensesPaise - tx.amount_paise);
    } else if (tx.type === 'income') {
      monthlyIncomePaise += tx.amount_paise;
    }
  }

  const spendingTrend = Array.from({ length: 14 }, (_, idx) => {
    const d = new Date(Date.now() - (13 - idx) * 86_400_000);
    const key = getLocalDateStr(d, tz);
    return {
      date: key,
      label: new Intl.DateTimeFormat('en-IN', { timeZone: tz, day: 'numeric', month: 'short' }).format(d),
      amountPaise: dailyTotals.get(key) ?? 0,
    };
  });

  const upcomingEvents = (evRes.results ?? [])
    .filter((e: any) => !['rejected', 'missed', 'completed'].includes(e.status))
    .map((e: any) => {
      const daysRemaining = getDaysRemaining(e.application_deadline || e.event_start_date, tz);
      return {
        id: e.id,
        title: e.title,
        organization: e.organization,
        category: e.category,
        daysRemaining,
        urgency: getUrgency(daysRemaining),
      };
    })
    .sort((a: any, b: any) => (a.daysRemaining ?? 999999) - (b.daysRemaining ?? 999999))
    .slice(0, 5);

  const activityHeatmap = Array.from({ length: 112 }, (_, idx) => {
    const d = new Date(Date.now() - (111 - idx) * 86_400_000);
    return { date: getLocalDateStr(d, tz), count: 0, level: 0 };
  });

  return c.json({
    ok: true,
    data: {
      yearProgress,
      priorities: (prioRes.results ?? []).map((p: any) => ({
        id: p.id, date: p.date, title: p.title, completed: Boolean(p.completed), position: p.position, targetId: p.target_id,
      })),
      targets: {
        activeCount: activeTargets.length,
        completedCount: completedTargets.length,
        overallProgressPct,
        upcomingDeadlines: activeTargets
          .filter((t: any) => t.deadline)
          .sort((a: any, b: any) => String(a.deadline).localeCompare(String(b.deadline)))
          .slice(0, 4)
          .map((t: any) => ({ id: t.id, title: t.title, category: t.category, progressPct: toPct(t), deadline: t.deadline })),
      },
      finance: {
        monthLabel: new Intl.DateTimeFormat('en-IN', { timeZone: tz, month: 'long', year: 'numeric' }).format(new Date()),
        monthlyExpensesPaise,
        monthlyIncomePaise,
        savingsPaise: monthlyIncomePaise - monthlyExpensesPaise,
        monthlyBudgetPaise: s.monthly_budget_paise,
        remainingBudgetPaise: s.monthly_budget_paise - monthlyExpensesPaise,
        pendingCount: pendRes?.cnt ?? 0,
        spendingTrend,
      },
      upcomingEvents,
      recentThoughts: (thRes.results ?? []).map((th: any) => ({
        id: th.id, content: th.content, type: th.type, createdAt: th.created_at,
      })),
      activityHeatmap,
      unreadNotifications: notifRes?.cnt ?? 0,
      syncedAt: nowIso(),
    },
  });
});

// Priorities
app.post('/api/priorities', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as { title?: string };
  const title = (b.title ?? '').trim();
  if (!title) return c.json({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Title required.' } }, 400);
  const s = await ensureSettings(c.env.DB, user.id);
  const d = getLocalDateStr(new Date(), s.timezone || 'Asia/Kolkata');
  const existing = await c.env.DB.prepare('SELECT COUNT(*) as cnt FROM daily_priorities WHERE user_id = ? AND date = ?').bind(user.id, d).first<any>();
  if ((existing?.cnt ?? 0) >= 3) return c.json({ ok: false, error: { code: 'MAX_PRIORITIES_REACHED', message: "Today's Focus is limited to 3 priorities." } }, 400);
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare('INSERT INTO daily_priorities (id, user_id, date, title, completed, position, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)').bind(id, user.id, d, title, existing?.cnt ?? 0, now, now).run();
  return c.json({ ok: true, data: { id, date: d, title, completed: false, position: existing?.cnt ?? 0 } }, 201);
});

app.patch('/api/priorities/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as { completed?: boolean; title?: string };
  if (b.completed !== undefined) {
    await c.env.DB.prepare('UPDATE daily_priorities SET completed = ?, updated_at = ? WHERE id = ? AND user_id = ?').bind(b.completed ? 1 : 0, nowIso(), c.req.param('id'), user.id).run();
  }
  if (b.title !== undefined) {
    await c.env.DB.prepare('UPDATE daily_priorities SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').bind(b.title.trim(), nowIso(), c.req.param('id'), user.id).run();
  }
  return c.json({ ok: true, data: { updated: true } });
});

app.delete('/api/priorities/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('DELETE FROM daily_priorities WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).run();
  return c.json({ ok: true, data: { deleted: true } });
});

// Targets
app.get('/api/targets', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM targets WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC').bind(user.id).all<any>();
  return c.json({ ok: true, data: (res.results ?? []).map((t: any) => ({ id: t.id, title: t.title, category: t.category, targetValue: t.target_value, currentValue: t.current_value, unit: t.unit, deadline: t.deadline, status: t.status })) });
});

app.post('/api/targets', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as any;
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare('INSERT INTO targets (id, user_id, title, category, target_value, current_value, unit, deadline, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, String(b.title ?? '').trim(), b.category ?? 'Personal Development', Number(b.targetValue) || 100, Number(b.currentValue) || 0, b.unit ?? null, b.deadline ?? null, now, now).run();
  return c.json({ ok: true, data: { id } }, 201);
});

app.patch('/api/targets/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const fields: string[] = ['updated_at = ?'];
  const vals: any[] = [nowIso()];
  if (b.title !== undefined) { fields.push('title = ?'); vals.push(String(b.title).trim()); }
  if (b.category !== undefined) { fields.push('category = ?'); vals.push(b.category); }
  if (b.status !== undefined) { fields.push('status = ?'); vals.push(b.status); }
  if (b.targetValue !== undefined) { fields.push('target_value = ?'); vals.push(Number(b.targetValue)); }
  if (b.currentValue !== undefined) { fields.push('current_value = ?'); vals.push(Number(b.currentValue)); }
  if (b.unit !== undefined) { fields.push('unit = ?'); vals.push(b.unit || null); }
  if (b.deadline !== undefined) { fields.push('deadline = ?'); vals.push(b.deadline || null); }
  vals.push(c.req.param('id'), user.id);
  await c.env.DB.prepare(`UPDATE targets SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals).run();
  return c.json({ ok: true, data: { updated: true } });
});

app.delete('/api/targets/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('UPDATE targets SET deleted_at = ? WHERE id = ? AND user_id = ?').bind(nowIso(), c.req.param('id'), user.id).run();
  return c.json({ ok: true, data: { deleted: true } });
});

// Transactions
app.get('/api/transactions', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM transactions WHERE user_id = ? AND deleted_at IS NULL ORDER BY occurred_at DESC LIMIT 100').bind(user.id).all<any>();
  return c.json({ ok: true, data: (res.results ?? []).map((tx: any) => ({ id: tx.id, type: tx.type, amountPaise: tx.amount_paise, merchant: tx.merchant, category: tx.category, paymentMethod: tx.payment_method, source: tx.source, occurredAt: tx.occurred_at })) });
});

app.post('/api/transactions', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as any;
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare('INSERT INTO transactions (id, user_id, type, amount_paise, merchant, category, payment_method, source, approval_status, occurred_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, b.type ?? 'expense', Math.round(Number(b.amountPaise)), String(b.merchant ?? '').trim(), b.category ?? 'Other', b.paymentMethod ?? 'upi', 'manual', 'approved', b.occurredAt ?? now, now, now).run();
  return c.json({ ok: true, data: { id } }, 201);
});

app.patch('/api/transactions/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const fields: string[] = ['updated_at = ?'];
  const vals: any[] = [nowIso()];
  if (b.type !== undefined) { fields.push('type = ?'); vals.push(b.type); }
  if (b.amountPaise !== undefined) { fields.push('amount_paise = ?'); vals.push(Math.round(Number(b.amountPaise))); }
  if (b.merchant !== undefined) { fields.push('merchant = ?'); vals.push(String(b.merchant).trim()); }
  if (b.category !== undefined) { fields.push('category = ?'); vals.push(b.category); }
  if (b.paymentMethod !== undefined) { fields.push('payment_method = ?'); vals.push(b.paymentMethod); }
  if (b.occurredAt !== undefined) { fields.push('occurred_at = ?'); vals.push(b.occurredAt); }
  vals.push(c.req.param('id'), user.id);
  await c.env.DB.prepare(`UPDATE transactions SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals).run();
  return c.json({ ok: true, data: { updated: true } });
});

app.delete('/api/transactions/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('UPDATE transactions SET deleted_at = ? WHERE id = ? AND user_id = ?').bind(nowIso(), c.req.param('id'), user.id).run();
  return c.json({ ok: true, data: { deleted: true } });
});

// Events & 2027 Timeline Seed
app.get('/api/events', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM events WHERE user_id = ? AND deleted_at IS NULL ORDER BY application_deadline ASC, event_start_date ASC').bind(user.id).all<any>();
  return c.json({ ok: true, data: (res.results ?? []).map(serializeEvent) });
});

app.post('/api/events/seed-2027', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const existing = await c.env.DB.prepare('SELECT title FROM events WHERE user_id = ? AND deleted_at IS NULL').bind(user.id).all<any>();
  const titles = new Set((existing.results ?? []).map((r: any) => String(r.title).toLowerCase()));
  const now = nowIso();
  let added = 0;
  for (const item of DEFAULT_2027_TIMELINE) {
    if (titles.has(item.title.toLowerCase())) continue;
    await c.env.DB.prepare(
      'INSERT INTO events (id, user_id, title, organization, category, application_deadline, event_start_date, official_url, status, is_tentative, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(crypto.randomUUID(), user.id, item.title, item.organization, item.category, item.application_deadline, item.event_start_date, item.official_url, item.status, item.is_tentative, item.notes, now, now).run();
    added++;
  }
  return c.json({ ok: true, data: { added } }, 201);
});

app.post('/api/events', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as any;
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare(
    'INSERT INTO events (id, user_id, title, organization, category, application_deadline, event_start_date, official_url, status, is_tentative, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, String(b.title ?? '').trim(), b.organization ?? null, b.category ?? 'Open-source programs', b.applicationDeadline ?? null, b.eventStartDate ?? null, b.officialUrl ?? null, b.status ?? 'interested', b.isTentative ? 1 : 0, b.notes ?? null, now, now).run();
  const row = await c.env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first<any>();
  return c.json({ ok: true, data: serializeEvent(row) }, 201);
});

app.patch('/api/events/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const fields: string[] = ['updated_at = ?'];
  const vals: any[] = [nowIso()];
  const map: Record<string, string> = {
    title: 'title', organization: 'organization', category: 'category',
    applicationDeadline: 'application_deadline', eventStartDate: 'event_start_date',
    officialUrl: 'official_url', status: 'status', notes: 'notes',
  };
  for (const [k, col] of Object.entries(map)) {
    if (b[k] !== undefined) { fields.push(`${col} = ?`); vals.push(b[k] || null); }
  }
  if (b.isTentative !== undefined) { fields.push('is_tentative = ?'); vals.push(b.isTentative ? 1 : 0); }
  vals.push(c.req.param('id'), user.id);
  await c.env.DB.prepare(`UPDATE events SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals).run();
  const row = await c.env.DB.prepare('SELECT * FROM events WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).first<any>();
  return c.json({ ok: true, data: serializeEvent(row) });
});

app.delete('/api/events/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('UPDATE events SET deleted_at = ? WHERE id = ? AND user_id = ?').bind(nowIso(), c.req.param('id'), user.id).run();
  return c.json({ ok: true, data: { deleted: true } });
});

// Thoughts
app.get('/api/thoughts', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM thoughts WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100').bind(user.id).all<any>();
  return c.json({ ok: true, data: (res.results ?? []).map((th: any) => ({ id: th.id, content: th.content, type: th.type, wordCount: th.word_count, createdAt: th.created_at })) });
});

app.post('/api/thoughts', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as any;
  const content = String(b.content ?? '').trim();
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare('INSERT INTO thoughts (id, user_id, content, type, word_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, content, b.type ?? 'quick_note', countWords(content), now, now).run();
  return c.json({ ok: true, data: { id } }, 201);
});

app.patch('/api/thoughts/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const fields: string[] = ['updated_at = ?'];
  const vals: any[] = [nowIso()];
  if (b.content !== undefined) {
    const content = String(b.content).trim();
    fields.push('content = ?', 'word_count = ?');
    vals.push(content, countWords(content));
  }
  if (b.type !== undefined) { fields.push('type = ?'); vals.push(b.type); }
  if (b.isPinned !== undefined) { fields.push('is_pinned = ?'); vals.push(b.isPinned ? 1 : 0); }
  vals.push(c.req.param('id'), user.id);
  await c.env.DB.prepare(`UPDATE thoughts SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals).run();
  return c.json({ ok: true, data: { updated: true } });
});

app.delete('/api/thoughts/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('UPDATE thoughts SET deleted_at = ? WHERE id = ? AND user_id = ?').bind(nowIso(), c.req.param('id'), user.id).run();
  return c.json({ ok: true, data: { deleted: true } });
});

// Notifications
app.get('/api/notifications', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(user.id).all<any>();
  return c.json({ ok: true, data: (res.results ?? []).map((n: any) => ({ id: n.id, category: n.category, title: n.title, body: n.body, isRead: Boolean(n.is_read), createdAt: n.created_at })) });
});

app.post('/api/notifications/read-all', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').bind(user.id).run();
  return c.json({ ok: true, data: { readAll: true } });
});

// Pending Transactions & Gmail Automation
app.get('/api/pending-transactions', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM pending_transactions WHERE user_id = ? AND status = ? ORDER BY created_at DESC LIMIT 50').bind(user.id, 'pending').all<any>();
  return c.json({ ok: true, data: (res.results ?? []).map(serializePending) });
});

app.patch('/api/pending-transactions/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const b = (await c.req.json().catch(() => ({}))) as any;
  const fields: string[] = ['updated_at = ?'];
  const vals: any[] = [nowIso()];
  if (b.amountPaise !== undefined) { fields.push('amount_paise = ?'); vals.push(Math.round(Number(b.amountPaise))); }
  if (b.merchant !== undefined) { fields.push('merchant = ?'); vals.push(String(b.merchant).trim()); }
  if (b.category !== undefined) { fields.push('suggested_category = ?'); vals.push(b.category); }
  vals.push(c.req.param('id'), user.id);
  await c.env.DB.prepare(`UPDATE pending_transactions SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals).run();
  const row = await c.env.DB.prepare('SELECT * FROM pending_transactions WHERE id = ?').bind(c.req.param('id')).first<any>();
  return c.json({ ok: true, data: serializePending(row) });
});

app.post('/api/pending-transactions/:id/approve', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const row = await c.env.DB.prepare('SELECT * FROM pending_transactions WHERE id = ? AND user_id = ? AND status = ?').bind(c.req.param('id'), user.id, 'pending').first<any>();
  if (!row) return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'Pending transaction not found.' } }, 404);
  const now = nowIso();
  const txId = crypto.randomUUID();
  const txType = row.direction === 'credit' ? 'income' : row.direction === 'refund' ? 'refund' : 'expense';
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO transactions (id, user_id, type, amount_paise, merchant, category, payment_method, reference, source, approval_status, occurred_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(txId, user.id, txType, row.amount_paise, row.merchant || 'Unknown', row.suggested_category || 'Other', 'upi', row.utr_reference, 'gmail', 'approved', row.occurred_at || now, now, now),
    c.env.DB.prepare('UPDATE pending_transactions SET status = ?, updated_at = ? WHERE id = ?').bind('approved', now, row.id),
  ]);
  return c.json({ ok: true, data: { transactionId: txId } }, 201);
});

app.post('/api/pending-transactions/:id/ignore', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('UPDATE pending_transactions SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?').bind('ignored', nowIso(), c.req.param('id'), user.id).run();
  return c.json({ ok: true, data: { ignored: true } });
});

app.post('/api/pending-transactions/simulate', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const [sender, subject, body] = ANONYMIZED_SAMPLES[Math.floor(Math.random() * ANONYMIZED_SAMPLES.length)];
  const p = parseTransactionEmail(sender, subject, body);
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO pending_transactions (id, user_id, email_message_id, amount_paise, direction, merchant, upi_id, suggested_category, bank_name, masked_account, utr_reference, status, parse_confidence, occurred_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, user.id, `sim-${id}`, p.amountPaise, p.direction, p.merchant, p.upiId, p.suggestedCategory, p.bankName, p.maskedAccount, p.utrReference, 'pending', p.confidence, now, now, now),
    c.env.DB.prepare('INSERT INTO notifications (id, user_id, category, title, body, action_url, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)').bind(crypto.randomUUID(), user.id, 'transaction', `₹${(p.amountPaise ?? 0) / 100} paid to ${p.merchant ?? 'Unknown'}`, `Suggested category: ${p.suggestedCategory}`, '/expenses', now),
  ]);
  const row = await c.env.DB.prepare('SELECT * FROM pending_transactions WHERE id = ?').bind(id).first<any>();
  return c.json({ ok: true, data: serializePending(row) }, 201);
});

app.get('/api/gmail/status', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const conn = await c.env.DB.prepare('SELECT email, last_synced_at, is_active FROM gmail_connections WHERE user_id = ?').bind(user.id).first<any>();
  return c.json({
    ok: true,
    data: {
      oauthConfigured: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET && (c.env.ENCRYPTION_KEY ?? '').length === 64),
      connected: Boolean(conn && conn.is_active),
      email: conn?.email ?? null,
      lastSyncedAt: conn?.last_synced_at ?? null,
      supportedBanks: ['HDFC Bank', 'SBI', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank'],
      devSimulationEnabled: true,
    },
  });
});

app.get('/api/gmail/connect', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET || (c.env.ENCRYPTION_KEY ?? '').length !== 64) {
    return c.json({ ok: false, error: { code: 'GMAIL_NOT_CONFIGURED', message: 'Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and 64-char hex ENCRYPTION_KEY secrets.' } }, 503);
  }
  const { verifier, challenge } = await createPkcePair();
  const state = `${user.id}:${generateToken(16)}`;
  const appUrl = c.env.APP_URL ?? new URL(c.req.url).origin;
  const params = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: `${appUrl}/api/gmail/callback`,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/gmail.readonly openid email',
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  setCookie(c, 'orbit_gmail_state', state, { httpOnly: true, sameSite: 'Lax', secure: isSecureRequest(c), maxAge: 600, path: '/' });
  setCookie(c, 'orbit_gmail_verifier', verifier, { httpOnly: true, sameSite: 'Lax', secure: isSecureRequest(c), maxAge: 600, path: '/' });
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

// Secure Gmail sync helper:
// - Queries ONLY allowlisted official bank senders (never personal emails)
// - Skips any email containing OTP / CVV / PIN / statement / KYC / password
// - NEVER stores raw email subject or body in D1
// - Creates pending_transactions only (never auto-approves)
function decodeBase64UrlUtf8(data: string): string {
  try {
    const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function collectEmailTextParts(payload: any, plainParts: string[], htmlParts: string[]) {
  if (!payload) return;
  const mime = String(payload.mimeType ?? '').toLowerCase();
  if (payload.body?.data) {
    const decoded = decodeBase64UrlUtf8(String(payload.body.data));
    if (mime === 'text/plain' || !mime) plainParts.push(decoded);
    else if (mime === 'text/html') htmlParts.push(decoded);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      collectEmailTextParts(part, plainParts, htmlParts);
    }
  }
}

function extractTextFromGmailPayload(payload: any): string {
  const plainParts: string[] = [];
  const htmlParts: string[] = [];
  collectEmailTextParts(payload, plainParts, htmlParts);
  const plain = plainParts.join('\n').trim();
  if (plain) return plain;
  const html = htmlParts.join('\n').trim();
  return html ? stripHtmlToText(html) : '';
}

async function ensureProcessedEmailsTable(db: D1Database) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS processed_emails (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        message_id TEXT NOT NULL,
        status TEXT NOT NULL,
        processed_at TEXT NOT NULL,
        UNIQUE(user_id, message_id)
      )`
    )
    .run();
}

async function syncUserGmail(
  env: Env,
  userId: string
): Promise<{ added: number; skippedSensitive: number; checked: number; error?: string }> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || (env.ENCRYPTION_KEY ?? '').length !== 64) {
    return { added: 0, skippedSensitive: 0, checked: 0, error: 'Gmail OAuth or ENCRYPTION_KEY not configured.' };
  }
  await ensureProcessedEmailsTable(env.DB);

  const conn = await env.DB.prepare('SELECT * FROM gmail_connections WHERE user_id = ? AND is_active = 1')
    .bind(userId)
    .first<any>();
  if (!conn) return { added: 0, skippedSensitive: 0, checked: 0, error: 'Gmail is not connected.' };

  const refreshToken = await decryptSecret(conn.encrypted_refresh_token, env.ENCRYPTION_KEY!);
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    return {
      added: 0,
      skippedSensitive: 0,
      checked: 0,
      error: `Google token refresh failed (${tokenRes.status}). Try disconnecting & reconnecting Gmail. ${errText.slice(0, 120)}`,
    };
  }
  const { access_token: accessToken } = (await tokenRes.json()) as { access_token?: string };
  if (!accessToken) return { added: 0, skippedSensitive: 0, checked: 0, error: 'Missing Google access token.' };

  // Strict bank domain allowlist query — covers both .bank.in and legacy bank domains
  const q = `from:(${BANK_ALLOWED_DOMAINS.join(' OR ')}) newer_than:7d`;
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=20&q=${encodeURIComponent(q)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!listRes.ok) {
    const errText = await listRes.text().catch(() => '');
    return {
      added: 0,
      skippedSensitive: 0,
      checked: 0,
      error: `Gmail API returned ${listRes.status}. Make sure Gmail API is enabled in Google Cloud Console. ${errText.slice(0, 120)}`,
    };
  }
  const listData = (await listRes.json()) as { messages?: Array<{ id: string }> };
  const messages = listData.messages ?? [];

  let added = 0;
  let skippedSensitive = 0;
  let checked = 0;
  const now = nowIso();

  for (const m of messages) {
    const already = await env.DB.prepare('SELECT id, status FROM processed_emails WHERE user_id = ? AND message_id = ?')
      .bind(userId, m.id)
      .first<{ id: string; status: string }>();
    // Allow re-checking previously unparsed emails after parser upgrades, but never re-add parsed/sensitive
    if (already && already.status !== 'skipped_unparsed') continue;

    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=full`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!msgRes.ok) continue;
    checked++;
    const msg = (await msgRes.json()) as { payload?: any };
    const headers: Array<{ name: string; value: string }> = msg.payload?.headers ?? [];
    const fromHeader = headers.find((h) => h.name.toLowerCase() === 'from')?.value ?? '';
    const subject = headers.find((h) => h.name.toLowerCase() === 'subject')?.value ?? '';

    if (!isAllowedBankSender(fromHeader)) {
      await env.DB.prepare('INSERT OR REPLACE INTO processed_emails (id, user_id, message_id, status, processed_at) VALUES (?, ?, ?, ?, ?)')
        .bind(already?.id ?? crypto.randomUUID(), userId, m.id, 'skipped_sender', now)
        .run();
      continue;
    }

    const bodyText = extractTextFromGmailPayload(msg.payload);

    // Hard sensitive-data guard: NEVER parse or store OTPs, CVVs, PINs, passwords, statements, KYC
    if (isSensitiveEmail(subject, bodyText)) {
      skippedSensitive++;
      await env.DB.prepare('INSERT OR REPLACE INTO processed_emails (id, user_id, message_id, status, processed_at) VALUES (?, ?, ?, ?, ?)')
        .bind(already?.id ?? crypto.randomUUID(), userId, m.id, 'skipped_sensitive', now)
        .run();
      continue;
    }

    const parsed = parseTransactionEmail(fromHeader, subject, bodyText);
    if (!parsed.amountPaise || parsed.direction === 'unknown') {
      await env.DB.prepare('INSERT OR REPLACE INTO processed_emails (id, user_id, message_id, status, processed_at) VALUES (?, ?, ?, ?, ?)')
        .bind(already?.id ?? crypto.randomUUID(), userId, m.id, 'skipped_unparsed', now)
        .run();
      continue;
    }

    // Deduplicate by UTR reference across both pending and approved transactions
    if (parsed.utrReference) {
      const dupPending = await env.DB.prepare('SELECT id FROM pending_transactions WHERE user_id = ? AND utr_reference = ?')
        .bind(userId, parsed.utrReference)
        .first();
      const dupTx = await env.DB.prepare('SELECT id FROM transactions WHERE user_id = ? AND reference = ? AND deleted_at IS NULL')
        .bind(userId, parsed.utrReference)
        .first();
      if (dupPending || dupTx) {
        await env.DB.prepare('INSERT OR REPLACE INTO processed_emails (id, user_id, message_id, status, processed_at) VALUES (?, ?, ?, ?, ?)')
          .bind(already?.id ?? crypto.randomUUID(), userId, m.id, 'duplicate_utr', now)
          .run();
        continue;
      }
    }

    const pendingId = crypto.randomUUID();
    const alertTitle = `₹${parsed.amountPaise / 100} paid to ${parsed.merchant ?? 'Unknown'}`;
    const alertBody = `Suggested category: ${parsed.suggestedCategory}${parsed.bankName ? ` · ${parsed.bankName}` : ''}`;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO pending_transactions
         (id, user_id, email_message_id, amount_paise, direction, merchant, upi_id, suggested_category, bank_name, masked_account, utr_reference, status, parse_confidence, occurred_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`
      ).bind(
        pendingId, userId, m.id, parsed.amountPaise, parsed.direction, parsed.merchant,
        parsed.upiId, parsed.suggestedCategory, parsed.bankName, parsed.maskedAccount,
        parsed.utrReference, parsed.confidence, now, now, now
      ),
      env.DB.prepare(
        `INSERT INTO notifications (id, user_id, category, title, body, action_url, is_read, created_at)
         VALUES (?, ?, 'transaction', ?, ?, '/expenses', 0, ?)`
      ).bind(crypto.randomUUID(), userId, alertTitle, alertBody, now),
      env.DB.prepare('INSERT OR REPLACE INTO processed_emails (id, user_id, message_id, status, processed_at) VALUES (?, ?, ?, ?, ?)')
        .bind(already?.id ?? crypto.randomUUID(), userId, m.id, 'parsed', now),
    ]);
    await sendPushToUser(env, userId, {
      title: alertTitle,
      body: alertBody,
      url: '/expenses',
      tag: `orbit-tx-${pendingId}`,
    });
    added++;
  }

  await env.DB.prepare('UPDATE gmail_connections SET last_synced_at = ?, updated_at = ? WHERE user_id = ?')
    .bind(now, now, userId)
    .run();

  return { added, skippedSensitive, checked };
}

app.post('/api/gmail/sync', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const result = await syncUserGmail(c.env, user.id);
  return c.json({ ok: true, data: result });
});

app.get('/api/gmail/callback', async (c) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const expState = getCookie(c, 'orbit_gmail_state');
  const verifier = getCookie(c, 'orbit_gmail_verifier');
  const appUrl = c.env.APP_URL ?? new URL(c.req.url).origin;
  if (!code || !state || state !== expState || !verifier) return c.redirect(`${appUrl}/settings?gmail=error`);

  const userId = state.split(':')[0];
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: c.env.GOOGLE_CLIENT_ID ?? '', client_secret: c.env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: `${appUrl}/api/gmail/callback`, grant_type: 'authorization_code', code_verifier: verifier,
    }),
  });
  const tokens = (await tokenRes.json().catch(() => ({}))) as { refresh_token?: string; access_token?: string };
  if (!tokens.refresh_token || !tokens.access_token) return c.redirect(`${appUrl}/settings?gmail=error`);

  // Fetch actual connected Gmail address (never store anything else from profile)
  let email = 'connected@gmail.com';
  const uiRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (uiRes.ok) {
    const profile = (await uiRes.json()) as { email?: string };
    if (profile.email) email = profile.email;
  }

  const encrypted = await encryptSecret(tokens.refresh_token, c.env.ENCRYPTION_KEY ?? '');
  const now = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO gmail_connections (id, user_id, email, encrypted_refresh_token, scope, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'https://www.googleapis.com/auth/gmail.readonly', 1, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, encrypted_refresh_token = excluded.encrypted_refresh_token, is_active = 1, updated_at = excluded.updated_at`
  ).bind(crypto.randomUUID(), userId, email, encrypted, now, now).run();

  deleteCookie(c, 'orbit_gmail_state', { path: '/' });
  deleteCookie(c, 'orbit_gmail_verifier', { path: '/' });
  return c.redirect(`${appUrl}/settings?gmail=connected`);
});

app.post('/api/gmail/disconnect', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const conn = await c.env.DB.prepare('SELECT encrypted_refresh_token FROM gmail_connections WHERE user_id = ?')
    .bind(user.id)
    .first<any>();

  // Revoke token directly with Google before deleting locally
  if (conn?.encrypted_refresh_token && (c.env.ENCRYPTION_KEY ?? '').length === 64) {
    try {
      const token = await decryptSecret(conn.encrypted_refresh_token, c.env.ENCRYPTION_KEY!);
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
    } catch {
      // Still delete locally even if revocation network call fails
    }
  }

  await c.env.DB.prepare('DELETE FROM gmail_connections WHERE user_id = ?').bind(user.id).run();
  return c.json({ ok: true, data: { disconnected: true } });
});

// Lending & Borrowing (separate from expenses)
let loansTableEnsured = false;
async function ensureLoansTable(db: D1Database) {
  if (loansTableEnsured) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS loans (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        direction TEXT NOT NULL,
        person_name TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        reason TEXT,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        settled_at TEXT,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_loans_user_status ON loans(user_id, status)'),
  ]);
  loansTableEnsured = true;
}

function serializeLoan(r: any) {
  return {
    id: r.id,
    direction: r.direction,
    personName: r.person_name,
    amountPaise: r.amount_paise,
    reason: r.reason,
    dueDate: r.due_date,
    status: r.status,
    settledAt: r.settled_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

app.get('/api/loans', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await ensureLoansTable(c.env.DB);
  const res = await c.env.DB.prepare('SELECT * FROM loans WHERE user_id = ? AND deleted_at IS NULL ORDER BY status ASC, created_at DESC').bind(user.id).all<any>();
  return c.json({ ok: true, data: (res.results ?? []).map(serializeLoan) });
});

app.post('/api/loans', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await ensureLoansTable(c.env.DB);
  const b = (await c.req.json().catch(() => ({}))) as any;
  const personName = String(b.personName ?? '').trim();
  const amountPaise = Math.round(Number(b.amountPaise));
  if (!personName || !Number.isFinite(amountPaise) || amountPaise <= 0) {
    return c.json({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Valid person name and amount are required.' } }, 400);
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  await c.env.DB.prepare(
    'INSERT INTO loans (id, user_id, direction, person_name, amount_paise, reason, due_date, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, b.direction === 'borrowed' ? 'borrowed' : 'lent', personName, amountPaise, b.reason ? String(b.reason).trim() : null, b.dueDate || null, 'open', now, now).run();
  const row = await c.env.DB.prepare('SELECT * FROM loans WHERE id = ?').bind(id).first<any>();
  return c.json({ ok: true, data: serializeLoan(row) }, 201);
});

app.patch('/api/loans/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await ensureLoansTable(c.env.DB);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const fields: string[] = ['updated_at = ?'];
  const vals: any[] = [nowIso()];
  if (b.direction !== undefined) { fields.push('direction = ?'); vals.push(b.direction); }
  if (b.personName !== undefined) { fields.push('person_name = ?'); vals.push(String(b.personName).trim()); }
  if (b.amountPaise !== undefined) { fields.push('amount_paise = ?'); vals.push(Math.round(Number(b.amountPaise))); }
  if (b.reason !== undefined) { fields.push('reason = ?'); vals.push(b.reason ? String(b.reason).trim() : null); }
  if (b.dueDate !== undefined) { fields.push('due_date = ?'); vals.push(b.dueDate || null); }
  if (b.status !== undefined) {
    fields.push('status = ?', 'settled_at = ?');
    vals.push(b.status, b.status === 'settled' ? nowIso() : null);
  }
  vals.push(c.req.param('id'), user.id);
  await c.env.DB.prepare(`UPDATE loans SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals).run();
  const row = await c.env.DB.prepare('SELECT * FROM loans WHERE id = ?').bind(c.req.param('id')).first<any>();
  return c.json({ ok: true, data: serializeLoan(row) });
});

app.delete('/api/loans/:id', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await ensureLoansTable(c.env.DB);
  await c.env.DB.prepare('UPDATE loans SET deleted_at = ? WHERE id = ? AND user_id = ?').bind(nowIso(), c.req.param('id'), user.id).run();
  return c.json({ ok: true, data: { deleted: true } });
});

// Background Web Push helpers & routes
async function ensurePushTable(db: D1Database) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT UNIQUE NOT NULL,
        p256dh_key TEXT NOT NULL,
        auth_key TEXT NOT NULL,
        device_label TEXT,
        created_at TEXT NOT NULL
      )`
    )
    .run();
}

async function sendPushToUser(
  env: Env,
  userId: string,
  payload: { title: string; body: string; url?: string; tag?: string }
): Promise<{ sent: number; failed: number }> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { sent: 0, failed: 0 };
  }
  await ensurePushTable(env.DB);
  const subs = await env.DB.prepare('SELECT id, endpoint, p256dh_key, auth_key FROM push_subscriptions WHERE user_id = ?')
    .bind(userId)
    .all<any>();

  let sent = 0;
  let failed = 0;
  for (const sub of subs.results ?? []) {
    try {
      const result = await sendWebPush(sub, payload, {
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
        subject: env.VAPID_SUBJECT || 'mailto:orbit@example.com',
      });
      if (result.ok) sent++;
      else {
        failed++;
        if (result.expired) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
        }
      }
    } catch {
      failed++;
    }
  }
  return { sent, failed };
}

app.get('/api/push/vapid-key', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await ensurePushTable(c.env.DB);
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) as cnt FROM push_subscriptions WHERE user_id = ?')
    .bind(user.id)
    .first<{ cnt: number }>();
  return c.json({
    ok: true,
    data: {
      configured: Boolean(c.env.VAPID_PUBLIC_KEY && c.env.VAPID_PRIVATE_KEY),
      publicKey: c.env.VAPID_PUBLIC_KEY || null,
      subscribedDevices: countRow?.cnt ?? 0,
    },
  });
});

app.post('/api/push/subscribe', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  await ensurePushTable(c.env.DB);
  const b = (await c.req.json().catch(() => ({}))) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
    deviceLabel?: string;
  };
  if (!b.endpoint || !b.keys?.p256dh || !b.keys?.auth) {
    return c.json({ ok: false, error: { code: 'INVALID_SUBSCRIPTION', message: 'Invalid push subscription.' } }, 400);
  }
  await c.env.DB.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh_key, auth_key, device_label, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh_key = excluded.p256dh_key, auth_key = excluded.auth_key`
  )
    .bind(crypto.randomUUID(), user.id, b.endpoint, b.keys.p256dh, b.keys.auth, b.deviceLabel ?? 'Device', nowIso())
    .run();
  return c.json({ ok: true, data: { subscribed: true } }, 201);
});

app.post('/api/push/test', async (c) => {
  const user = requireAuth(c);
  if (user instanceof Response) return user;
  const res = await sendPushToUser(c.env, user.id, {
    title: 'Orbit Background Push Active',
    body: 'You will now receive 6:00 PM & 10:00 PM reminders even when Orbit is closed.',
    url: '/expenses',
    tag: 'orbit-test-push',
  });
  return c.json({ ok: true, data: res });
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        // 1. Daily 6:00 PM IST (12:30 UTC) and 10:00 PM IST (16:30 UTC) reminder
        // for any remaining unreviewed pending transactions.
        if (controller.cron === '30 12 * * *' || controller.cron === '30 16 * * *') {
          const slotLabel = controller.cron === '30 12 * * *' ? '6:00 PM' : '10:00 PM';
          const counts = await env.DB.prepare(
            `SELECT user_id, COUNT(*) AS cnt
             FROM pending_transactions
             WHERE status = 'pending'
             GROUP BY user_id`
          ).all<{ user_id: string; cnt: number }>();

          const now = nowIso();
          for (const row of counts.results ?? []) {
            if (!row.cnt) continue;
            const title = `${slotLabel} Reminder: ${row.cnt} pending ${row.cnt === 1 ? 'transaction' : 'transactions'}`;
            const body = 'Review and add or ignore your remaining transactions for today.';
            await env.DB.prepare(
              `INSERT INTO notifications (id, user_id, category, title, body, action_url, is_read, created_at)
               VALUES (?, ?, 'transaction', ?, ?, '/expenses', 0, ?)`
            )
              .bind(crypto.randomUUID(), row.user_id, title, body, now)
              .run();
            await sendPushToUser(env, row.user_id, {
              title,
              body,
              url: '/expenses',
              tag: `orbit-reminder-${slotLabel}`,
            });
          }
          return;
        }

        // 2. Every 15 minutes: poll connected Gmail accounts (allowlisted bank senders only)
        const res = await env.DB.prepare('SELECT user_id FROM gmail_connections WHERE is_active = 1').all<{ user_id: string }>();
        for (const row of res.results ?? []) {
          try {
            await syncUserGmail(env, row.user_id);
          } catch {
            // Never log sensitive email data
          }
        }
      })()
    );
  },
};
