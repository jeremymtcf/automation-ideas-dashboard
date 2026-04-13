# Dashboard Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform the TCF dashboard from basic kanban with large cards into a dense, filterable project management tool with collapsed cards, detail lightbox, 10-status pipeline, milestone scheduling, Jira-style filters, and a progress tracker header bar.

**Architecture:** Extend the existing Flask + vanilla JS stack. Extract shared frontend logic into `static/shared.js` (ES module) imported by both `board.js` and `dashboard.js`. Backend extended with new columns, tables, and endpoints in the single `app.py` file.

**Tech Stack:** Python/Flask, SQLite, vanilla JavaScript (ES modules), CSS custom properties

**Spec:** `docs/superpowers/specs/2026-04-13-dashboard-overhaul-design.md`

**Security Note:** All user-provided text rendered in the lightbox MUST use `textContent` or the `escapeHtml()` helper — never raw `innerHTML`. The hardcoded label strings in meta rows are safe, but any field from the API (title, summary, submitter, etc.) must be escaped.

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `app.py` | Modify | New status constants, schema migration, new columns, new tables, new API endpoints, extended PATCH handler |
| `static/shared.js` | Create | Shared ES module: constants, card rendering, lightbox, progress bar, filter bar, tag input, milestone timeline |
| `static/board.js` | Rewrite | Thin orchestrator importing from shared.js, read-only mode |
| `static/dashboard.js` | Rewrite | Thin orchestrator importing from shared.js, editable mode + admin panels |
| `static/styles.css` | Modify | New styles for collapsed cards, lightbox, progress bar, filter bar, tag input, milestone timeline |
| `templates/board.html` | Modify | Simplified template, `type="module"` script, new container divs |
| `templates/dashboard.html` | Modify | Simplified template, `type="module"` script, new container divs |

---

## Task 1: Backend — Update Status Constants and Schema Migration

**Files:**
- Modify: `app.py:29` (STATUS_ORDER)
- Modify: `app.py:38-54` (DEFAULT_CARD_STYLE_CONFIG)
- Modify: `app.py:130-240` (init_db, ensure_user_columns)

- [ ] **Step 1: Update STATUS_ORDER constant**

Replace line 29 in `app.py`:

```python
STATUS_ORDER = [
    "submitted", "in_discovery", "ideation", "planned",
    "pending_approval", "started", "in_progress",
    "in_testing", "completed", "abandoned",
]
```

- [ ] **Step 2: Update DEFAULT_CARD_STYLE_CONFIG**

Replace lines 38-54 in `app.py`:

```python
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

- [ ] **Step 3: Add ensure_idea_columns helper and update init_db**

Add this function after the existing `ensure_user_columns` function (after line 137):

```python
def ensure_idea_columns(conn):
    cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(ideas)").fetchall()
    }
    new_cols = {
        "assignee_email": "TEXT",
        "start_date": "TEXT",
        "target_date": "TEXT",
        "tags": "TEXT DEFAULT '[]'",
    }
    for col_name, col_type in new_cols.items():
        if col_name not in cols:
            conn.execute(f"ALTER TABLE ideas ADD COLUMN {col_name} {col_type}")
```

- [ ] **Step 4: Add new tables and migration to init_db**

Inside `init_db()`, after the `ensure_user_columns(conn)` call (line 187), add:

```python
        ensure_idea_columns(conn)

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS idea_milestones (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id INTEGER NOT NULL,
                status TEXT NOT NULL,
                reached_at TEXT NOT NULL,
                set_by_email TEXT,
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS saved_filters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                filter_config TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )

        # Migrate legacy 'triage' status to 'in_discovery'
        conn.execute(
            "UPDATE ideas SET status = 'in_discovery' WHERE status = 'triage'"
        )
```

- [ ] **Step 5: Update the existing card style config merge in init_db**

The existing `init_db` inserts `card_style_config` only if it doesn't exist. After that block (after line 239), add code to merge new status colors into existing config:

```python
        # Merge new status colors into existing card style config
        existing_style_row = conn.execute(
            "SELECT setting_value FROM settings WHERE setting_key = 'card_style_config'"
        ).fetchone()
        if existing_style_row:
            try:
                existing_config = json.loads(existing_style_row["setting_value"])
                status_colors = existing_config.get("statusColors", {})
                updated = False
                for key, value in DEFAULT_CARD_STYLE_CONFIG["statusColors"].items():
                    if key not in status_colors:
                        status_colors[key] = value
                        updated = True
                if updated:
                    existing_config["statusColors"] = status_colors
                    conn.execute(
                        "UPDATE settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'card_style_config'",
                        (json.dumps(existing_config), now_iso()),
                    )
            except (TypeError, json.JSONDecodeError):
                pass
