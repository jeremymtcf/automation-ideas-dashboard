# Dashboard Overhaul — Collapsed Cards, Lightbox, Schedule, Filters, Progress Tracker

**Date:** 2026-04-13
**Status:** Approved

## Overview

Transform the TCF Automation Ideas Dashboard from a basic kanban with large summary cards into a dense, filterable project management tool. Cards collapse to mini-summaries and expand into a detail lightbox. A 10-status pipeline replaces the existing 6-status model. Jira-style filtering, tag-based categorization, milestone-based scheduling, and an always-visible progress tracker round out the feature set.

## Architecture Decision

**Approach: Shared ES Module** — Extract shared rendering logic (cards, lightbox, filters, progress bar) into `static/shared.js` as a browser-native ES module. `board.js` and `dashboard.js` become thin orchestrators that import from `shared.js`. No build step, no framework, no new dependencies beyond Flask.

## 1. Status Pipeline

### 10-Status Model

```
submitted → in_discovery → ideation → planned → pending_approval →
started → in_progress → in_testing → completed

                    ↘ abandoned (off-ramp from any stage)
```

**Statuses and display colors:**

| Key               | Label              | Color   |
|-------------------|--------------------|---------|
| submitted         | Submitted          | #6a6a68 |
| in_discovery      | In Discovery       | #4080ff |
| ideation          | Ideation           | #9870f0 |
| planned           | Planned            | #e8a42a |
| pending_approval  | Pending Approval   | #f0c040 |
| started           | Started            | #f07830 |
| in_progress       | In Progress        | #ff8c42 |
| in_testing        | In Testing         | #40c8c8 |
| completed         | Completed          | #38c87a |
| abandoned         | Abandoned          | #e05555 |

**Transition rules:** Flexible — admin can move an idea to any status at any time. The numbered order defines default column layout and progress tracker display only.

## 2. Database Schema Changes

### Modified table: `ideas`

New columns added via `ALTER TABLE`:

| Column          | Type | Notes                                      |
|-----------------|------|--------------------------------------------|
| assignee_email  | TEXT | Nullable, free-text (not FK to users)      |
| start_date      | TEXT | ISO date (YYYY-MM-DD), when work begins    |
| target_date     | TEXT | ISO date (YYYY-MM-DD), target completion   |
| tags            | TEXT | JSON array as string, e.g. `["api","ux"]`  |

### New table: `idea_milestones`

```sql
CREATE TABLE IF NOT EXISTS idea_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idea_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    reached_at TEXT NOT NULL,
    set_by_email TEXT,
    FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
);
```

Inserted automatically on every status change via `PATCH /api/ideas/<id>`. Records when the idea entered each phase and who moved it.

### New table: `saved_filters`

```sql
CREATE TABLE IF NOT EXISTS saved_filters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    filter_config TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
```

`filter_config` is a JSON blob containing the full filter state (search text, selected dropdowns, active tags, date range, grouping mode).

### Migration on Startup

- Add new columns to `ideas` using existing `ALTER TABLE ... ADD COLUMN` pattern (check column existence first via `PRAGMA table_info`)
- Create new tables with `IF NOT EXISTS`
- Migrate `triage` → `in_discovery`: `UPDATE ideas SET status = 'in_discovery' WHERE status = 'triage'`
- Extend `DEFAULT_CARD_STYLE_CONFIG` with colors for all 10 statuses
- Existing card style settings in DB get merged with new defaults (existing customized colors preserved)
- No retroactive milestones for existing ideas

## 3. API Changes

### Modified Endpoints

**`PATCH /api/ideas/<id>`** — Extended payload accepts:

| Field          | Type     | Notes                                  |
|----------------|----------|----------------------------------------|
| assigneeEmail  | string   | Maps to `assignee_email` column        |
| startDate      | string   | ISO date or empty string to clear      |
| targetDate     | string   | ISO date or empty string to clear      |
| tags           | string[] | Full replacement of tags array         |

When `status` changes, a row is inserted into `idea_milestones` with the new status, current timestamp, and acting user's email.

**`GET /api/ideas`** and **`GET /api/public-ideas`** — Response shape extended:

```json
{
  "id": 1,
  "title": "...",
  "assigneeEmail": "jane@tcf.local",
  "startDate": "2026-04-01",
  "targetDate": "2026-05-15",
  "tags": ["api", "quick-win"],
  "...existing fields..."
}
```

### New Endpoints

| Method | Route                        | Auth  | Purpose                              |
|--------|------------------------------|-------|--------------------------------------|
| GET    | /api/ideas/<id>/milestones   | Login | Milestone timeline for one idea      |
| GET    | /api/tags                    | Login | All unique tags (for autocomplete)   |
| GET    | /api/filters                 | Login | List current user's saved presets    |
| POST   | /api/filters                 | Login | Save a filter preset                 |
| DELETE | /api/filters/<id>            | Login | Delete a saved filter preset         |

