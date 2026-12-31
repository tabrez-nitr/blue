# Orbit — Implementation Plan (FastAPI + Next.js)

Personal life management Progressive Web App (PWA) for 2027 and beyond.

## Architecture Overview

```
orbit (root)
├── client/                  # Next.js 15 (App Router) + TypeScript + Tailwind CSS v4
│   ├── public/              # Icons, manifest.json, offline.html
│   └── src/
│       ├── app/             # 8 routes (/, /targets, /expenses, /timeline, /thoughts, /insights, /settings, /notifications)
│       ├── components/      # Orbit UI primitives, AppShell, CommandPalette, QuickAddSheet, Providers
│       ├── lib/             # API client, Dexie IndexedDB cache, shared types & INR/IST helpers
│       └── stores/          # Zustand UI store (theme, sidebar, palette, privacy, online status)
├── server/                  # FastAPI + SQLAlchemy 2.0 (async) + Pydantic v2 + SQLite/Postgres
│   ├── app/
│   │   ├── config.py        # Pydantic Settings (.env)
│   │   ├── database.py      # Async engine & session factory
│   │   ├── models.py        # Normalized SQLAlchemy ORM models (integer paise, UTC ISO timestamps)
│   │   ├── schemas.py       # Pydantic v2 validation schemas
│   │   ├── deps.py          # Cookie session auth, CSRF protection, user settings initializer
│   │   ├── utils.py         # PKCE, AES-GCM encryption, INR/IST/year-progress helpers
│   │   ├── routers/         # Modular FastAPI routers (auth, dashboard, orbit CRUD/sync)
│   │   └── main.py          # App entry, CORS, security headers, exception handlers
│   └── tests/               # pytest + httpx async test suite
├── .env.example
├── PLAN.md
└── PROGRESS.md
```

## Key Technical Decisions

1. **Same-Origin API Proxying**: Next.js `next.config.ts` rewrites `/api/:path*` to FastAPI (`http://127.0.0.1:8000`), keeping `HttpOnly; SameSite=Lax` session cookies clean in both local dev and production.
2. **Database Portability**: SQLAlchemy 2.0 async defaults to `sqlite+aiosqlite:///./orbit.db` locally and seamlessly switches to PostgreSQL (`postgresql+asyncpg://...`) in production via `DATABASE_URL`.
3. **Monetary Precision**: All financial values stored strictly as **integer paise** (e.g., `₹240` = `24000`).
4. **Security**: Google OAuth 2.0 with PKCE + state verification, fail-closed `ALLOWED_EMAILS` allowlist, AES-GCM encryption for future Gmail refresh tokens, dev login strictly gated behind `ENVIRONMENT=development`.
