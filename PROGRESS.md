# Orbit — Progress Tracker (FastAPI + Next.js)

## Phase Status

| Phase | Name | Status | Notes |
|---|---|---|---|
| 1 | Foundation | **Completed** | Migrated server to FastAPI + SQLAlchemy and client to Next.js 15 App Router — all tests and build pass |
| 2 | Targets | Pending | Full CRUD, milestones, habits, streaks, views |
| 3 | Thoughts | Pending | Markdown editor, autosave, focus mode, tags, E2EE |
| 4 | Expenses | Pending | Transactions, budgets, approval inbox, CSV |
| 5 | Timeline | Pending | Opportunities, calendar, checklists, ICS export |
| 6 | Automation | **Completed** | Indian bank email parser (HDFC/SBI/ICICI/Axis/Kotak), Gmail OAuth `gmail.readonly`, Approval Inbox, floating Add Expense pop-up notification |
| 7 | Insights | Pending | Weekly/monthly reviews, Year in Review |
| 8 | Production | Pending | Security audit, E2E tests, deployment docs |

## Phase 1 Checklist

- [x] FastAPI backend scaffolded in `server/` (`pyproject.toml`, `requirements.txt`, `uv` venv)
- [x] SQLAlchemy async ORM models, Pydantic v2 schemas, AES-GCM & PKCE helpers
- [x] Modular routers: `/api/auth`, `/api/dashboard`, `/api/settings`, `/api/priorities`, `/api/targets`, `/api/transactions`, `/api/events`, `/api/thoughts`, `/api/notifications`, `/api/sync/push`
- [x] FastAPI pytest suite passing (4/4)
- [x] Next.js 15 App Router client scaffolded in `client/` with `/api/*` proxy rewrite
- [x] Design system, collapsible desktop sidebar, mobile bottom nav, FAB, `Cmd/Ctrl+K` palette, QuickAdd bottom sheet
- [x] All 8 App Router pages built and wired to live FastAPI endpoints
- [x] Next.js `npm run typecheck` and `npm run build` verified (11/11 pages, 0 errors)