**`GET /api/ideas/<id>/milestones` response:**
```json
{
  "milestones": [
    { "id": 1, "status": "submitted", "reachedAt": "2026-03-01T10:00:00Z", "setByEmail": null },
    { "id": 2, "status": "in_discovery", "reachedAt": "2026-03-05T14:30:00Z", "setByEmail": "admin@tcf.local" }
  ]
}
```

**`POST /api/filters` payload:**
```json
{
  "name": "My team's active items",
  "filterConfig": {
    "search": "",
    "status": ["started", "in_progress", "in_testing"],
    "priority": "all",
    "effort": "all",
    "category": "all",
    "department": "Engineering",
    "assignee": "jane@tcf.local",
    "tags": [],
    "dateFrom": "",
    "dateTo": "",
    "groupBy": "status"
  }
}
```

## 4. Frontend Module Structure

### File Layout

```
static/
  shared.js      — Shared rendering module (ES module, ~800-1000 lines)
  board.js       — Board view orchestrator (~100-200 lines)
  dashboard.js   — Dashboard orchestrator (~200-300 lines)
  styles.css     — Extended with lightbox, filter bar, progress bar styles
```

### `shared.js` Exports

**Constants:**
- `STATUS_ORDER` — ordered array of 10 status keys
- `STATUS_LABELS` — key → display name map
- `STATUS_COLORS` — key → hex color map

**Card rendering:**
- `createCollapsedCard(idea, { editable })` — mini-summary card
- `renderBoard(container, ideas, { statusOrder, editable, onStatusChange })` — builds kanban columns

**Lightbox:**
- `openLightbox(idea, { editable, onSave, milestones })` — detail modal overlay

**Progress bar:**
- `renderProgressBar(container, ideas)` — segmented header bar

**Filters:**
- `createFilterBar(container, { ideas, onFilter, savedFilters, onSaveFilter, onDeleteFilter })` — full filter toolbar
- `applyFilters(ideas, filterState)` — pure filtering function

**Tags:**
- `renderTagInput(container, currentTags, allTags, onChange)` — autocomplete tag input

**Milestones:**
- `renderMilestoneTimeline(container, milestones)` — vertical timeline

### `board.js` Responsibilities

- Fetch ideas from `/api/public-ideas`, card style from `/api/card-style`
- Initialize filter bar (no saved presets — unauthenticated)
- Render progress bar and board
- Card click → `openLightbox(idea, { editable: false })`

### `dashboard.js` Responsibilities

- Fetch ideas from `/api/ideas`, card style, users, audit logs, saved filters
- Initialize filter bar with saved presets
- Render progress bar and board
- Card click → `openLightbox(idea, { editable: true, onSave: patchIdea })`
- Drag-and-drop status changes (calls `patchIdea` then reloads milestones)
- User management, audit logs, card color settings (unchanged, stays in dashboard.js)

## 5. UI Component Details

### Collapsed Card (Mini Summary)

```
┌─────────────────────────────────────┐
│ Automate PO approvals     [Critical]│  ← title + priority pill
│ Streamline the purchase order       │  ← summary, 2-line clamp
│ approval workflow to reduce...      │
│ [Finance]  High effort    Apr 15    │  ← category pill + effort + date hint
└─────────────────────────────────────┘
```

- Background: `var(--surface-3)` (no per-card color by default; card style config still available)
- Hover: `translateY(-1px)`, border highlight
- Click: opens lightbox
- Admin cards: `draggable="true"` for status drag-and-drop
- CSS: `display: -webkit-box; -webkit-line-clamp: 2` on summary

### Lightbox Detail Modal

```
┌─ Backdrop (rgba(0,0,0,0.7), click to close) ─────────────────┐
│  ┌─────────────────────────────────────────────────────────┐  │
│  │ [X]                                                     │  │
│  │ Automate PO approvals              [Critical] [Planned] │  │
│  │                                                         │  │
│  │ SUBMITTER    Jane Smith | jane@tcf.local                │  │
│  │ DEPARTMENT   Finance                                    │  │
│  │ ASSIGNEE     bob@tcf.local                              │  │
│  │                                                         │  │
│  │ SUMMARY                                                 │  │
│  │ Full summary text without truncation...                 │  │
│  │                                                         │  │
│  │ DETAILS                                                 │  │
│  │ Full details text...                                    │  │
│  │                                                         │  │
│  │ IMPACT                                                  │  │
│  │ Full impact text...                                     │  │
│  │                                                         │  │
│  │ SCHEDULE                                                │  │
│  │ Start: 2026-04-01    Target: 2026-05-15                 │  │
│  │ [████████████░░░░░░░░] 55% elapsed                      │  │
│  │                                                         │  │
│  │ TIMELINE                                                │  │
│  │ ● Submitted         Mar 1   —                           │  │
│  │ ● In Discovery      Mar 5   admin@tcf.local             │  │
│  │ ● Planned           Mar 20  admin@tcf.local             │  │
│  │                                                         │  │
│  │ TAGS                                                    │  │
│  │ [api] [quick-win] [finance]                             │  │
│  │                                                         │  │
│  │ IMAGES                                                  │  │
│  │ [img] [img] [img]                                       │  │
│  │                                                         │  │
│  │ ─── Admin: Edit form (if editable) ───                  │  │
│  │ [Save]                                                  │  │
│  └─────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────┘
```

