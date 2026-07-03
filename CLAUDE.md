# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

TCF Automation Intake Dashboard — an internal Flask + SQLite + vanilla-JS app for collecting and triaging AI automation ideas. Public intake form at `/`, view-only board at `/board`, session-authenticated admin dashboard at `/dashboard`, per-idea whiteboard at `/whiteboard/<id>`.

## Commands

```bash
# Setup
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt          # Flask, msal, pytest

# Run locally (debug mode; DB and uploads/ auto-created)
python app.py                            # default port 5066 (TCF_DASHBOARD_PORT to override)

# Tests
python -m pytest tests/ -q               # full suite
python -m pytest tests/test_notes.py -q  # one file
python -m pytest tests/test_notes.py::test_create_note -q  # one test

# Seed demo timeline dates (matches ideas by title; idempotent)
python seed_timeline_dates.py
```

There is no linter, formatter config, or frontend build step — the JS is served as-is.

Note: importing `app.py` has side effects — `init_db()` runs at import time (both under `python app.py` and under WSGI/pytest), creating `ideas.db` and `uploads/` in the project root. Tests avoid touching the real DB by monkeypatching `app_module.DB_PATH` before calling `init_db()` (see `tests/conftest.py`), but a stray `ideas.db` may still appear in the repo root after running tests; it is gitignored.

## Architecture

### Backend: one file

`app.py` (~1,800 lines) is the entire backend: config, schema, auth, and every route.

- **Database**: SQLite via raw `sqlite3` (no ORM). Schema lives in `init_db()` as `CREATE TABLE IF NOT EXISTS` statements. Migrations are additive-only: `ensure_idea_columns()` / `ensure_user_columns()` inspect `PRAGMA table_info` and `ALTER TABLE ... ADD COLUMN` anything missing, so old production databases upgrade themselves on restart. To add a field: add it to the `CREATE TABLE`, add it to the relevant `ensure_*_columns()` dict, expose it in `idea_to_dict()`, and accept/validate it in `update_idea()`.
- **Tables**: `ideas` (core entity), `idea_images`, `idea_notes` (progress notes), `idea_milestones`, `idea_votes`, `subtasks` + `subtask_dependencies`, `saved_filters`, `whiteboard_state`, `users`, `audit_logs`, `settings` (key/value, e.g. hourly rate).
- **Auth**: Flask session cookies. Two decorators — `@login_required` and `@admin_required`. Both return JSON 401/403 for `/api/*` paths and redirect for page routes. Roles are `admin` and `viewer`. A default admin is seeded from `TCF_ADMIN_EMAIL` / `TCF_ADMIN_PASSWORD` on startup. Optional Microsoft Entra ID SSO via `msal` is gated behind `TCF_SSO_ENABLED` + related env vars; `TCF_SSO_ADMINS` grants admin role by email.
- **Audit trail**: mutating admin actions call `log_audit(conn, action, ...)`. New admin write endpoints should do the same.
- **Route conventions**: public endpoints (`POST /api/ideas`, `GET /api/public-ideas`, `GET /api/card-style`) take no auth; reads generally need `@login_required`; writes need `@admin_required`. See README.md for the endpoint list.
- App runs behind a reverse proxy in production — `ProxyFix` is applied and templates receive `app_root=request.script_root`, surfaced to JS as `window.APP_ROOT`. Always prefix fetch URLs in JS with `API_BASE` (`window.APP_ROOT || ""`).

### Frontend: shared ES-module rendering library

No framework, no bundler. Jinja templates in `templates/` load ES modules from `static/`.

- `static/shared.js` (~2,900 lines) is the heart of the frontend. It exports the domain constants (`STATUS_ORDER`, `STATUS_LABELS/COLORS`, `PHASE_*` for the six project-delivery workflow phases, `STAGE_*`/health helpers for RAG status) and every view renderer: `renderBoard`, `renderTimeline`, `renderWorkflow`, `renderProgress`, `renderExecutive` (the admin "Dashboard" tab), plus `openLightbox` (the idea detail/edit modal), `createFilterBar`, `createViewTabs`, `applyFilters`, and `showUndoToast`.
- `static/dashboard.js` (admin, editable) and `static/board.js` (public, read-only) are thin page controllers: they fetch data, hold state, and dispatch to `shared.js` renderers based on `currentFilter.viewMode`. The same renderers serve both pages with an `editable` flag — new view features should follow this pattern (implement in `shared.js`, wire up in both controllers) so admin and public views stay in sync.
- `static/intake.js` handles the public submit form; `static/whiteboard.js` is the standalone per-idea whiteboard.
- Status pipeline order is duplicated between backend (`STATUS_ORDER` in `app.py`) and frontend (`STATUS_ORDER` in `shared.js`) — keep them in sync when changing statuses.

### Design system

`.impeccable.md` defines the visual direction and must be respected for any UI work: dark true-neutral monochrome backgrounds (#0e0e0e → #2a2a2a), amber accent `#e8a42a` used sparingly, semantic pill colors, Syne (display) / Epilogue (body) / JetBrains Mono (meta) typography, no glow/bloom effects, restrained staggered-entrance animations. All styles live in `static/styles.css`.

## Testing conventions

Tests use Flask's test client via fixtures in `tests/conftest.py`:

- `client` — fresh temp SQLite DB per test (monkeypatched `DB_PATH`), unauthenticated.
- `admin_client` — same client with an admin session injected via `session_transaction()` (no login flow needed).
- `idea_id` — creates a test idea and returns its id.

New endpoint tests should build on these fixtures rather than seeding auth or DBs by hand.

## Deployment and repo-root artifacts

Production runs on a home server ("megaman") at `/home/marcie/automation-ideas-dashboard`; deploys are manual file copies over sshfs followed by a Flask restart — there is no CI/CD. This explains several tracked artifacts you should generally leave alone and never treat as source of truth:

- `_deploy-progress-tab/` — a one-off migration kit (backup/verify/rollback scripts + MIGRATION.md) for a past deploy.
- `_backups/` — pre-deploy snapshots of app files.
- `ideas.db.backup_*` — production DB snapshots.
- `*.bak` files in `templates/` and `static/` — manual pre-edit backups.
- `marcie@bender:` directory — an accidental scp artifact (a copied bare repo), not code.

Live data (`ideas.db`, `uploads/`) is gitignored; do not commit databases or uploads.

## Docs

`docs/superpowers/plans/` and `docs/superpowers/specs/` hold dated design/implementation plans for past features (dashboard overhaul, timeline view, whiteboard, critique fixes) — useful background when modifying those areas.

## Known quirks

- README says the app runs on port 5055; the current default in `app.py` is **5066**.
- `datetime.utcnow()` is used for timestamps (`now_iso()`), stored as ISO strings with a `Z` suffix.
- The admin landing view is the "Dashboard" tab (`renderExecutive`), which is hidden from the public board.