```

- [ ] **Step 6: Verify the app starts without errors**

Run:
```bash
cd /home/marcie/automation-ideas-dashboard
source .venv/bin/activate
python -c "from app import init_db; print('init_db OK')"
```

Expected: `init_db OK` with no errors.

- [ ] **Step 7: Verify schema changes applied**

Run:
```bash
cd /home/marcie/automation-ideas-dashboard
source .venv/bin/activate
python -c "
from app import get_conn
conn = get_conn()
cols = [row['name'] for row in conn.execute('PRAGMA table_info(ideas)').fetchall()]
print('ideas columns:', cols)
tables = [row['name'] for row in conn.execute(\"SELECT name FROM sqlite_master WHERE type='table'\").fetchall()]
print('tables:', tables)
"
```

Expected: `ideas columns` includes `assignee_email`, `start_date`, `target_date`, `tags`. `tables` includes `idea_milestones` and `saved_filters`.

- [ ] **Step 8: Commit**

```bash
git add app.py
git commit -m "feat: update to 10-status pipeline with schema migration

Add new statuses (ideation, pending_approval, started, in_testing, abandoned).
Add columns to ideas: assignee_email, start_date, target_date, tags.
Add idea_milestones and saved_filters tables.
Migrate triage -> in_discovery. Merge new status colors into existing config."
```

---

## Task 2: Backend — Extend idea_to_dict and PATCH Handler

**Files:**
- Modify: `app.py:258-275` (idea_to_dict)
- Modify: `app.py:531-595` (update_idea)

- [ ] **Step 1: Extend idea_to_dict to include new fields**

Replace the `idea_to_dict` function (lines 258-275):

```python
def idea_to_dict(row, images):
    try:
        tags = json.loads(row["tags"] or "[]")
    except (TypeError, json.JSONDecodeError):
        tags = []

    return {
        "id": row["id"],
        "title": row["title"],
        "submitterName": row["submitter_name"],
        "submitterEmail": row["submitter_email"],
        "department": row["department"],
        "category": row["category"],
        "status": row["status"],
        "effort": row["effort"],
        "priority": row["priority"],
        "summary": row["summary"],
        "details": row["details"],
        "impact": row["impact"],
        "assigneeEmail": row["assignee_email"],
        "startDate": row["start_date"],
        "targetDate": row["target_date"],
        "tags": tags,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "images": [f"/uploads/{img['file_name']}" for img in images],
    }
```

- [ ] **Step 2: Extend the PATCH /api/ideas/<id> handler**

Replace the `update_idea` function (lines 531-595):

```python
@app.patch("/api/ideas/<int:idea_id>")
@admin_required
def update_idea(idea_id):
    payload = request.get_json(silent=True) or {}

    editable_map = {
        "title": "title",
        "submitterName": "submitter_name",
        "submitterEmail": "submitter_email",
        "department": "department",
        "category": "category",
        "status": "status",
        "effort": "effort",
        "priority": "priority",
        "summary": "summary",
        "details": "details",
        "impact": "impact",
        "assigneeEmail": "assignee_email",
        "startDate": "start_date",
        "targetDate": "target_date",
    }

    updates = {}
    for api_key, column in editable_map.items():
        if api_key in payload and isinstance(payload[api_key], str):
            updates[column] = payload[api_key].strip()

    # Handle tags separately (array, not string)
    if "tags" in payload and isinstance(payload["tags"], list):
        cleaned_tags = [
            t.strip().lower() for t in payload["tags"]
            if isinstance(t, str) and t.strip()
        ]
        updates["tags"] = json.dumps(sorted(set(cleaned_tags)))

    if not updates:
        return jsonify({"error": "No valid update fields provided"}), 400

    if "submitter_name" in updates and not updates["submitter_name"]:
        return jsonify({"error": "submitterName is required"}), 400

    if "title" in updates and not updates["title"]:
        updates["title"] = DEFAULT_TITLE
    if "category" in updates and not updates["category"]:
        updates["category"] = DEFAULT_CATEGORY
    if "effort" in updates and not updates["effort"]:
        updates["effort"] = DEFAULT_EFFORT
    if "priority" in updates and not updates["priority"]:
        updates["priority"] = DEFAULT_PRIORITY

    if "status" in updates and updates["status"] not in STATUS_ORDER:
        return jsonify({"error": "invalid status"}), 400

    # Detect status change for milestone logging
    new_status = updates.get("status")
    old_status = None
    if new_status:
        with get_conn() as conn:
            old_row = conn.execute(
                "SELECT status FROM ideas WHERE id = ?", (idea_id,)
            ).fetchone()
            if old_row:
                old_status = old_row["status"]

    updates["updated_at"] = now_iso()
    set_clause = ", ".join(f"{column} = ?" for column in updates.keys())
    values = list(updates.values()) + [idea_id]

    with get_conn() as conn:
        cursor = conn.execute(f"UPDATE ideas SET {set_clause} WHERE id = ?", values)
        if cursor.rowcount == 0:
            return jsonify({"error": "Idea not found"}), 404

        # Log milestone if status changed
        if new_status and old_status and new_status != old_status:
            conn.execute(
                """
                INSERT INTO idea_milestones (idea_id, status, reached_at, set_by_email)
                VALUES (?, ?, ?, ?)
                """,
                (idea_id, new_status, now_iso(), session.get("user_email")),
            )

        idea_row = conn.execute("SELECT * FROM ideas WHERE id = ?", (idea_id,)).fetchone()
        image_rows = conn.execute(
            "SELECT file_name FROM idea_images WHERE idea_id = ?",
            (idea_id,),
        ).fetchall()
        log_audit(
            conn,
            action="idea_updated",
            target_type="idea",
            target_id=idea_id,
            details={"fields": sorted(list(updates.keys()))},
        )

    return jsonify({"idea": idea_to_dict(idea_row, image_rows)})
```

- [ ] **Step 3: Verify the app loads**

Run:
```bash
cd /home/marcie/automation-ideas-dashboard
source .venv/bin/activate
python -c "from app import app; print('App loaded OK')"
```

Expected: `App loaded OK`

- [ ] **Step 4: Commit**

```bash
git add app.py
git commit -m "feat: extend idea_to_dict and PATCH handler for new fields

idea_to_dict now returns assigneeEmail, startDate, targetDate, tags.
PATCH handler accepts new fields and logs milestones on status change."
```

---

## Task 3: Backend — New API Endpoints

**Files:**
- Modify: `app.py` (add new routes before `if __name__`)

- [ ] **Step 1: Add GET /api/ideas/<id>/milestones endpoint**

Add before `if __name__ == "__main__":` in `app.py`:

```python
@app.get("/api/ideas/<int:idea_id>/milestones")
@login_required
def get_idea_milestones(idea_id):
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, status, reached_at, set_by_email
            FROM idea_milestones
            WHERE idea_id = ?
            ORDER BY reached_at ASC, id ASC
            """,
            (idea_id,),
        ).fetchall()

    milestones = [
        {
            "id": row["id"],
            "status": row["status"],
            "reachedAt": row["reached_at"],
            "setByEmail": row["set_by_email"],
        }
        for row in rows
    ]
    return jsonify({"milestones": milestones})
```

- [ ] **Step 2: Add GET /api/tags endpoint**

```python
@app.get("/api/tags")
@login_required
def list_tags():
    with get_conn() as conn:
        rows = conn.execute("SELECT tags FROM ideas WHERE tags IS NOT NULL AND tags != '[]'").fetchall()

    all_tags = set()
    for row in rows:
        try:
            tags = json.loads(row["tags"])
            if isinstance(tags, list):
                all_tags.update(t for t in tags if isinstance(t, str))
        except (TypeError, json.JSONDecodeError):
            pass

    return jsonify({"tags": sorted(all_tags)})
```

- [ ] **Step 3: Add saved filter CRUD endpoints**

```python
@app.get("/api/filters")
@login_required
def list_filters():
    user_id = session.get("user_id")
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, name, filter_config, created_at FROM saved_filters WHERE user_id = ? ORDER BY name",
            (user_id,),
        ).fetchall()

    filters = []
    for row in rows:
        try:
            config = json.loads(row["filter_config"])
        except (TypeError, json.JSONDecodeError):
            config = {}
        filters.append({
            "id": row["id"],
            "name": row["name"],
            "filterConfig": config,
            "createdAt": row["created_at"],
        })
    return jsonify({"filters": filters})


@app.post("/api/filters")
@login_required
def create_filter():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name", "")).strip()
    filter_config = payload.get("filterConfig")

    if not name:
        return jsonify({"error": "Filter name is required"}), 400
    if not isinstance(filter_config, dict):
        return jsonify({"error": "filterConfig must be an object"}), 400

    user_id = session.get("user_id")
    ts = now_iso()

    with get_conn() as conn:
        cursor = conn.execute(
            """
            INSERT INTO saved_filters (user_id, name, filter_config, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (user_id, name, json.dumps(filter_config), ts),
        )
        return jsonify({
            "filter": {
                "id": cursor.lastrowid,
                "name": name,
                "filterConfig": filter_config,
                "createdAt": ts,
            }
        }), 201


@app.delete("/api/filters/<int:filter_id>")
@login_required
def delete_filter(filter_id):
    user_id = session.get("user_id")
    with get_conn() as conn:
        cursor = conn.execute(
            "DELETE FROM saved_filters WHERE id = ? AND user_id = ?",
            (filter_id, user_id),
        )
        if cursor.rowcount == 0:
            return jsonify({"error": "Filter not found"}), 404
    return jsonify({"ok": True})
```

- [ ] **Step 4: Verify new endpoints exist**

Run:
```bash
cd /home/marcie/automation-ideas-dashboard
source .venv/bin/activate
python -c "
from app import app
rules = sorted([r.rule for r in app.url_map.iter_rules()])
for r in rules:
    if 'milestone' in r or 'tag' in r or 'filter' in r:
        print(r)
"
```

Expected output includes `/api/filters`, `/api/filters/<int:filter_id>`, `/api/ideas/<int:idea_id>/milestones`, `/api/tags`.

- [ ] **Step 5: Commit**

```bash
git add app.py
git commit -m "feat: add milestones, tags, and saved filters API endpoints

GET /api/ideas/<id>/milestones, GET /api/tags,
GET/POST/DELETE /api/filters for saved presets per user"
```

---

## Task 4: Backend — Verify Card Style Validation Works With New Statuses

**Files:**
- Verify: `app.py:340-367` (validate_card_style_config)

- [ ] **Step 1: Verify validation accepts all 10 status colors**

Since `validate_card_style_config` uses `DEFAULT_CARD_STYLE_CONFIG` keys (already updated in Task 1), it should work. Verify:

```bash
cd /home/marcie/automation-ideas-dashboard
source .venv/bin/activate
python -c "
from app import validate_card_style_config
config, err = validate_card_style_config({
    'groupBy': 'status',
    'priorityColors': {
        'critical': '#2a1111', 'high': '#251908',
        'medium': '#0e1e14', 'low': '#0e1524',
    },
    'statusColors': {
        'submitted': '#141720', 'in_discovery': '#0c1624',
        'ideation': '#1a1228', 'planned': '#1c1c0a',
        'pending_approval': '#1e1a0e', 'started': '#1a1508',
        'in_progress': '#241508', 'in_testing': '#0e1e1e',
        'completed': '#0c1e14', 'abandoned': '#1e1010',
    },
})
print('Error:', err)
print('Keys:', sorted(config['statusColors'].keys()) if config else 'N/A')
"
```

Expected: `Error: None` and all 10 status keys.

---

## Task 5: Frontend — Create shared.js with Constants and Utilities

**Files:**
- Create: `static/shared.js`

- [ ] **Step 1: Create shared.js with constants, sorting, and date helpers**

Create `static/shared.js` with:

```javascript
/* shared.js — TCF Dashboard shared rendering module (ES Module) */

// ── Status pipeline ──────────────────────────────────────
export const STATUS_ORDER = [
  "submitted", "in_discovery", "ideation", "planned",
  "pending_approval", "started", "in_progress",
  "in_testing", "completed", "abandoned",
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

export function normalize(value) {
  return (value || "").toString().trim().toLowerCase();
}

export function priorityRank(priority) {
  const p = normalize(priority);
  if (p === "critical") return 1;
  if (p === "high") return 2;
  if (p === "medium") return 3;
  return 4;
}

export function effortRank(effort) {
  const e = normalize(effort);
  if (e === "low") return 1;
  if (e === "medium") return 2;
  if (e === "high") return 3;
  return 4;
}

export function sortIdeas(list) {
  return [...list].sort((a, b) => {
    const p = priorityRank(a.priority) - priorityRank(b.priority);
    if (p !== 0) return p;
    const e = effortRank(a.effort) - effortRank(b.effort);
    if (e !== 0) return e;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}

export function formatDate(isoString) {
  if (!isoString) return "";
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatDateTime(isoString) {
  if (!isoString) return "";
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

export function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}
```

- [ ] **Step 2: Commit**

```bash
git add static/shared.js
git commit -m "feat: create shared.js with status constants and utility functions"
```

---

## Task 6: Frontend — shared.js Filter System

**Files:**
- Modify: `static/shared.js` (append)

- [ ] **Step 1: Add applyFilters and createFilterBar**

Append to `static/shared.js` the `applyFilters` function and the `createFilterBar` function. These are large — see the spec for the full filter dimensions (search, status multi-select, priority, effort, category, department, assignee, tags, date range, grouping toggle, saved presets, clear all).

The `applyFilters` function:

```javascript
// ── Filter logic ─────────────────────────────────────────
export function applyFilters(ideas, filterState) {
  const text = normalize(filterState.search || "");
  const statuses = filterState.status || [];
  const priority = filterState.priority || "all";
  const effort = filterState.effort || "all";
  const category = filterState.category || "all";
  const department = filterState.department || "all";
  const assignee = filterState.assignee || "all";
  const tags = filterState.tags || [];
  const dateFrom = filterState.dateFrom || "";
  const dateTo = filterState.dateTo || "";

  return ideas.filter((idea) => {
    if (text) {
      const haystack = [idea.title, idea.summary, idea.details, idea.impact]
        .map(normalize).join(" ");
      if (!haystack.includes(text)) return false;
    }
    if (statuses.length > 0 && !statuses.includes(idea.status)) return false;
    if (priority !== "all" && normalize(idea.priority) !== priority) return false;
    if (effort !== "all" && normalize(idea.effort) !== effort) return false;
    if (category !== "all" && normalize(idea.category) !== normalize(category)) return false;
    if (department !== "all" && normalize(idea.department) !== normalize(department)) return false;
    if (assignee !== "all") {
      if (assignee === "unassigned") {
        if (idea.assigneeEmail) return false;
      } else if (normalize(idea.assigneeEmail) !== normalize(assignee)) {
        return false;
      }
    }
    if (tags.length > 0) {
      const ideaTags = (idea.tags || []).map(normalize);
      if (!tags.every((t) => ideaTags.includes(normalize(t)))) return false;
    }
    if (dateFrom && (idea.createdAt || "").slice(0, 10) < dateFrom) return false;
    if (dateTo && (idea.createdAt || "").slice(0, 10) > dateTo) return false;
    return true;
  });
}
```

The `createFilterBar` function builds the full filter UI dynamically. It derives unique categories, departments, and assignees from the ideas data. It creates:
- Row 1: search input + grouping toggle + saved preset dropdown (if logged in)
- Row 2: status multi-select + priority/effort/category/department/assignee dropdowns + date range
- Row 3: tag pills with add/remove + clear all button

```javascript
export function createFilterBar(container, {
  ideas, onFilter, savedFilters = [], onSaveFilter = null,
  onDeleteFilter = null, allTags = [],
}) {
  container.innerHTML = "";

  const categories = [...new Set(ideas.map((i) => i.category).filter(Boolean))].sort();
  const departments = [...new Set(ideas.map((i) => i.department).filter(Boolean))].sort();
  const assignees = [...new Set(ideas.map((i) => i.assigneeEmail).filter(Boolean))].sort();

  const state = {
    search: "", status: [], priority: "all", effort: "all",
    category: "all", department: "all", assignee: "all",
    tags: [], dateFrom: "", dateTo: "", groupBy: "status",
  };

  function emit() { updateClearBtn(); onFilter(state); }

  // ── Row 1 ──
  const row1 = document.createElement("div");
  row1.className = "filter-row filter-row-1";

  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.placeholder = "Search title, summary, details, impact...";
  searchInput.className = "filter-search";
  searchInput.addEventListener("input", () => { state.search = searchInput.value; emit(); });

  const groupBySelect = document.createElement("select");
  groupBySelect.className = "filter-group-by";
  [["status", "Group by: Status"], ["priority", "Group by: Priority"],
   ["category", "Group by: Category"], ["assignee", "Group by: Assignee"]].forEach(([v, l]) => {
    const o = document.createElement("option");
    o.value = v; o.textContent = l;
    groupBySelect.appendChild(o);
  });
  groupBySelect.addEventListener("change", () => { state.groupBy = groupBySelect.value; emit(); });

  row1.appendChild(searchInput);
  row1.appendChild(groupBySelect);

  if (onSaveFilter) {
    const presetSel = document.createElement("select");
    presetSel.className = "filter-preset";
    presetSel.innerHTML = '<option value="">Load preset...</option><option value="__save__">Save current filters</option>';
    savedFilters.forEach((f) => {
      const o = document.createElement("option");
      o.value = String(f.id); o.textContent = f.name;
      o.dataset.config = JSON.stringify(f.filterConfig);
      presetSel.appendChild(o);
    });
    presetSel.addEventListener("change", () => {
      if (presetSel.value === "__save__") {
        const name = prompt("Filter preset name:");
        if (name) onSaveFilter(name, { ...state });
        presetSel.value = "";
        return;
      }
      if (!presetSel.value) return;
      const opt = presetSel.selectedOptions[0];
      if (opt && opt.dataset.config) {
        Object.assign(state, JSON.parse(opt.dataset.config));
        syncForm();
        emit();
      }
      presetSel.value = "";
    });
    row1.appendChild(presetSel);
  }
  container.appendChild(row1);

  // ── Row 2 ──
  const row2 = document.createElement("div");
  row2.className = "filter-row filter-row-2";

  // Status multi-select
  const statusWrap = document.createElement("div");
  statusWrap.className = "filter-multiselect";
  const statusBtn = document.createElement("button");
  statusBtn.type = "button";
  statusBtn.className = "filter-multiselect-btn";
  statusBtn.textContent = "All statuses";
  const statusDrop = document.createElement("div");
  statusDrop.className = "filter-multiselect-dropdown hidden";

  STATUS_ORDER.forEach((s) => {
    const lbl = document.createElement("label");
    lbl.className = "filter-multiselect-option";
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.value = s;
    cb.addEventListener("change", () => {
      state.status = [...statusDrop.querySelectorAll("input:checked")].map((c) => c.value);
      statusBtn.textContent = state.status.length
        ? state.status.length + " status" + (state.status.length > 1 ? "es" : "")
        : "All statuses";
      emit();
    });
    lbl.appendChild(cb);
    lbl.appendChild(document.createTextNode(" " + STATUS_LABELS[s]));
    statusDrop.appendChild(lbl);
  });
  statusBtn.addEventListener("click", (e) => { e.stopPropagation(); statusDrop.classList.toggle("hidden"); });
  document.addEventListener("click", () => statusDrop.classList.add("hidden"));
  statusDrop.addEventListener("click", (e) => e.stopPropagation());
  statusWrap.appendChild(statusBtn);
  statusWrap.appendChild(statusDrop);
  row2.appendChild(statusWrap);

  function addDropdown(parent, placeholder, options, key) {
    const sel = document.createElement("select");
    sel.innerHTML = '<option value="all">' + placeholder + "</option>";
    options.forEach((o) => {
      const opt = document.createElement("option");
      opt.value = normalize(o); opt.textContent = o;
      sel.appendChild(opt);
    });
    sel.addEventListener("change", () => { state[key] = sel.value; emit(); });
    parent.appendChild(sel);
    return sel;
  }

  const priSel = addDropdown(row2, "All priority", ["Critical", "High", "Medium", "Low"], "priority");
  const effSel = addDropdown(row2, "All effort", ["Low", "Medium", "High", "Unknown"], "effort");
  const catSel = addDropdown(row2, "All categories", categories, "category");
  const deptSel = addDropdown(row2, "All departments", departments, "department");

  const assignSel = document.createElement("select");
  assignSel.innerHTML = '<option value="all">All assignees</option><option value="unassigned">Unassigned</option>';
  assignees.forEach((a) => {
    const o = document.createElement("option");
    o.value = normalize(a); o.textContent = a;
    assignSel.appendChild(o);
  });
  assignSel.addEventListener("change", () => { state.assignee = assignSel.value; emit(); });
  row2.appendChild(assignSel);

  const dateFrom = document.createElement("input");
  dateFrom.type = "date"; dateFrom.className = "filter-date"; dateFrom.title = "Created from";
  dateFrom.addEventListener("change", () => { state.dateFrom = dateFrom.value; emit(); });

  const dateTo = document.createElement("input");
  dateTo.type = "date"; dateTo.className = "filter-date"; dateTo.title = "Created to";
  dateTo.addEventListener("change", () => { state.dateTo = dateTo.value; emit(); });

  row2.appendChild(dateFrom);
  row2.appendChild(dateTo);
  container.appendChild(row2);

  // ── Row 3: Tags + Clear ──
  const row3 = document.createElement("div");
  row3.className = "filter-row filter-row-3";

  const tagBox = document.createElement("div");
  tagBox.className = "filter-tags";

  const tagInput = document.createElement("input");
  tagInput.type = "text"; tagInput.placeholder = "+ add tag filter...";
  tagInput.className = "filter-tag-input";
  tagInput.setAttribute("list", "filter-tag-suggestions");

  const datalist = document.createElement("datalist");
  datalist.id = "filter-tag-suggestions";
  allTags.forEach((t) => { const o = document.createElement("option"); o.value = t; datalist.appendChild(o); });

  tagInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const t = tagInput.value.trim().toLowerCase();
      if (t && !state.tags.includes(t)) { state.tags.push(t); renderTags(); emit(); }
      tagInput.value = "";
    }
  });

  function renderTags() {
    tagBox.querySelectorAll(".filter-tag-pill").forEach((el) => el.remove());
    state.tags.forEach((tag) => {
      const pill = document.createElement("span");
      pill.className = "filter-tag-pill";
      pill.textContent = tag;
      const x = document.createElement("button");
      x.type = "button"; x.textContent = "\u00d7"; x.className = "filter-tag-remove";
      x.addEventListener("click", () => { state.tags = state.tags.filter((t) => t !== tag); renderTags(); emit(); });
      pill.appendChild(x);
      tagBox.insertBefore(pill, tagInput);
    });
  }

  tagBox.appendChild(tagInput);
  tagBox.appendChild(datalist);
  row3.appendChild(tagBox);

  const clearBtn = document.createElement("button");
  clearBtn.type = "button"; clearBtn.className = "filter-clear-btn hidden";
  clearBtn.textContent = "Clear all";
  clearBtn.addEventListener("click", () => {
    Object.assign(state, {
      search: "", status: [], priority: "all", effort: "all",
      category: "all", department: "all", assignee: "all",
      tags: [], dateFrom: "", dateTo: "",
    });
    syncForm(); emit();
  });
  row3.appendChild(clearBtn);
  container.appendChild(row3);

  function updateClearBtn() {
    const def = !state.search && !state.status.length && state.priority === "all" &&
      state.effort === "all" && state.category === "all" && state.department === "all" &&
      state.assignee === "all" && !state.tags.length && !state.dateFrom && !state.dateTo;
    clearBtn.classList.toggle("hidden", def);
  }

  function syncForm() {
    searchInput.value = state.search;
    groupBySelect.value = state.groupBy;
    statusDrop.querySelectorAll("input").forEach((cb) => { cb.checked = state.status.includes(cb.value); });
    statusBtn.textContent = state.status.length
      ? state.status.length + " status" + (state.status.length > 1 ? "es" : "")
      : "All statuses";
    priSel.value = state.priority;
    effSel.value = state.effort;
    catSel.value = state.category;
    deptSel.value = state.department;
    assignSel.value = state.assignee;
    dateFrom.value = state.dateFrom;
    dateTo.value = state.dateTo;
    renderTags();
    updateClearBtn();
  }

  return state;
}
```

- [ ] **Step 2: Commit**

```bash
git add static/shared.js
git commit -m "feat: add filter system to shared.js"
```

---

## Task 7: Frontend — shared.js Progress Bar

**Files:**
- Modify: `static/shared.js` (append)

- [ ] **Step 1: Add renderProgressBar**

Append to `static/shared.js`:

```javascript
// ── Progress bar ─────────────────────────────────────────
export function renderProgressBar(container, ideas) {
  container.innerHTML = "";
  const counts = {};
  STATUS_ORDER.forEach((s) => { counts[s] = 0; });
  ideas.forEach((idea) => { if (counts[idea.status] !== undefined) counts[idea.status]++; });
  const total = ideas.length;

  const bar = document.createElement("div");
  bar.className = "progress-bar-panel";

  const header = document.createElement("div");
  header.className = "progress-bar-header";
  const label = document.createElement("span");
  label.className = "progress-bar-label";
  label.textContent = "Pipeline Overview";
  const totalEl = document.createElement("span");
  totalEl.className = "progress-bar-total";
  totalEl.textContent = total + " idea" + (total !== 1 ? "s" : "");
  header.appendChild(label);
  header.appendChild(totalEl);

  const track = document.createElement("div");
  track.className = "progress-bar-track";
  STATUS_ORDER.forEach((s) => {
    if (counts[s] === 0) return;
    const seg = document.createElement("div");
    seg.className = "progress-bar-segment";
    seg.style.flex = String(counts[s]);
    seg.style.backgroundColor = STATUS_COLORS[s];
    seg.title = STATUS_LABELS[s] + ": " + counts[s];
    track.appendChild(seg);
  });

  const legend = document.createElement("div");
  legend.className = "progress-bar-legend";
  STATUS_ORDER.forEach((s) => {
    if (counts[s] === 0) return;
    const item = document.createElement("span");
    item.className = "progress-bar-legend-item";
    const dot = document.createElement("span");
    dot.className = "progress-bar-dot";
    dot.style.backgroundColor = STATUS_COLORS[s];
    item.appendChild(dot);
    item.appendChild(document.createTextNode(STATUS_LABELS[s] + " " + counts[s]));
    legend.appendChild(item);
  });

  bar.appendChild(header);
  bar.appendChild(track);
  bar.appendChild(legend);
  container.appendChild(bar);
}
```

- [ ] **Step 2: Commit**

```bash
git add static/shared.js
git commit -m "feat: add progress bar header component to shared.js"
```

---

## Task 8: Frontend — shared.js Card and Board Rendering

**Files:**
- Modify: `static/shared.js` (append)

- [ ] **Step 1: Add createCollapsedCard and renderBoard**

Append to `static/shared.js`:

```javascript
// ── Card rendering ───────────────────────────────────────
export function createCollapsedCard(idea, { editable = false, onClick }) {
  const card = document.createElement("article");
  card.className = "idea-card idea-card-collapsed";
  if (editable) { card.draggable = true; card.dataset.id = String(idea.id); }
  else { card.classList.add("readonly-card"); }

  const row1 = document.createElement("div");
  row1.className = "card-head";
  const title = document.createElement("h3");
  title.textContent = idea.title || "Untitled idea";
  const pri = document.createElement("span");
  pri.className = "priority-pill";
  pri.textContent = idea.priority || "Medium";
  pri.dataset.priority = normalize(idea.priority || "medium");
  row1.appendChild(title);
  row1.appendChild(pri);

  const summary = document.createElement("p");
  summary.className = "summary summary-clamp";
  summary.textContent = idea.summary || "No summary provided.";

  const row3 = document.createElement("div");
  row3.className = "card-meta-row";
  const cat = document.createElement("span");
  cat.className = "category-pill";
  cat.textContent = idea.category || "Uncategorized";
  row3.appendChild(cat);
  const eff = document.createElement("span");
  eff.className = "effort-chip";
  eff.textContent = (idea.effort || "Unknown") + " effort";
  row3.appendChild(eff);
  if (idea.targetDate) {
    const hint = document.createElement("span");
    hint.className = "card-date-hint";
    hint.textContent = formatDate(idea.targetDate);
    row3.appendChild(hint);
  }

  card.appendChild(row1);
  card.appendChild(summary);
  card.appendChild(row3);

  card.addEventListener("click", (e) => {
    if (e.target.closest("button, input, select, textarea, a")) return;
    if (onClick) onClick(idea);
  });

  return card;
}

export function renderBoard(container, ideas, {
  groupBy = "status", editable = false, onCardClick, onStatusChange = null,
}) {
  container.innerHTML = "";
  const sorted = sortIdeas(ideas);

  let groups, groupLabels, groupColors;

  if (groupBy === "priority") {
    groups = ["critical", "high", "medium", "low"];
    groupLabels = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
    groupColors = { critical: "#e05555", high: "#f07830", medium: "#38c87a", low: "#6a6a68" };
  } else if (groupBy === "category") {
    const cats = [...new Set(sorted.map((i) => i.category || "Uncategorized"))].sort();
    groups = cats;
    groupLabels = Object.fromEntries(cats.map((c) => [c, c]));
    groupColors = {};
  } else if (groupBy === "assignee") {
    const emails = [...new Set(sorted.map((i) => i.assigneeEmail || "__unassigned__"))].sort();
    groups = emails;
    groupLabels = Object.fromEntries(emails.map((e) => [e, e === "__unassigned__" ? "Unassigned" : e]));
    groupColors = {};
  } else {
    groups = STATUS_ORDER;
    groupLabels = STATUS_LABELS;
    groupColors = STATUS_COLORS;
  }

  groups.forEach((gk) => {
    const col = document.createElement("section");
    col.className = "column";
    col.dataset.group = gk;
    if (groupColors[gk]) col.style.borderTopColor = groupColors[gk];

    const heading = document.createElement("h3");
    const count = document.createElement("span");
    count.className = "count";
    const list = document.createElement("div");
    list.className = "card-list";

    let items;
    if (groupBy === "priority") items = sorted.filter((i) => normalize(i.priority) === gk);
    else if (groupBy === "category") items = sorted.filter((i) => (i.category || "Uncategorized") === gk);
    else if (groupBy === "assignee") items = sorted.filter((i) => gk === "__unassigned__" ? !i.assigneeEmail : i.assigneeEmail === gk);
    else items = sorted.filter((i) => i.status === gk);

    count.textContent = String(items.length);
    heading.textContent = groupLabels[gk] || gk;
    heading.appendChild(count);

    items.forEach((idea) => {
      const card = createCollapsedCard(idea, { editable, onClick: onCardClick });
      if (editable) {
        card.addEventListener("dragstart", () => { container._draggingId = idea.id; card.classList.add("dragging"); });
        card.addEventListener("dragend", () => { container._draggingId = null; card.classList.remove("dragging"); });
      }
      list.appendChild(card);
    });

    if (editable && groupBy === "status" && onStatusChange) {
      col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("drag-target"); });
      col.addEventListener("dragleave", () => col.classList.remove("drag-target"));
      col.addEventListener("drop", (e) => {
        e.preventDefault(); col.classList.remove("drag-target");
        if (container._draggingId) onStatusChange(container._draggingId, gk);
      });
    }

    col.appendChild(heading);
    col.appendChild(list);
    container.appendChild(col);
  });
}
```

- [ ] **Step 2: Commit**

```bash
git add static/shared.js
git commit -m "feat: add collapsed card and board rendering to shared.js"
```

---

## Task 9: Frontend — shared.js Lightbox

**Files:**
- Modify: `static/shared.js` (append)

- [ ] **Step 1: Add openLightbox and closeLightbox**

Append to `static/shared.js`. The lightbox creates a modal overlay with:
- Close button, Escape key, backdrop click to close
- Header with title + priority + status pills
- Meta section (submitter, department, assignee)
- Text sections (summary, details, impact) using `escapeHtml` for safety
- Schedule section with start/target dates and elapsed progress bar
- Milestone timeline
- Tags display
- Image gallery
- Admin edit form (when `editable: true`)

```javascript
// ── Lightbox ─────────────────────────────────────────────
export function closeLightbox() {
  const el = document.querySelector(".lightbox-backdrop");
  if (el) {
    if (el._onKeydown) document.removeEventListener("keydown", el._onKeydown);
    el.remove();
  }
  document.body.classList.remove("lightbox-open");
}

export function openLightbox(idea, {
  editable = false, onSave = null, milestones = [], allTags = [],
}) {
  closeLightbox();

  const backdrop = document.createElement("div");
  backdrop.className = "lightbox-backdrop";
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeLightbox(); });

  const panel = document.createElement("div");
  panel.className = "lightbox-panel";

  // Close
  const closeBtn = document.createElement("button");
  closeBtn.type = "button"; closeBtn.className = "lightbox-close"; closeBtn.textContent = "\u00d7";
  closeBtn.addEventListener("click", closeLightbox);
  panel.appendChild(closeBtn);

  // Header
  const header = document.createElement("div");
  header.className = "lightbox-header";
  const titleEl = document.createElement("h2");
  titleEl.textContent = idea.title || "Untitled idea";
  header.appendChild(titleEl);
  const pills = document.createElement("div");
  pills.className = "lightbox-pills";
  const priPill = document.createElement("span");
  priPill.className = "priority-pill";
  priPill.textContent = idea.priority || "Medium";
  priPill.dataset.priority = normalize(idea.priority || "medium");
  const statusPill = document.createElement("span");
  statusPill.className = "status-pill";
  statusPill.textContent = STATUS_LABELS[idea.status] || idea.status;
  statusPill.style.borderColor = STATUS_COLORS[idea.status] || "#6a6a68";
  statusPill.style.color = STATUS_COLORS[idea.status] || "#6a6a68";
  pills.appendChild(priPill);
  pills.appendChild(statusPill);
  header.appendChild(pills);
  panel.appendChild(header);

  // Meta
  const meta = document.createElement("div");
  meta.className = "lightbox-meta";
  [["Submitter", [idea.submitterName, idea.submitterEmail].filter(Boolean).join(" | ")],
   ["Department", idea.department],
   ["Assignee", idea.assigneeEmail || "Unassigned"]].forEach(([label, value]) => {
    if (!value) return;
    const row = document.createElement("div");
    row.className = "lightbox-meta-row";
    const lbl = document.createElement("span");
    lbl.className = "lightbox-meta-label"; lbl.textContent = label;
    const val = document.createElement("span");
    val.className = "lightbox-meta-value"; val.textContent = value;
    row.appendChild(lbl); row.appendChild(val);
    meta.appendChild(row);
  });
  panel.appendChild(meta);

  // Text sections
  [["Summary", idea.summary], ["Details", idea.details], ["Impact", idea.impact]].forEach(([label, text]) => {
    if (!text) return;
    const sec = document.createElement("div");
    sec.className = "lightbox-section";
    const h = document.createElement("h4"); h.textContent = label;
    const p = document.createElement("p"); p.textContent = text;
    sec.appendChild(h); sec.appendChild(p);
    panel.appendChild(sec);
  });

  // Schedule
  if (idea.startDate || idea.targetDate) {
    const sec = document.createElement("div");
    sec.className = "lightbox-section";
    const h = document.createElement("h4"); h.textContent = "Schedule";
    sec.appendChild(h);
    const row = document.createElement("div");
    row.className = "lightbox-schedule";
    if (idea.startDate) {
      const lbl = document.createElement("span"); lbl.className = "lightbox-meta-label"; lbl.textContent = "Start";
      const val = document.createElement("span"); val.className = "lightbox-meta-value"; val.textContent = formatDate(idea.startDate);
      row.appendChild(lbl); row.appendChild(val);
    }
    if (idea.targetDate) {
      const lbl = document.createElement("span"); lbl.className = "lightbox-meta-label"; lbl.textContent = "Target";
      const val = document.createElement("span"); val.className = "lightbox-meta-value"; val.textContent = formatDate(idea.targetDate);
      row.appendChild(lbl); row.appendChild(val);
    }
    sec.appendChild(row);

    if (idea.startDate && idea.targetDate) {
      const start = new Date(idea.startDate).getTime();
      const end = new Date(idea.targetDate).getTime();
      const now = Date.now();
      const total = end - start;
      const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(((now - start) / total) * 100))) : 0;
      const wrap = document.createElement("div");
      wrap.className = "lightbox-schedule-bar-wrap";
      const barOuter = document.createElement("div");
      barOuter.className = "lightbox-schedule-bar";
      const barFill = document.createElement("div");
      barFill.className = "lightbox-schedule-bar-fill";
      barFill.style.width = pct + "%";
      barOuter.appendChild(barFill);
      const pctLabel = document.createElement("span");
      pctLabel.className = "lightbox-schedule-pct";
      pctLabel.textContent = pct + "% elapsed";
      wrap.appendChild(barOuter);
      wrap.appendChild(pctLabel);
      sec.appendChild(wrap);
    }
    panel.appendChild(sec);
  }

  // Milestones
  if (milestones.length > 0) {
    const sec = document.createElement("div");
    sec.className = "lightbox-section";
    const h = document.createElement("h4"); h.textContent = "Timeline";
    sec.appendChild(h);
    const tl = document.createElement("div");
    tl.className = "milestone-timeline";
    milestones.forEach((m) => {
      const entry = document.createElement("div");
      entry.className = "milestone-entry";
      const dot = document.createElement("span");
      dot.className = "milestone-dot";
      dot.style.backgroundColor = STATUS_COLORS[m.status] || "#6a6a68";
      const txt = document.createElement("span");
      txt.className = "milestone-text";
      txt.textContent = STATUS_LABELS[m.status] || m.status;
      const dt = document.createElement("span");
      dt.className = "milestone-date";
      dt.textContent = formatDateTime(m.reachedAt);
      const actor = document.createElement("span");
      actor.className = "milestone-actor";
      actor.textContent = m.setByEmail || "";
      entry.appendChild(dot); entry.appendChild(txt); entry.appendChild(dt); entry.appendChild(actor);
      tl.appendChild(entry);
    });
    sec.appendChild(tl);
    panel.appendChild(sec);
  }

  // Tags
  const tagSec = document.createElement("div");
  tagSec.className = "lightbox-section";
  const tagH = document.createElement("h4"); tagH.textContent = "Tags";
  tagSec.appendChild(tagH);
  const tagList = document.createElement("div");
  tagList.className = "lightbox-tags";
  if (!editable) {
    (idea.tags || []).forEach((tag) => {
      const pill = document.createElement("span"); pill.className = "tag-pill"; pill.textContent = tag;
      tagList.appendChild(pill);
    });
    if (!(idea.tags || []).length) {
      const empty = document.createElement("span"); empty.className = "lightbox-meta-value"; empty.textContent = "No tags";
      tagList.appendChild(empty);
    }
  }
  tagSec.appendChild(tagList);
  panel.appendChild(tagSec);

  // Images
  if ((idea.images || []).length) {
    const sec = document.createElement("div");
    sec.className = "lightbox-section";
    const h = document.createElement("h4"); h.textContent = "Images";
    sec.appendChild(h);
    const strip = document.createElement("div");
    strip.className = "lightbox-image-strip";
    idea.images.forEach((url) => {
      const img = document.createElement("img");
      img.src = url; img.alt = (idea.title || "idea") + " reference"; img.loading = "lazy";
      strip.appendChild(img);
    });
    sec.appendChild(strip);
    panel.appendChild(sec);
  }

  // Edit form (admin)
  if (editable && onSave) {
    const editSec = document.createElement("div");
    editSec.className = "lightbox-edit-section";
    const editH = document.createElement("h4"); editH.textContent = "Edit";
    editSec.appendChild(editH);
    const form = document.createElement("form");
    form.className = "lightbox-edit-form";

    function field(labelText, name, type, value, options) {
      const lbl = document.createElement("label"); lbl.textContent = labelText;
      if (type === "select") {
        const sel = document.createElement("select"); sel.name = name;
        (options || []).forEach((o) => {
          const opt = document.createElement("option");
          opt.value = typeof o === "object" ? o.value : o;
          opt.textContent = typeof o === "object" ? o.label : o;
          sel.appendChild(opt);
        });
        sel.value = value || "";
        lbl.appendChild(sel);
      } else if (type === "textarea") {
        const ta = document.createElement("textarea"); ta.name = name; ta.rows = 3; ta.value = value || "";
        lbl.appendChild(ta);
      } else {
        const inp = document.createElement("input"); inp.type = type; inp.name = name; inp.value = value || "";
        lbl.appendChild(inp);
      }
      form.appendChild(lbl);
    }

    field("Title", "title", "text", idea.title);
    field("Status", "status", "select", idea.status, STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABELS[s] })));
    field("Priority", "priority", "select", idea.priority, ["Critical", "High", "Medium", "Low"]);
    field("Effort", "effort", "select", idea.effort, ["Low", "Medium", "High", "Unknown"]);
    field("Category", "category", "text", idea.category);
    field("Submitter Name", "submitterName", "text", idea.submitterName);
    field("Submitter Email", "submitterEmail", "text", idea.submitterEmail);
    field("Department", "department", "text", idea.department);
    field("Assignee Email", "assigneeEmail", "text", idea.assigneeEmail);
    field("Start Date", "startDate", "date", idea.startDate);
    field("Target Date", "targetDate", "date", idea.targetDate);
    field("Summary", "summary", "textarea", idea.summary);
    field("Details", "details", "textarea", idea.details);
    field("Impact", "impact", "textarea", idea.impact);
    field("Tags (comma separated)", "tags", "text", (idea.tags || []).join(", "));

    const saveBtn = document.createElement("button");
    saveBtn.type = "submit"; saveBtn.className = "mini-button"; saveBtn.textContent = "Save Changes";
    form.appendChild(saveBtn);
    const saveStatus = document.createElement("p"); saveStatus.className = "form-status";
    form.appendChild(saveStatus);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      saveStatus.textContent = "Saving...";
      const tags = form.elements.tags.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
      const payload = {
        title: form.elements.title.value, status: form.elements.status.value,
        priority: form.elements.priority.value, effort: form.elements.effort.value,
        category: form.elements.category.value, submitterName: form.elements.submitterName.value,
        submitterEmail: form.elements.submitterEmail.value, department: form.elements.department.value,
        assigneeEmail: form.elements.assigneeEmail.value, startDate: form.elements.startDate.value,
        targetDate: form.elements.targetDate.value, summary: form.elements.summary.value,
        details: form.elements.details.value, impact: form.elements.impact.value, tags,
      };
      const ok = await onSave(idea.id, payload);
      if (ok) { saveStatus.textContent = "Saved."; setTimeout(closeLightbox, 400); }
      else { saveStatus.textContent = "Save failed."; }
    });

    editSec.appendChild(form);
    panel.appendChild(editSec);
  }

  backdrop.appendChild(panel);
  document.body.appendChild(backdrop);
  function onKey(e) { if (e.key === "Escape") closeLightbox(); }
  document.addEventListener("keydown", onKey);
  backdrop._onKeydown = onKey;
  document.body.classList.add("lightbox-open");
}
```

- [ ] **Step 2: Commit**

```bash
git add static/shared.js
git commit -m "feat: add lightbox detail modal to shared.js"
```

---

## Task 10: Frontend — Rewrite board.js

**Files:**
- Rewrite: `static/board.js`

- [ ] **Step 1: Rewrite board.js**

Replace entire contents of `static/board.js`:

```javascript
import {
  applyFilters, createFilterBar, renderProgressBar,
  renderBoard, openLightbox,
} from "./shared.js";