- Max-width: 640px, max-height: 90vh with overflow scroll
- Close: backdrop click, Escape key, or X button
- Admin mode: all fields become editable inputs, date pickers for schedule, tag input with autocomplete
- Read-only mode: display only, no form elements

### Progress Tracker Header Bar

```
┌──────────────────────────────────────────────────────────────┐
│ PIPELINE OVERVIEW                                  24 ideas  │
│ [███ ██ ████ ███ ██ █ █████ █ ██ █]                         │
│ ● Submitted 3  ● Discovery 2  ● Ideation 4  ● Planned 3    │
│ ● Approval 2   ● Started 1    ● In Progress 5  ● Testing 1 │
│ ● Completed 2  ● Abandoned 1                                │
└──────────────────────────────────────────────────────────────┘
```

- Positioned between filter bar and board columns
- Segments proportional to count; zero-count statuses omitted from bar
- Legend wraps on smaller screens
- Recalculates on every filter change (shows filtered counts)

### Filter Bar

```
┌──────────────────────────────────────────────────────────────┐
│ [🔍 Search...              ]  Group by: [Status ▾]           │
│                                         [Load preset... ▾]   │
│ Status [Multi ▾] Priority [▾] Effort [▾] Category [▾]       │
│ Department [▾] Assignee [▾] From [date] To [date]           │
│ Tags: [api ×] [ux ×] [+ add tag...]          [Clear all]    │
└──────────────────────────────────────────────────────────────┘
```

- Status filter is multi-select (checkboxes in dropdown, can pick multiple statuses simultaneously — e.g., show only "In Progress" + "In Testing"). When no statuses are checked, all are shown (equivalent to "All").
- All other dropdowns are single-select with "All" default
- Tag filter: pills with X to remove, input with autocomplete from `/api/tags`
- "Clear all" link appears when any non-default filter is active
- Saved presets dropdown: lists user's saved filters + "Save current filters" option (login required)
- Grouping toggle: Status (default) / Priority / Category / Assignee — rebuilds board columns

## 6. Template Changes

### `board.html` and `dashboard.html`

- Script tags change to `<script type="module">`
- Card `<template>` simplified — only the collapsed card skeleton; lightbox is fully JS-generated
- Filter HTML removed from template — `shared.js` generates the filter bar dynamically
- New `<div id="progress-bar">` container added between filters and board
- Dashboard keeps its existing sections: card color settings, user management, audit logs

### Public Board (`/board`)

- Gets all UI upgrades: collapsed cards, lightbox (read-only), progress bar, full filter bar
- No saved filter presets (requires login)
- Tags, milestones, schedule visible but not editable
- Assignee visible but not editable

## 7. Status Constants and Config Updates

### Python (`app.py`)

```python
STATUS_ORDER = [
    "submitted", "in_discovery", "ideation", "planned",
    "pending_approval", "started", "in_progress",
    "in_testing", "completed", "abandoned"
]

DEFAULT_CARD_STYLE_CONFIG = {
    "groupBy": "priority",
    "priorityColors": {
        "critical": "#2a1111",
        "high": "#251908",
        "medium": "#0e1e14",
        "low": "#0e1524",
    },
    "statusColors": {
        "submitted": "#141720",
        "in_discovery": "#0c1624",
        "ideation": "#1a1228",
        "planned": "#1c1c0a",
        "pending_approval": "#1e1a0e",
        "started": "#1a1508",
        "in_progress": "#241508",
        "in_testing": "#0e1e1e",
        "completed": "#0c1e14",
        "abandoned": "#1e1010",
    },
}
```

### JavaScript (`shared.js`)

```javascript
export const STATUS_ORDER = [
    "submitted", "in_discovery", "ideation", "planned",
    "pending_approval", "started", "in_progress",
    "in_testing", "completed", "abandoned"
];

export const STATUS_LABELS = {
    submitted: "Submitted",
    in_discovery: "In Discovery",
    ideation: "Ideation",
    planned: "Planned",
    pending_approval: "Pending Approval",
    started: "Started",
    in_progress: "In Progress",
    in_testing: "In Testing",
    completed: "Completed",
    abandoned: "Abandoned",
};

export const STATUS_COLORS = {
    submitted: "#6a6a68",
    in_discovery: "#4080ff",
    ideation: "#9870f0",
    planned: "#e8a42a",
    pending_approval: "#f0c040",
    started: "#f07830",
    in_progress: "#ff8c42",
    in_testing: "#40c8c8",
    completed: "#38c87a",
    abandoned: "#e05555",
};
```