const filterBarEl = document.getElementById("filter-bar");
const progressBarEl = document.getElementById("progress-bar");
const boardEl = document.getElementById("board");

let ideas = [];
let allTags = [];
let currentFilter = { groupBy: "status" };

function refresh(filterState) {
  currentFilter = filterState;
  const filtered = applyFilters(ideas, filterState);
  renderProgressBar(progressBarEl, filtered);
  renderBoard(boardEl, filtered, {
    groupBy: filterState.groupBy || "status",
    editable: false,
    onCardClick: async (idea) => {
      let milestones = [];
      try {
        const r = await fetch("/api/ideas/" + idea.id + "/milestones");
        if (r.ok) milestones = (await r.json()).milestones || [];
      } catch {}
      openLightbox(idea, { editable: false, milestones });
    },
  });
}

async function loadIdeas() {
  const r = await fetch("/api/public-ideas");
  if (!r.ok) return;
  ideas = (await r.json()).ideas || [];
  createFilterBar(filterBarEl, { ideas, onFilter: refresh, allTags });
  refresh(currentFilter);
}

async function loadTags() {
  try {
    const r = await fetch("/api/tags");
    if (r.ok) allTags = (await r.json()).tags || [];
  } catch {}
}

loadTags().then(loadIdeas);
```

- [ ] **Step 2: Commit**

```bash
git add static/board.js
git commit -m "feat: rewrite board.js as thin ES module orchestrator"
```

---

## Task 11: Frontend — Rewrite dashboard.js

**Files:**
- Rewrite: `static/dashboard.js`

- [ ] **Step 1: Rewrite dashboard.js**

Replace entire contents of `static/dashboard.js`:

```javascript
import {
  applyFilters, createFilterBar, renderProgressBar,
  renderBoard, openLightbox,
} from "./shared.js";

const filterBarEl = document.getElementById("filter-bar");
const progressBarEl = document.getElementById("progress-bar");
const boardEl = document.getElementById("board");
const createUserForm = document.getElementById("create-user-form");
const userFormStatus = document.getElementById("user-form-status");
const usersList = document.getElementById("users-list");
const auditLogsEl = document.getElementById("audit-logs");
const cardStyleForm = document.getElementById("card-style-form");
const styleStatus = document.getElementById("style-status");

let ideas = [], users = [], allTags = [], savedFilters = [];
let currentFilter = { groupBy: "status" };

function refresh(fs) {
  currentFilter = fs;
  const filtered = applyFilters(ideas, fs);
  renderProgressBar(progressBarEl, filtered);
  renderBoard(boardEl, filtered, {
    groupBy: fs.groupBy || "status", editable: true,
    onCardClick: async (idea) => {
      let ms = [];
      try { const r = await fetch("/api/ideas/" + idea.id + "/milestones"); if (r.ok) ms = (await r.json()).milestones || []; } catch {}
      openLightbox(idea, { editable: true, onSave: patchIdea, milestones: ms, allTags });
    },
    onStatusChange: async (id, status) => { if (await patchIdea(id, { status })) loadAuditLogs(); },
  });
}

async function patchIdea(id, patch) {
  const r = await fetch("/api/ideas/" + id, {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!r.ok) return false;
  const d = await r.json();
  const idx = ideas.findIndex((i) => i.id === id);
  if (idx >= 0) ideas[idx] = d.idea;
  rebuildFilters(); refresh(currentFilter);
  return true;
}

function rebuildFilters() {
  createFilterBar(filterBarEl, {
    ideas, onFilter: refresh, savedFilters,
    onSaveFilter: async (name, config) => {
      const r = await fetch("/api/filters", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, filterConfig: config }),
      });
      if (r.ok) { await loadSavedFilters(); rebuildFilters(); }
    },
    onDeleteFilter: async (id) => {
      await fetch("/api/filters/" + id, { method: "DELETE" });
      await loadSavedFilters(); rebuildFilters();
    },
    allTags,
  });
}

async function loadIdeas() {
  const r = await fetch("/api/ideas"); if (!r.ok) return;
  ideas = (await r.json()).ideas || [];
  rebuildFilters(); refresh(currentFilter);
}

async function loadTags() {
  try { const r = await fetch("/api/tags"); if (r.ok) allTags = (await r.json()).tags || []; } catch {}
}

async function loadSavedFilters() {
  try { const r = await fetch("/api/filters"); if (r.ok) savedFilters = (await r.json()).filters || []; } catch {}
}

// ── User management ──
function renderUsers() {
  usersList.innerHTML = "";
  users.forEach((user) => {
    const card = document.createElement("article");
    card.className = "user-card";
    if (!user.isActive) card.classList.add("inactive-user");
    const head = document.createElement("div"); head.className = "user-head";
    const email = document.createElement("strong");
    email.textContent = user.email + (user.isActive ? "" : " (inactive)");
    const role = document.createElement("select");
    role.innerHTML = '<option value="viewer">viewer</option><option value="admin">admin</option>';
    role.value = user.role;
    role.addEventListener("change", async () => {
      const r = await fetch("/api/users/" + user.id + "/role", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: role.value }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); userFormStatus.textContent = d.error || "Role update failed."; role.value = user.role; return; }
      user.role = role.value; userFormStatus.textContent = "Updated role for " + user.email + "."; loadAuditLogs();
    });
    head.appendChild(email); head.appendChild(role);
    const rr = document.createElement("div"); rr.className = "reset-row";
    const np = document.createElement("input"); np.type = "text"; np.placeholder = "New password (min 8 chars)";
    const rb = document.createElement("button"); rb.type = "button"; rb.className = "mini-button"; rb.textContent = "Reset Password";
    rb.addEventListener("click", async () => {
      const r = await fetch("/api/users/" + user.id + "/password", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: np.value }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); userFormStatus.textContent = d.error || "Password reset failed."; return; }
      np.value = ""; userFormStatus.textContent = "Password reset for " + user.email + "."; loadAuditLogs();
    });
    const ab = document.createElement("button"); ab.type = "button"; ab.className = "mini-button";
    ab.textContent = user.isActive ? "Deactivate" : "Reactivate";
    ab.addEventListener("click", async () => {
      const r = await fetch("/api/users/" + user.id + "/active", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); userFormStatus.textContent = d.error || "Could not update user activity."; return; }
      userFormStatus.textContent = user.email + (user.isActive ? " deactivated." : " reactivated."); loadUsers(); loadAuditLogs();
    });
    rr.appendChild(np); rr.appendChild(rb); rr.appendChild(ab);
    card.appendChild(head); card.appendChild(rr); usersList.appendChild(card);
  });
}

async function loadUsers() {
  const r = await fetch("/api/users"); if (!r.ok) return;
  users = (await r.json()).users || []; renderUsers();
}

// ── Audit logs ──
function renderAuditLogs(logs) {
  auditLogsEl.innerHTML = "";
  if (!logs.length) { auditLogsEl.textContent = "No audit logs yet."; return; }
  logs.forEach((log) => {
    const row = document.createElement("div"); row.className = "log-row";
    row.textContent = log.createdAt + " | " + (log.actorEmail || "system") + " | " + log.action + " | " + (log.targetType || "-") + " " + (log.targetId || "");
    auditLogsEl.appendChild(row);
  });
}

async function loadAuditLogs() {
  const r = await fetch("/api/audit-logs?limit=80"); if (!r.ok) return;
  renderAuditLogs((await r.json()).logs || []);
}

// ── Card style ──
async function loadCardStyle() {
  const r = await fetch("/api/card-style"); if (!r.ok) return;
  const d = await r.json();
  if (!d.config) return;
  const c = d.config;
  cardStyleForm.elements.groupBy.value = c.groupBy;
  cardStyleForm.elements.priority_critical.value = c.priorityColors.critical;
  cardStyleForm.elements.priority_high.value = c.priorityColors.high;
  cardStyleForm.elements.priority_medium.value = c.priorityColors.medium;
  cardStyleForm.elements.priority_low.value = c.priorityColors.low;
  const statusMap = {
    status_submitted: "submitted", status_in_discovery: "in_discovery",
    status_ideation: "ideation", status_planned: "planned",
    status_pending_approval: "pending_approval", status_started: "started",
    status_in_progress: "in_progress", status_in_testing: "in_testing",
    status_completed: "completed", status_abandoned: "abandoned",
  };
  for (const [name, key] of Object.entries(statusMap)) {
    if (cardStyleForm.elements[name]) cardStyleForm.elements[name].value = c.statusColors[key] || "#141720";
  }
}

cardStyleForm.addEventListener("submit", async (e) => {
  e.preventDefault(); styleStatus.textContent = "Saving card style...";
  const statusMap = {
    status_submitted: "submitted", status_in_discovery: "in_discovery",
    status_ideation: "ideation", status_planned: "planned",
    status_pending_approval: "pending_approval", status_started: "started",
    status_in_progress: "in_progress", status_in_testing: "in_testing",
    status_completed: "completed", status_abandoned: "abandoned",
  };
  const sc = {};
  for (const [name, key] of Object.entries(statusMap)) {
    if (cardStyleForm.elements[name]) sc[key] = cardStyleForm.elements[name].value;
  }
  const payload = {
    groupBy: cardStyleForm.elements.groupBy.value,
    priorityColors: {
      critical: cardStyleForm.elements.priority_critical.value,
      high: cardStyleForm.elements.priority_high.value,
      medium: cardStyleForm.elements.priority_medium.value,
      low: cardStyleForm.elements.priority_low.value,
    },
    statusColors: sc,
  };
  const r = await fetch("/api/card-style", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!r.ok) { const d = await r.json().catch(() => ({})); styleStatus.textContent = d.error || "Could not save card style."; return; }
  styleStatus.textContent = "Card colors updated."; loadAuditLogs();
});

createUserForm.addEventListener("submit", async (e) => {
  e.preventDefault(); userFormStatus.textContent = "Creating user...";
  const fd = new FormData(createUserForm);
  const r = await fetch("/api/users", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: fd.get("email"), role: fd.get("role"), password: fd.get("password") }),
  });
  if (!r.ok) { const d = await r.json().catch(() => ({})); userFormStatus.textContent = d.error || "Could not create user."; return; }
  createUserForm.reset(); userFormStatus.textContent = "User created."; loadUsers(); loadAuditLogs();
});

Promise.all([loadTags(), loadSavedFilters()]).then(() => {
  loadIdeas(); loadUsers(); loadCardStyle(); loadAuditLogs();
});
```

- [ ] **Step 2: Commit**

```bash
git add static/dashboard.js
git commit -m "feat: rewrite dashboard.js as ES module orchestrator"
```

---

## Task 12: Frontend — Update HTML Templates

**Files:**
- Rewrite: `templates/board.html`
- Rewrite: `templates/dashboard.html`

- [ ] **Step 1: Rewrite board.html**

Replace entire contents of `templates/board.html`:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>TCF Automation Idea Board</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=Epilogue:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="{{ url_for('static', filename='styles.css') }}" />
</head>
<body>
  <header class="topbar">
    <div>
      <p class="eyebrow">TCF Internal Tooling</p>
      <h1>Automation Idea Board</h1>
      <p class="subtitle">Track automation ideas across the pipeline.</p>
    </div>
    <div>
      <a class="admin-link" href="{{ url_for('intake_page') }}">Submit an idea</a>
      <a class="admin-link" href="{{ url_for('login') }}">Admin Login</a>
    </div>
  </header>
  <main class="dashboard-layout">
    <section class="panel board-panel">
      <div id="filter-bar" class="filter-bar"></div>
      <div id="progress-bar"></div>
      <div id="board" class="board"></div>
    </section>
  </main>
  <script type="module" src="{{ url_for('static', filename='board.js') }}"></script>
</body>
</html>
```

- [ ] **Step 2: Rewrite dashboard.html**

Replace entire contents of `templates/dashboard.html`:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>TCF Automation Admin Dashboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=Epilogue:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="{{ url_for('static', filename='styles.css') }}" />
</head>
<body>
  <header class="topbar">
    <div>
      <p class="eyebrow">TCF Internal Tooling</p>
      <h1>Automation Roadmap Dashboard</h1>
      <p class="subtitle">Signed in as {{ user_email }}. Manage ideas, users, logs, and settings.</p>
    </div>
    <a class="logout-link" href="{{ url_for('logout') }}">Log out</a>
  </header>
  <main class="dashboard-layout">
    <section class="panel board-panel">
      <div id="filter-bar" class="filter-bar"></div>
      <div id="progress-bar"></div>
      <div id="board" class="board"></div>
    </section>
    <section class="panel settings-panel">
      <h2>Card Color Settings</h2>
      <p class="subtitle">Choose whether cards are color-coded by priority or by status.</p>
      <form id="card-style-form" class="admin-form">
        <label>Color by
          <select name="groupBy" id="style-group-by">
            <option value="priority">Priority</option>
            <option value="status">Status</option>
          </select>
        </label>
        <div class="style-grid">
          <div>
            <p class="mini-title">Priority colors</p>
            <label>Critical <input type="color" name="priority_critical" /></label>
            <label>High <input type="color" name="priority_high" /></label>
            <label>Medium <input type="color" name="priority_medium" /></label>
            <label>Low <input type="color" name="priority_low" /></label>
          </div>
          <div>
            <p class="mini-title">Status colors</p>
            <label>Submitted <input type="color" name="status_submitted" /></label>
            <label>In Discovery <input type="color" name="status_in_discovery" /></label>
            <label>Ideation <input type="color" name="status_ideation" /></label>
            <label>Planned <input type="color" name="status_planned" /></label>
            <label>Pending Approval <input type="color" name="status_pending_approval" /></label>
            <label>Started <input type="color" name="status_started" /></label>
            <label>In Progress <input type="color" name="status_in_progress" /></label>
            <label>In Testing <input type="color" name="status_in_testing" /></label>
            <label>Completed <input type="color" name="status_completed" /></label>
            <label>Abandoned <input type="color" name="status_abandoned" /></label>
          </div>
        </div>
        <button type="submit">Save Card Colors</button>
      </form>
      <p id="style-status" class="form-status" role="status"></p>
    </section>
    <section class="panel user-panel">
      <h2>User Management</h2>
      <p class="subtitle">Add users, change role, reset passwords, deactivate/reactivate access.</p>
      <form id="create-user-form" class="admin-form">
        <label>Email <input type="email" name="email" required placeholder="user@company.com" /></label>
        <label>Role <select name="role"><option value="viewer">Viewer</option><option value="admin">Admin</option></select></label>
        <label>Temporary password <input type="text" name="password" required minlength="8" placeholder="Minimum 8 characters" /></label>
        <button type="submit">Add User</button>
      </form>
      <p id="user-form-status" class="form-status" role="status"></p>
      <div id="users-list" class="users-list"></div>
    </section>
    <section class="panel logs-panel">
      <h2>Audit Logs</h2>
      <p class="subtitle">Recent security and management actions.</p>
      <div id="audit-logs" class="audit-logs"></div>
    </section>
  </main>
  <script type="module" src="{{ url_for('static', filename='dashboard.js') }}"></script>
</body>
</html>
```

- [ ] **Step 3: Commit**

```bash
git add templates/board.html templates/dashboard.html
git commit -m "feat: update templates for ES modules and new UI containers"
```

---

## Task 13: Frontend — CSS for All New Components

**Files:**
- Modify: `static/styles.css` (append after existing styles)

- [ ] **Step 1: Append all new component CSS**

Append the following to `static/styles.css`. This covers: collapsed cards, filter bar (rows, multi-select dropdown, tag pills, clear button), progress bar (panel, track, segments, legend), lightbox (backdrop, panel, close, header, meta, sections, schedule bar, milestones, tags, images, edit form), and responsive overrides.

See the complete CSS block in the spec task — it's approximately 300 lines covering all the classes referenced by `shared.js`. The key selectors:

```css
/* ── Collapsed cards ── */
.idea-card-collapsed { cursor: pointer; }
.summary-clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin: 4px 0 0; font-size: 12px; color: var(--muted); line-height: 1.45; }
.card-meta-row { display: flex; align-items: center; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
.card-date-hint { font-family: var(--font-mono); font-size: 10px; color: var(--muted); }

/* ── Filter bar ── */
.filter-bar { margin-bottom: 12px; }
.filter-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
.filter-search { flex: 1; min-width: 220px; font-size: 13px; padding: 7px 12px; }
.filter-group-by, .filter-preset { font-size: 13px; padding: 7px 30px 7px 10px; min-width: 160px; }
.filter-row-2 select, .filter-row-2 input[type="date"] { font-size: 13px; padding: 7px 30px 7px 10px; min-width: 130px; width: auto; margin-top: 0; }
.filter-date { max-width: 150px; }
.filter-multiselect { position: relative; }
.filter-multiselect-btn { display: inline-block; width: auto; margin: 0; font-family: var(--font-body); font-size: 13px; font-weight: 400; letter-spacing: normal; text-transform: none; background: var(--surface-2); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 7px 30px 7px 10px; cursor: pointer; min-width: 130px; text-align: left; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='7' viewBox='0 0 11 7'%3E%3Cpath d='M1 1l4.5 4.5L10 1' stroke='%2367718f' stroke-width='1.4' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 10px center; }
.filter-multiselect-btn:hover { border-color: var(--border-hi); transform: none; }
.filter-multiselect-dropdown { position: absolute; top: 100%; left: 0; z-index: 100; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: var(--shadow-sm); padding: 6px 0; min-width: 200px; max-height: 300px; overflow-y: auto; }
.filter-multiselect-dropdown.hidden { display: none; }
.filter-multiselect-option { display: flex; align-items: center; gap: 8px; padding: 5px 12px; font-size: 13px; cursor: pointer; margin: 0; text-transform: none; letter-spacing: normal; font-family: var(--font-body); color: var(--text-2); }
.filter-multiselect-option:hover { background: var(--surface-2); }
.filter-multiselect-option input[type="checkbox"] { width: 14px; height: 14px; margin: 0; padding: 0; display: inline-block; accent-color: var(--accent); }
.filter-tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; flex: 1; }
.filter-tag-input { width: auto; min-width: 140px; flex: 1; font-size: 12px; padding: 5px 10px; margin-top: 0; border: 1px dashed var(--border); background: transparent; }
.filter-tag-pill { font-family: var(--font-mono); font-size: 10px; font-weight: 500; letter-spacing: 0.04em; background: var(--accent-lo); color: var(--accent); border: 1px solid var(--accent-mid); border-radius: 999px; padding: 2px 6px 2px 8px; display: inline-flex; align-items: center; gap: 4px; }
.filter-tag-remove { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; padding: 0; margin: 0; font-size: 12px; background: none; border: none; color: var(--accent); cursor: pointer; border-radius: 50%; line-height: 1; text-transform: none; letter-spacing: normal; font-family: var(--font-body); }
.filter-tag-remove:hover { background: var(--accent-mid); transform: none; }
.filter-clear-btn { display: inline-block; width: auto; margin: 0; padding: 5px 10px; font-size: 11px; background: transparent; color: var(--muted); border: 1px solid var(--border); text-transform: none; letter-spacing: normal; }
.filter-clear-btn:hover { color: var(--accent); border-color: var(--accent-mid); background: var(--accent-lo); transform: none; }
.filter-clear-btn.hidden { display: none; }

/* ── Progress bar ── */
.progress-bar-panel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px 16px; margin-bottom: 12px; }
.progress-bar-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.progress-bar-label { font-family: var(--font-mono); font-size: 11px; font-weight: 500; letter-spacing: 0.10em; text-transform: uppercase; color: var(--muted); }
.progress-bar-total { font-family: var(--font-mono); font-size: 11px; color: var(--text-2); }
.progress-bar-track { display: flex; height: 8px; border-radius: 4px; overflow: hidden; gap: 2px; }
.progress-bar-segment { border-radius: 2px; transition: flex 0.3s ease; }
.progress-bar-legend { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
.progress-bar-legend-item { font-family: var(--font-mono); font-size: 9px; color: var(--muted); display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.progress-bar-dot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; flex-shrink: 0; }

/* ── Lightbox ── */
body.lightbox-open { overflow: hidden; }
.lightbox-backdrop { position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,0.7); display: flex; align-items: center; justify-content: center; padding: 20px; animation: fade-in 0.2s ease both; }
.lightbox-panel { position: relative; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow); width: min(640px, 100%); max-height: 90vh; overflow-y: auto; padding: 28px; animation: fade-up 0.3s cubic-bezier(0.16,1,0.3,1) both; }
.lightbox-panel::-webkit-scrollbar { width: 4px; }
.lightbox-panel::-webkit-scrollbar-track { background: transparent; }
.lightbox-panel::-webkit-scrollbar-thumb { background: var(--border-hi); border-radius: 2px; }
.lightbox-close { position: absolute; top: 16px; right: 16px; width: 32px; height: 32px; padding: 0; margin: 0; display: flex; align-items: center; justify-content: center; font-size: 20px; line-height: 1; background: var(--surface-2); color: var(--muted); border: 1px solid var(--border); border-radius: 8px; cursor: pointer; text-transform: none; letter-spacing: normal; font-family: var(--font-body); }
.lightbox-close:hover { color: var(--text); border-color: var(--border-hi); transform: none; }
.lightbox-header { margin-bottom: 16px; }
.lightbox-header h2 { font-size: 22px; margin: 0 0 8px; padding-right: 40px; }
.lightbox-pills { display: flex; gap: 6px; flex-wrap: wrap; }
.status-pill { font-family: var(--font-mono); font-size: 10px; font-weight: 500; letter-spacing: 0.05em; text-transform: uppercase; border-radius: 999px; padding: 2px 8px; border: 1px solid; background: transparent; }
.lightbox-meta { margin-bottom: 16px; padding: 12px; background: var(--surface-2); border-radius: var(--radius-sm); border: 1px solid var(--border); }
.lightbox-meta-row { display: flex; gap: 12px; align-items: baseline; padding: 3px 0; }
.lightbox-meta-label { font-family: var(--font-mono); font-size: 10px; font-weight: 500; letter-spacing: 0.09em; text-transform: uppercase; color: var(--muted); min-width: 80px; }
.lightbox-meta-value { font-size: 13px; color: var(--text-2); }
.lightbox-section { margin-bottom: 16px; }
.lightbox-section h4 { font-family: var(--font-mono); font-size: 10px; font-weight: 500; letter-spacing: 0.10em; text-transform: uppercase; color: var(--muted); margin: 0 0 6px; }
.lightbox-section p { font-size: 14px; color: var(--text-2); line-height: 1.55; margin: 0; white-space: pre-wrap; }
.lightbox-schedule { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 8px; }
.lightbox-schedule-bar-wrap { display: flex; align-items: center; gap: 10px; }
.lightbox-schedule-bar { flex: 1; height: 6px; background: var(--surface-3); border-radius: 3px; overflow: hidden; min-width: 120px; }
.lightbox-schedule-bar-fill { height: 100%; background: var(--accent); border-radius: 3px; transition: width 0.3s ease; }
.lightbox-schedule-pct { font-family: var(--font-mono); font-size: 10px; color: var(--muted); white-space: nowrap; }
.milestone-timeline { display: flex; flex-direction: column; gap: 0; padding-left: 10px; border-left: 2px solid var(--border); }
.milestone-entry { display: flex; align-items: center; gap: 10px; padding: 6px 0 6px 14px; position: relative; }
.milestone-dot { position: absolute; left: -17px; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--surface); flex-shrink: 0; }
.milestone-text { font-size: 13px; color: var(--text-2); min-width: 120px; }
.milestone-date { font-family: var(--font-mono); font-size: 10px; color: var(--muted); min-width: 130px; }
.milestone-actor { font-family: var(--font-mono); font-size: 10px; color: var(--muted-2); }
.lightbox-tags { display: flex; flex-wrap: wrap; gap: 5px; }
.tag-pill { font-family: var(--font-mono); font-size: 10px; font-weight: 500; letter-spacing: 0.04em; background: var(--purple-lo); color: var(--purple); border: 1px solid rgba(152,112,240,0.22); border-radius: 999px; padding: 2px 8px; }
.lightbox-image-strip { display: flex; gap: 8px; flex-wrap: wrap; }
.lightbox-image-strip img { width: 80px; height: 80px; object-fit: cover; border-radius: var(--radius-xs); border: 1px solid var(--border); transition: transform 0.2s ease; cursor: pointer; }
.lightbox-image-strip img:hover { transform: scale(1.08); }
.lightbox-edit-section { margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border); }
.lightbox-edit-form label { margin-top: 10px; }
.lightbox-edit-form .mini-button { margin-top: 14px; }

/* ── Responsive overrides ── */
@media (max-width: 960px) {
  .filter-row { gap: 6px; }
  .filter-search { min-width: 180px; }
  .lightbox-panel { padding: 20px; }
}
@media (max-width: 640px) {
  .filter-search { min-width: unset; width: 100%; }
  .filter-row-2 select, .filter-row-2 input[type="date"] { min-width: unset; width: 100%; }
  .filter-group-by, .filter-preset { min-width: unset; width: 100%; }
  .lightbox-panel { padding: 16px; border-radius: 12px; }
  .lightbox-header h2 { font-size: 18px; }
  .milestone-entry { flex-wrap: wrap; }
}
```

- [ ] **Step 2: Commit**

```bash
git add static/styles.css
git commit -m "feat: add CSS for collapsed cards, lightbox, filters, progress bar, milestones"
```

---

## Task 14: Integration — End-to-End Verification

- [ ] **Step 1: Start the app and verify it loads**

```bash
cd /home/marcie/automation-ideas-dashboard
source .venv/bin/activate
python app.py &
APP_PID=$!
sleep 2
curl -s http://localhost:5055/board | grep 'type="module"'
curl -s http://localhost:5055/api/public-ideas | python -m json.tool | head -5
kill $APP_PID
```

Expected: The board page includes `type="module"`, and the API returns ideas JSON.

- [ ] **Step 2: Verify new API endpoints**

```bash
cd /home/marcie/automation-ideas-dashboard
source .venv/bin/activate
python app.py &
APP_PID=$!
sleep 2
curl -s -X POST http://localhost:5055/api/ideas \
  -F "submitter_name=Test User" \
  -F "title=Test Idea" \
  -F "summary=Testing new fields" | python -m json.tool | grep -E '"(tags|assigneeEmail|startDate|targetDate)"'
kill $APP_PID
```

Expected: Output shows `"tags": []`, `"assigneeEmail": null`, `"startDate": null`, `"targetDate": null`.

- [ ] **Step 3: Manual browser verification**

Start app: `python app.py`

Verify at `http://localhost:5055/board`:
- Filter bar renders (search, dropdowns, grouping toggle)
- Progress bar renders above board
- Cards are collapsed (title + priority + summary clamp + category/effort)
- Click card opens lightbox with full details
- Lightbox closes on Escape / backdrop / X

Verify at `http://localhost:5055/dashboard` (log in as admin):
- Same filter/progress/card UI
- Click card opens editable lightbox
- Drag-and-drop between status columns works
- All 10 status color inputs visible in settings
- User management and audit logs still work

- [ ] **Step 4: Final commit if any fixes needed**

```bash
git add -A
git commit -m "fix: integration adjustments after end-to-end testing"
```
