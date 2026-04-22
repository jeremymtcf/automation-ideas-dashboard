# Whiteboard + Delete Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add per-idea whiteboard view (draggable note/subtask tiles + Excalidraw drawing layer + card connections + image upload, persisted per idea) and note deletion in the existing lightbox.

**Architecture:** Layered canvas — a custom HTML tile layer (positions saved to new `whiteboard_state` DB table) sits above an Excalidraw React component loaded from CDN. An SVG overlay handles card-to-card connections. All state is saved via `POST /api/whiteboard/<idea_id>`. Route is `/whiteboard/<idea_id>`, opened from the idea lightbox.

**Tech Stack:** Flask + SQLite (backend), vanilla JS ES module (`whiteboard.js`), Excalidraw 0.17.6 + React 18 via unpkg CDN (drawing layer), pytest (backend tests).

**Security note on DOM building:** All tile content is set via `textContent` (never `innerHTML` with user data). Static tile structure uses `innerHTML` with hardcoded template strings only; user-supplied fields are always assigned through `el.textContent = value`.

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `app.py` | Modify | `whiteboard_state` table, DELETE notes, GET/POST whiteboard state, image upload, whiteboard page route |
| `static/shared.js` | Modify | Open Whiteboard button in lightbox header; delete button on note entries |
| `static/styles.css` | Modify | Append whiteboard-specific CSS |
| `templates/whiteboard.html` | Create | Full-page whiteboard template |
| `static/whiteboard.js` | Create | Tile render, drag, connect, Excalidraw bridge, image upload, save |
| `requirements.txt` | Modify | Add `pytest` |
| `tests/conftest.py` | Create | Pytest fixtures |
| `tests/test_notes.py` | Create | Tests for DELETE /api/notes |
| `tests/test_whiteboard.py` | Create | Tests for whiteboard endpoints |
| `tests/test_images.py` | Create | Tests for image upload endpoint |

---

## Task 1: Test Infrastructure

**Files:** `requirements.txt`, `tests/__init__.py`, `tests/conftest.py`

- [ ] **1.1 Add pytest to requirements.txt**

```
Flask>=3.0,<4
msal>=1.28,<2
pytest>=8.0,<9
```

- [ ] **1.2 Install**

```bash
cd /home/marcie/automation-ideas-dashboard && source venv/bin/activate && pip install pytest
```

Expected: `Successfully installed pytest-8.x.x`

- [ ] **1.3 Create tests/__init__.py** — empty file.

- [ ] **1.4 Write tests/conftest.py**

```python
# tests/conftest.py
import pytest
import app as app_module


@pytest.fixture
def client(tmp_path, monkeypatch):
    db = tmp_path / "test.db"
    monkeypatch.setattr(app_module, "DB_PATH", db)
    app_module.init_db()
    app_module.app.config["TESTING"] = True
    app_module.app.config["SECRET_KEY"] = "test-secret"
    with app_module.app.test_client() as c:
        yield c


@pytest.fixture
def admin_client(client):
    with client.session_transaction() as sess:
        sess["user_id"] = "test-admin-id"
        sess["user_role"] = "admin"
        sess["user_email"] = "admin@test.com"
    return client


@pytest.fixture
def idea_id(admin_client):
    resp = admin_client.post("/api/ideas", json={
        "title": "Test Idea", "category": "Test", "status": "submitted",
        "effort": "Low", "priority": "Medium", "summary": "A test idea",
    })
    return resp.get_json()["idea"]["id"]
```

- [ ] **1.5 Verify pytest runs**

```bash
cd /home/marcie/automation-ideas-dashboard && source venv/bin/activate && pytest tests/ -v
```

Expected: `0 tests collected`, no errors.

- [ ] **1.6 Commit**

```bash
git add requirements.txt tests/
git commit -m "test: add pytest infrastructure and conftest"
```

---

## Task 2: Delete Notes Endpoint

**Files:** `app.py`, `tests/test_notes.py`

- [ ] **2.1 Write failing test**

```python
# tests/test_notes.py

def test_delete_note_requires_auth(client, idea_id):
    resp = client.delete("/api/notes/999")
    assert resp.status_code == 401

def test_delete_note_not_found(admin_client, idea_id):
    resp = admin_client.delete("/api/notes/999999")
    assert resp.status_code == 404

def test_delete_note_success(admin_client, idea_id):
    create = admin_client.post(f"/api/ideas/{idea_id}/notes", json={"content": "hello"})
    note_id = create.get_json()["note"]["id"]
    resp = admin_client.delete(f"/api/notes/{note_id}")
    assert resp.status_code == 200
    notes = admin_client.get(f"/api/ideas/{idea_id}/notes").get_json()["notes"]
    assert not any(n["id"] == note_id for n in notes)
```

- [ ] **2.2 Run — confirm failure**

```bash
pytest tests/test_notes.py -v
```

Expected: all 3 `FAILED` (route doesn't exist).

- [ ] **2.3 Add endpoint to app.py — after `update_note` (~line 1378)**

```python
@app.delete("/api/notes/<int:note_id>")
@admin_required
def delete_note(note_id):
    with get_conn() as conn:
        cursor = conn.execute("DELETE FROM idea_notes WHERE id = ?", (note_id,))
        if cursor.rowcount == 0:
            return jsonify({"error": "Note not found"}), 404
    return jsonify({"ok": True})
```

- [ ] **2.4 Run — confirm pass**

```bash
pytest tests/test_notes.py -v
```

Expected: all 3 `PASSED`.

- [ ] **2.5 Commit**

```bash
git add app.py tests/test_notes.py
git commit -m "feat: add DELETE /api/notes/<id> endpoint"
```

---

## Task 3: Whiteboard DB Table + State API

**Files:** `app.py`, `tests/test_whiteboard.py`

- [ ] **3.1 Write failing tests**

```python
# tests/test_whiteboard.py
import app as app_module


def test_whiteboard_table_exists(tmp_path, monkeypatch):
    db = tmp_path / "test.db"
    monkeypatch.setattr(app_module, "DB_PATH", db)
    app_module.init_db()
    conn = app_module.get_conn()
    tables = {r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    ).fetchall()}
    assert "whiteboard_state" in tables


def test_get_whiteboard_no_state(client, idea_id):
    resp = client.get(f"/api/whiteboard/{idea_id}")
    assert resp.status_code == 200
    assert resp.get_json()["state"] is None


def test_get_whiteboard_idea_not_found(client):
    resp = client.get("/api/whiteboard/999999")
    assert resp.status_code == 404


def test_post_whiteboard_requires_auth(client, idea_id):
    resp = client.post(f"/api/whiteboard/{idea_id}", json={})
    assert resp.status_code == 401


def test_post_and_get_whiteboard_state(admin_client, idea_id):
    payload = {
        "tile_data": '[{"type":"note","id":1,"x":80,"y":80}]',
        "connections": '[{"id":1,"fromTileId":"note-1","toTileId":"subtask-2"}]',
        "excalidraw": '{"elements":[],"appState":{}}',
    }
    assert admin_client.post(f"/api/whiteboard/{idea_id}", json=payload).status_code == 200
    state = admin_client.get(f"/api/whiteboard/{idea_id}").get_json()["state"]
    assert state["tile_data"] == payload["tile_data"]
    assert state["connections"] == payload["connections"]
```

- [ ] **3.2 Run — confirm failure**

```bash
pytest tests/test_whiteboard.py -v
```

Expected: all 5 `FAILED`.

- [ ] **3.3 Add `whiteboard_state` table to `init_db()` in app.py**

Find the last `CREATE TABLE IF NOT EXISTS` block in `init_db()` and add after it:

```python
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS whiteboard_state (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id     INTEGER NOT NULL UNIQUE,
                tile_data   TEXT NOT NULL DEFAULT '[]',
                connections TEXT NOT NULL DEFAULT '[]',
                excalidraw  TEXT NOT NULL DEFAULT '{}',
                updated_at  TEXT NOT NULL DEFAULT '',
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
            )
            """
        )
```

- [ ] **3.4 Add GET/POST endpoints to app.py — after the dependencies endpoints (~line 1420)**

```python
@app.get("/api/whiteboard/<int:idea_id>")
def get_whiteboard_state(idea_id):
    with get_conn() as conn:
        idea = conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone()
        if not idea:
            return jsonify({"error": "Idea not found"}), 404
        row = conn.execute(
            "SELECT tile_data, connections, excalidraw, updated_at FROM whiteboard_state WHERE idea_id = ?",
            (idea_id,),
        ).fetchone()
    if not row:
        return jsonify({"state": None})
    return jsonify({"state": {
        "tile_data":   row["tile_data"],
        "connections": row["connections"],
        "excalidraw":  row["excalidraw"],
        "updated_at":  row["updated_at"],
    }})


@app.post("/api/whiteboard/<int:idea_id>")
@login_required
def save_whiteboard_state(idea_id):
    payload    = request.get_json(silent=True) or {}
    tile_data  = payload.get("tile_data",  "[]")
    conns      = payload.get("connections","[]")
    excalidraw = payload.get("excalidraw", "{}")
    ts = now_iso()
    with get_conn() as conn:
        if not conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone():
            return jsonify({"error": "Idea not found"}), 404
        conn.execute(
            """
            INSERT INTO whiteboard_state (idea_id, tile_data, connections, excalidraw, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(idea_id) DO UPDATE SET
                tile_data   = excluded.tile_data,
                connections = excluded.connections,
                excalidraw  = excluded.excalidraw,
                updated_at  = excluded.updated_at
            """,
            (idea_id, tile_data, conns, excalidraw, ts),
        )
    return jsonify({"ok": True, "updated_at": ts})
```

- [ ] **3.5 Add whiteboard page route to app.py — near `/board` and `/dashboard`**

```python
@app.get("/whiteboard/<int:idea_id>")
def whiteboard_page(idea_id):
    with get_conn() as conn:
        idea = conn.execute("SELECT id, title FROM ideas WHERE id = ?", (idea_id,)).fetchone()
    if not idea:
        return "Idea not found", 404
    editable = bool(session.get("user_id") and current_role() == "admin")
    return render_template(
        "whiteboard.html",
        idea_id=idea_id,
        idea_title=idea["title"],
        editable=editable,
        app_root=request.script_root,
    )
```

- [ ] **3.6 Run tests — confirm pass**

```bash
pytest tests/test_whiteboard.py -v
```

Expected: all 5 `PASSED` (page route test needs the template — add a stub first if needed).

- [ ] **3.7 Commit**

```bash
git add app.py tests/test_whiteboard.py
git commit -m "feat: whiteboard_state table, GET/POST API, and page route"
```

---

## Task 4: Image Upload Endpoint

**Files:** `app.py`, `tests/test_images.py`

- [ ] **4.1 Write failing test**

```python
# tests/test_images.py
import io


def test_upload_requires_auth(client, idea_id):
    resp = client.post(f"/api/ideas/{idea_id}/images",
        data={"image": (io.BytesIO(b"x"), "a.png")},
        content_type="multipart/form-data")
    assert resp.status_code == 401


def test_upload_invalid_type(admin_client, idea_id):
    resp = admin_client.post(f"/api/ideas/{idea_id}/images",
        data={"image": (io.BytesIO(b"x"), "a.txt")},
        content_type="multipart/form-data")
    assert resp.status_code == 400


def test_upload_success(admin_client, idea_id, tmp_path, monkeypatch):
    import app as app_module
    monkeypatch.setattr(app_module, "UPLOAD_DIR", tmp_path)
    resp = admin_client.post(f"/api/ideas/{idea_id}/images",
        data={"image": (io.BytesIO(b"\x89PNG"), "photo.png")},
        content_type="multipart/form-data")
    assert resp.status_code == 201
    body = resp.get_json()
    assert "url" in body and body["url"].endswith(".png")
```

- [ ] **4.2 Run — confirm failure**

```bash
pytest tests/test_images.py -v
```

Expected: all 3 `FAILED`.

- [ ] **4.3 Add endpoint to app.py — after `save_whiteboard_state`**

```python
@app.post("/api/ideas/<int:idea_id>/images")
@login_required
def upload_idea_image(idea_id):
    with get_conn() as conn:
        if not conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone():
            return jsonify({"error": "Idea not found"}), 404
    file = request.files.get("image")
    if not file or not file.filename:
        return jsonify({"error": "No file provided"}), 400
    if not allowed_file(file.filename):
        return jsonify({"error": "File type not allowed"}), 400
    ext = Path(file.filename).suffix.lower()
    safe_name = secure_filename(f"{idea_id}_{uuid.uuid4().hex}{ext}")
    file.save(UPLOAD_DIR / safe_name)
    ts = now_iso()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO idea_images (idea_id, file_name, original_name, created_at) VALUES (?, ?, ?, ?)",
            (idea_id, safe_name, file.filename, ts),
        )
    return jsonify({"url": f"/uploads/{safe_name}", "file_name": safe_name}), 201
```

- [ ] **4.4 Run — confirm pass**

```bash
pytest tests/test_images.py -v
```

Expected: all 3 `PASSED`.

- [ ] **4.5 Commit**

```bash
git add app.py tests/test_images.py
git commit -m "feat: POST /api/ideas/<id>/images standalone upload endpoint"
```

---

## Task 5: Whiteboard Template

**Files:** `templates/whiteboard.html`

- [ ] **5.1 Write the template**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{{ idea_title }} — Whiteboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="{{ url_for('static', filename='styles.css') }}" />
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@excalidraw/excalidraw@0.17.6/dist/excalidraw.production.min.js"></script>
</head>
<script>
  window.APP_ROOT   = "{{ app_root }}";
  window.IDEA_ID    = {{ idea_id }};
  window.EDITABLE   = {{ 'true' if editable else 'false' }};
  window.IDEA_TITLE = {{ idea_title | tojson }};
</script>
<body class="wb-body">
  <div class="wb-toolbar">
    <a class="wb-back" href="{{ request.script_root }}/board">&#8592; Board</a>
    <span class="wb-sep">/</span>
    <span class="wb-title">{{ idea_title }}</span>
    <span class="wb-chip wb-chip-blue"  id="wb-subtask-count"></span>
    <span class="wb-chip wb-chip-amber" id="wb-note-count"></span>
    <div class="wb-divider"></div>
    {% if editable %}
    <button class="wb-btn" id="wb-upload-btn">&#8679; Upload Image</button>
    <input type="file" id="wb-upload-input" accept="image/*" style="display:none" />
    <button class="wb-btn wb-btn-primary" id="wb-save-btn">Save</button>
    {% endif %}
    <span class="wb-save-status" id="wb-save-status"></span>
  </div>

  <div class="wb-canvas" id="wb-canvas">
    <!-- Layer 1: Excalidraw (z-index 5) -->
    <div id="excalidraw-container" class="wb-excalidraw-layer"></div>

    <!-- Layer 2: SVG connections (z-index 10) -->
    <svg id="wb-conn-svg" class="wb-conn-layer">
      <defs>
        <marker id="wb-arr" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
          <path d="M1,1 L7,4 L1,7 Z" fill="#9ca3af"/>
        </marker>
        <marker id="wb-arr-temp" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
          <path d="M1,1 L7,4 L1,7 Z" fill="#22c55e"/>
        </marker>
      </defs>
      <line id="wb-temp-line" x1="0" y1="0" x2="0" y2="0"
        stroke="#22c55e" stroke-width="2" stroke-dasharray="5,3"
        marker-end="url(#wb-arr-temp)" style="display:none;pointer-events:none"/>
      <g id="wb-connections"></g>
    </svg>

    <!-- Layer 3: Tiles (z-index 20) -->
    <div id="wb-tile-layer" class="wb-tile-layer"></div>

    <!-- Bottom toolbar -->
    <div class="wb-tool-bar" id="wb-tool-bar">
      <button class="wb-tool active" data-tool="select" title="Select">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M3 1l10 6-5 1.5L6 14z"/></svg>
      </button>
      <button class="wb-tool" data-tool="connect" title="Connect cards">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <circle cx="3.5" cy="12.5" r="2" stroke="currentColor" stroke-width="1.5"/>
          <circle cx="12.5" cy="3.5" r="2" stroke="currentColor" stroke-width="1.5"/>
          <path d="M5.5 10.5L10.5 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M9 5l1.5-.5-.5 1.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="wb-tool-sep"></div>
      <span class="wb-tool-hint">Drawing tools in Excalidraw layer ↓</span>
    </div>

    {% if editable %}
    <div class="wb-drop-zone" id="wb-drop-zone">
      <div class="wb-drop-icon">&#8679;</div>
      Drop image to add
    </div>
    {% endif %}
  </div>

  <script type="module" src="{{ url_for('static', filename='whiteboard.js') }}"></script>
</body>
</html>
```

- [ ] **5.2 Manual check**

Start Flask: `python app.py`. Open `http://localhost:5000/whiteboard/<idea_id>`. Toolbar renders; no JS errors (whiteboard.js 404 expected until Task 6).

- [ ] **5.3 Commit**

```bash
git add templates/whiteboard.html
git commit -m "feat: whiteboard.html template"
```

---

## Task 6: Whiteboard CSS

**Files:** `static/styles.css` — append at end

- [ ] **6.1 Append CSS block**

```css
/* ── Whiteboard ─────────────────────────────────────────── */
.wb-body {
  background: #f0f2f5;
  font-family: -apple-system, BlinkMacSystemFont, 'Inter', system-ui, sans-serif;
  height: 100vh; display: flex; flex-direction: column; overflow: hidden; color: #1a1a2e;
}
.wb-toolbar {
  display: flex; align-items: center; gap: 10px;
  padding: 0 20px; height: 52px; flex-shrink: 0;
  background: #fff; border-bottom: 1px solid #e5e7eb;
  box-shadow: 0 1px 4px rgba(0,0,0,.06); z-index: 200;
}
.wb-back {
  display: flex; align-items: center; gap: 5px;
  color: #6b7280; font-size: 13px; text-decoration: none;
  padding: 5px 8px; border-radius: 6px;
}
.wb-back:hover { background: #f3f4f6; color: #111; }
.wb-sep { color: #d1d5db; font-size: 18px; }
.wb-title { font-size: 15px; font-weight: 600; color: #111827; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-chip { font-size: 11px; font-weight: 500; padding: 2px 9px; border-radius: 20px; white-space: nowrap; }
.wb-chip:empty { display: none; }
.wb-chip-blue  { background: #eff6ff; color: #3b82f6; }
.wb-chip-amber { background: #fffbeb; color: #d97706; }
.wb-divider    { width: 1px; height: 24px; background: #e5e7eb; flex-shrink: 0; }
.wb-btn {
  display: flex; align-items: center; gap: 5px;
  font-size: 13px; font-weight: 500; padding: 6px 12px;
  border-radius: 7px; border: 1px solid #e5e7eb;
  background: #fff; color: #374151; cursor: pointer; white-space: nowrap;
}
.wb-btn:hover { background: #f9fafb; }
.wb-btn-primary { background: #2563eb; color: #fff; border-color: #2563eb; }
.wb-btn-primary:hover { background: #1d4ed8; }
.wb-save-status { font-size: 11px; color: #9ca3af; white-space: nowrap; }

.wb-canvas {
  flex: 1; position: relative; overflow: hidden;
  background-color: #f0f2f5;
  background-image: radial-gradient(circle, #c8d0dc 1px, transparent 1px);
  background-size: 24px 24px;
}
.wb-excalidraw-layer { position: absolute; inset: 0; z-index: 5; }
.wb-excalidraw-layer .excalidraw { height: 100%; }
.wb-conn-layer { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 10; }
.wb-tile-layer { position: absolute; inset: 0; z-index: 20; }

/* Tiles */
.wb-tile {
  position: absolute; border-radius: 10px; background: #fff;
  box-shadow: 0 1px 4px rgba(0,0,0,.07), 0 0 0 1px rgba(0,0,0,.05);
  cursor: grab; user-select: none; transition: box-shadow .15s;
}
.wb-tile:hover { box-shadow: 0 4px 16px rgba(0,0,0,.1), 0 0 0 1px rgba(0,0,0,.06); }
.wb-tile.wb-dragging { box-shadow: 0 12px 36px rgba(0,0,0,.15); transform: scale(1.02); z-index: 999; }

.wb-tile-note    { width: 210px; border-left: 3px solid #fbbf24; }
.wb-tile-subtask { width: 228px; border-left: 3px solid #60a5fa; }
.wb-tile-image   { width: 192px; border-left: 3px solid #c084fc; }

.wb-tile-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 11px 6px; border-radius: 10px 10px 0 0; border-bottom: 1px solid transparent;
}
.wb-tile-note    .wb-tile-header { background: #fffdf5; border-bottom-color: #fef9c3; }
.wb-tile-subtask .wb-tile-header { background: #f8fbff; border-bottom-color: #eff6ff; }
.wb-tile-image   .wb-tile-header { background: #fdf8ff; border-bottom-color: #faf5ff; }

.wb-tile-label { font-size: 9px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.wb-tile-note    .wb-tile-label { color: #d97706; }
.wb-tile-subtask .wb-tile-label { color: #3b82f6; }
.wb-tile-image   .wb-tile-label { color: #9333ea; }

.wb-tile-controls { display: flex; gap: 6px; align-items: center; }
.wb-drag-handle { font-size: 12px; color: #d1d5db; cursor: grab; }
.wb-tile-del {
  width: 18px; height: 18px; display: flex; align-items: center; justify-content: center;
  border-radius: 4px; font-size: 11px; cursor: pointer; color: #9ca3af; opacity: .4;
}
.wb-tile-del:hover { background: #fee2e2; color: #ef4444; opacity: 1; }

.wb-tile-body { padding: 10px 11px; font-size: 13px; color: #374151; line-height: 1.55; min-height: 52px; outline: none; }
.wb-tile-body:focus { background: rgba(248,251,255,.8); border-radius: 4px; }

.wb-tile-dates { display: flex; gap: 6px; align-items: center; padding: 2px 11px 8px; font-size: 10px; color: #93c5fd; }
.wb-date-chip { background: #eff6ff; color: #3b82f6; padding: 2px 7px; border-radius: 4px; font-weight: 600; }

.wb-tile-footer {
  display: flex; align-items: center; gap: 6px; padding: 6px 11px;
  border-top: 1px solid transparent; border-radius: 0 0 10px 10px;
}
.wb-tile-note    .wb-tile-footer { background: #fffdf5; border-top-color: #fef3c7; }
.wb-tile-subtask .wb-tile-footer { background: #f8fbff; border-top-color: #eff6ff; }
.wb-tile-image   .wb-tile-footer { background: #fdf8ff; border-top-color: #faf5ff; }

.wb-avatar {
  width: 20px; height: 20px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font-size: 8px; font-weight: 700; color: #fff; flex-shrink: 0; background: #6b7280;
}
.wb-tile-user { font-size: 10px; font-weight: 600; color: #6b7280; flex: 1; }
.wb-tile-date { font-size: 10px; color: #d1d5db; }

.wb-tile-img-area {
  height: 100px; background: linear-gradient(135deg, #faf5ff, #f3e8ff);
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 6px; color: #a855f7; font-size: 11px; font-weight: 500; overflow: hidden;
}
.wb-tile-img-area img { max-width: 100%; max-height: 90px; object-fit: contain; }

/* Connect mode */
.wb-conn-port {
  position: absolute; bottom: -6px; right: -6px;
  width: 13px; height: 13px; border-radius: 50%;
  background: #22c55e; border: 2px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.15);
  cursor: crosshair; z-index: 30; display: none;
}
.wb-connect-mode .wb-tile:hover .wb-conn-port { display: block; }
.wb-connect-mode .wb-tile:hover { box-shadow: 0 0 0 2.5px #22c55e, 0 4px 16px rgba(0,0,0,.1); }

/* Bottom toolbar */
.wb-tool-bar {
  position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%);
  background: #fff; border: 1px solid #e5e7eb; border-radius: 12px;
  display: flex; align-items: center; gap: 4px; padding: 6px 8px;
  box-shadow: 0 4px 20px rgba(0,0,0,.1); z-index: 100;
}
.wb-tool {
  width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;
  border-radius: 8px; cursor: pointer; color: #6b7280;
  border: none; background: transparent; transition: all .1s;
}
.wb-tool:hover { background: #f3f4f6; color: #111; }
.wb-tool.active { background: #eff6ff; color: #2563eb; box-shadow: inset 0 0 0 1.5px #bfdbfe; }
.wb-tool.active-connect { background: #f0fdf4; color: #16a34a; box-shadow: inset 0 0 0 1.5px #bbf7d0; }
.wb-tool-sep { width: 1px; height: 24px; background: #e5e7eb; margin: 0 2px; }
.wb-tool-hint { font-size: 10px; color: #9ca3af; white-space: nowrap; padding: 0 4px; }

/* Drop zone */
.wb-drop-zone {
  position: absolute; right: 20px; bottom: 20px;
  border: 2px dashed #d1d5db; border-radius: 10px;
  padding: 12px 18px; text-align: center; color: #9ca3af;
  font-size: 11px; font-weight: 500; cursor: pointer; z-index: 100;
  background: rgba(255,255,255,.85); backdrop-filter: blur(4px); transition: all .2s;
}
.wb-drop-zone:hover, .wb-drop-zone.wb-drop-active { border-color: #3b82f6; color: #3b82f6; background: #eff6ff; }
.wb-drop-icon { font-size: 20px; margin-bottom: 4px; }
```

- [ ] **6.2 Verify styling**

Open `http://localhost:5000/whiteboard/<idea_id>`. Toolbar should be styled. (Tiles won't appear until Task 7.)

- [ ] **6.3 Commit**

```bash
git add static/styles.css
git commit -m "feat: whiteboard CSS"
```

---

## Task 7: whiteboard.js — Complete Implementation

**Files:** `static/whiteboard.js`

This task builds the full JS file in one shot. The DOM construction pattern: static structural HTML via `innerHTML` (no user data), user-supplied fields set via `textContent` after insertion.

- [ ] **7.1 Create static/whiteboard.js**

```javascript
/* static/whiteboard.js */
const API_BASE  = window.APP_ROOT || "";
const IDEA_ID   = window.IDEA_ID;
const EDITABLE  = window.EDITABLE;

const canvas    = document.getElementById("wb-canvas");
const tileLayer = document.getElementById("wb-tile-layer");
const connGroup = document.getElementById("wb-connections");
const tempLine  = document.getElementById("wb-temp-line");

// ── State ──────────────────────────────────────────────────
let tiles         = [];   // [{type, id, tileId, el}]
let connections   = [];   // [{id, fromTileId, toTileId}]
let connIdCounter = 0;
let isDirty       = false;
let currentTool   = "select";
let excalidrawAPI = null;
let connectingFrom = null;
let dragTile = null, dragOx = 0, dragOy = 0;

// ── Helpers ────────────────────────────────────────────────
function avatarBg(email) {
  const cols = ["#3b82f6","#10b981","#f59e0b","#ef4444","#8b5cf6","#ec4899","#14b8a6"];
  let h = 0;
  for (let i = 0; i < (email || "").length; i++) h = (h * 31 + email.charCodeAt(i)) & 0xffffffff;
  return cols[Math.abs(h) % cols.length];
}
function initials(email) {
  if (!email) return "?";
  const p = email.split("@")[0].split(/[._-]/);
  return ((p[0][0] || "") + (p[1] ? p[1][0] : "")).toUpperCase().slice(0, 2);
}
function fmtDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function setSaveStatus(msg) {
  const el = document.getElementById("wb-save-status");
  if (el) el.textContent = msg;
}

// ── Tile creation (safe DOM — user content via textContent only) ──
const NOTE_TMPL = `
  <div class="wb-tile-header">
    <span class="wb-tile-label">Note</span>
    <div class="wb-tile-controls">
      <span class="wb-drag-handle">&#8942;</span>
      <span class="wb-tile-del" data-del>&#10005;</span>
    </div>
  </div>
  <div class="wb-tile-body" data-field="content"></div>
  <div class="wb-tile-footer">
    <div class="wb-avatar" data-avatar></div>
    <span class="wb-tile-user" data-user></span>
    <span class="wb-tile-date" data-date></span>
  </div>
  <div class="wb-conn-port"></div>`;

const SUBTASK_TMPL = `
  <div class="wb-tile-header">
    <span class="wb-tile-label">Subtask</span>
    <div class="wb-tile-controls">
      <span class="wb-drag-handle">&#8942;</span>
      <span class="wb-tile-del" data-del>&#10005;</span>
    </div>
  </div>
  <div class="wb-tile-body" data-field="title"></div>
  <div class="wb-tile-dates" data-dates></div>
  <div class="wb-tile-footer">
    <div class="wb-avatar" data-avatar></div>
    <span class="wb-tile-user" data-user></span>
    <span class="wb-tile-date" data-date></span>
  </div>
  <div class="wb-conn-port"></div>`;

const IMAGE_TMPL = `
  <div class="wb-tile-header">
    <span class="wb-tile-label">Image</span>
    <div class="wb-tile-controls">
      <span class="wb-drag-handle">&#8942;</span>
      <span class="wb-tile-del" data-del>&#10005;</span>
    </div>
  </div>
  <div class="wb-tile-img-area" data-img-area></div>
  <div class="wb-tile-footer">
    <span class="wb-tile-user" data-user></span>
    <span class="wb-tile-date" data-date></span>
  </div>
  <div class="wb-conn-port"></div>`;

function fillTile(el, type, data) {
  if (type === "note") {
    el.querySelector("[data-field=content]").textContent = data.content || "";
    const av = el.querySelector("[data-avatar]");
    av.textContent = initials(data.authorEmail);
    av.style.background = avatarBg(data.authorEmail);
    el.querySelector("[data-user]").textContent = data.authorEmail || "Unknown";
    el.querySelector("[data-date]").textContent = fmtDate(data.createdAt);
  } else if (type === "subtask") {
    el.querySelector("[data-field=title]").textContent = data.title || "";
    const datesEl = el.querySelector("[data-dates]");
    if (data.startDate || data.targetDate) {
      if (data.startDate) {
        const chip = document.createElement("span");
        chip.className = "wb-date-chip";
        chip.textContent = data.startDate;
        datesEl.appendChild(chip);
      }
      if (data.startDate && data.targetDate) {
        const arrow = document.createElement("span");
        arrow.textContent = "→";
        datesEl.appendChild(arrow);
      }
      if (data.targetDate) {
        const chip = document.createElement("span");
        chip.className = "wb-date-chip";
        chip.textContent = data.targetDate;
        datesEl.appendChild(chip);
      }
    }
    const av = el.querySelector("[data-avatar]");
    av.textContent = initials(data.createdBy);
    av.style.background = avatarBg(data.createdBy);
    el.querySelector("[data-user]").textContent = data.createdBy || "";
    el.querySelector("[data-date]").textContent = fmtDate(data.createdAt);
  } else if (type === "image") {
    const imgArea = el.querySelector("[data-img-area]");
    const img = document.createElement("img");
    img.alt = data.fileName || "image";
    img.src = API_BASE + (data.url || "");
    imgArea.appendChild(img);
    el.querySelector("[data-user]").textContent = data.fileName || "";
    el.querySelector("[data-date]").textContent = fmtDate(data.createdAt);
  }
  // Remove delete button for read-only viewers
  if (!EDITABLE) {
    const del = el.querySelector("[data-del]");
    if (del) del.remove();
  }
  // Enable contenteditable for admins
  if (EDITABLE) {
    const field = el.querySelector("[data-field]");
    if (field) field.contentEditable = "true";
  }
}

function createTile(type, data, x, y) {
  const tileId = `${type}-${data.id}`;
  const el = document.createElement("div");
  el.className = `wb-tile wb-tile-${type}`;
  el.id = tileId;
  el.dataset.type = type;
  el.dataset.id   = String(data.id);
  el.style.left   = x + "px";
  el.style.top    = y + "px";
  if (type === "note")    el.innerHTML = NOTE_TMPL;
  if (type === "subtask") el.innerHTML = SUBTASK_TMPL;
  if (type === "image")   el.innerHTML = IMAGE_TMPL;
  fillTile(el, type, data);
  tileLayer.appendChild(el);
  const tile = { type, id: data.id, tileId, el };
  tiles.push(tile);
  return tile;
}

// ── Layout helpers ─────────────────────────────────────────
function autoLayout(notes, subtasks) {
  let y = 80;
  (subtasks || []).forEach(s => { createTile("subtask", s, 80, y); y += 165; });
  y = 80;
  (notes || []).forEach(n => { createTile("note", n, 420, y); y += 145; });
}

function restoreLayout(tileData, noteMap, subtaskMap) {
  (JSON.parse(tileData || "[]")).forEach(td => {
    const src = td.type === "note" ? noteMap[td.id] : subtaskMap[td.id];
    if (src) createTile(td.type, src, td.x, td.y);
  });
}

function updateCounts(notes, subtasks) {
  const nc = document.getElementById("wb-note-count");
  const sc = document.getElementById("wb-subtask-count");
  if (nc) nc.textContent = `${(notes||[]).length} note${(notes||[]).length !== 1 ? "s" : ""}`;
  if (sc) sc.textContent = `${(subtasks||[]).length} subtask${(subtasks||[]).length !== 1 ? "s" : ""}`;
}

// ── Connection rendering ────────────────────────────────────
function tileCenter(el) {
  return { x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2 };
}
function tileEdge(el, toX, toY) {
  const cx = el.offsetLeft + el.offsetWidth / 2, cy = el.offsetTop + el.offsetHeight / 2;
  const hw = el.offsetWidth / 2, hh = el.offsetHeight / 2;
  const dx = toX - cx, dy = toY - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = Math.min(hw / Math.abs(dx || 0.001), hh / Math.abs(dy || 0.001));
  return { x: cx + dx * s, y: cy + dy * s };
}

function renderConnections() {
  while (connGroup.firstChild) connGroup.removeChild(connGroup.firstChild);
  connections.forEach(conn => {
    const fromEl = document.getElementById(conn.fromTileId);
    const toEl   = document.getElementById(conn.toTileId);
    if (!fromEl || !toEl) return;
    const tc = tileCenter(toEl), fc = tileCenter(fromEl);
    const p1 = tileEdge(fromEl, tc.x, tc.y), p2 = tileEdge(toEl, fc.x, fc.y);
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const d = `M${p1.x},${p1.y} C${p1.x+dx*.3-dy*.1},${p1.y+dy*.3+dx*.1} ${p2.x-dx*.3-dy*.1},${p2.y-dy*.3+dx*.1} ${p2.x},${p2.y}`;
    const g   = document.createElementNS("http://www.w3.org/2000/svg", "g");
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
    hit.setAttribute("d", d); hit.setAttribute("stroke", "transparent");
    hit.setAttribute("stroke-width", "12"); hit.setAttribute("fill", "none");
    hit.style.cursor = "pointer";
    hit.addEventListener("click", () => {
      connections = connections.filter(c => c.id !== conn.id);
      renderConnections(); markDirty();
    });
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d); path.setAttribute("stroke", "#9ca3af");
    path.setAttribute("stroke-width", "1.8"); path.setAttribute("fill", "none");
    path.setAttribute("marker-end", "url(#wb-arr)"); path.style.pointerEvents = "none";
    g.appendChild(hit); g.appendChild(path); connGroup.appendChild(g);
  });
}

// ── Event handlers ─────────────────────────────────────────
tileLayer.addEventListener("mousedown", e => {
  const tile = e.target.closest(".wb-tile");
  if (!tile) return;
  if (e.target.isContentEditable) return;
  if (e.target.closest("[data-del]")) return;

  if (currentTool === "connect") {
    e.preventDefault();
    connectingFrom = tile;
    const c = tileCenter(tile), rect = canvas.getBoundingClientRect();
    tempLine.setAttribute("x1", c.x); tempLine.setAttribute("y1", c.y);
    tempLine.setAttribute("x2", e.clientX - rect.left);
    tempLine.setAttribute("y2", e.clientY - rect.top);
    tempLine.style.display = "block";
    return;
  }
  if (currentTool === "select") {
    dragTile = tile;
    dragOx = e.clientX - tile.offsetLeft;
    dragOy = e.clientY - tile.offsetTop;
    tile.classList.add("wb-dragging");
    e.preventDefault();
  }
});

tileLayer.addEventListener("mouseup", e => {
  if (currentTool === "connect" && connectingFrom) {
    const target = e.target.closest(".wb-tile");
    if (target && target !== connectingFrom) {
      connections.push({ id: ++connIdCounter, fromTileId: connectingFrom.id, toTileId: target.id });
      renderConnections(); markDirty();
    }
    tempLine.style.display = "none"; connectingFrom = null;
  }
});

window.addEventListener("mousemove", e => {
  if (dragTile) {
    dragTile.style.left = (e.clientX - dragOx) + "px";
    dragTile.style.top  = (e.clientY - dragOy) + "px";
    renderConnections();
  }
  if (connectingFrom) {
    const rect = canvas.getBoundingClientRect();
    tempLine.setAttribute("x2", e.clientX - rect.left);
    tempLine.setAttribute("y2", e.clientY - rect.top);
  }
});

window.addEventListener("mouseup", () => {
  if (dragTile) { dragTile.classList.remove("wb-dragging"); dragTile = null; renderConnections(); markDirty(); }
  if (connectingFrom) { tempLine.style.display = "none"; connectingFrom = null; }
});

// Inline edit save on blur
tileLayer.addEventListener("blur", async e => {
  if (!e.target.isContentEditable || !EDITABLE) return;
  const tile  = e.target.closest(".wb-tile");
  if (!tile) return;
  const type  = tile.dataset.type;
  const id    = parseInt(tile.dataset.id, 10);
  const field = e.target.dataset.field;
  const value = e.target.textContent.trim();
  if (!value) return;
  if (type === "note" && field === "content") {
    await fetch(`${API_BASE}/api/notes/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: value }),
    });
  }
  if (type === "subtask" && field === "title") {
    await fetch(`${API_BASE}/api/subtasks/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: value }),
    });
  }
  markDirty();
}, true);

// Delete on ✕
tileLayer.addEventListener("click", async e => {
  const btn = e.target.closest("[data-del]");
  if (!btn || !EDITABLE) return;
  const tile = btn.closest(".wb-tile");
  if (!tile) return;
  const type = tile.dataset.type;
  const id   = parseInt(tile.dataset.id, 10);
  if (type === "note")    await fetch(`${API_BASE}/api/notes/${id}`,    { method: "DELETE" });
  if (type === "subtask") await fetch(`${API_BASE}/api/subtasks/${id}`, { method: "DELETE" });
  connections = connections.filter(c => c.fromTileId !== tile.id && c.toTileId !== tile.id);
  tiles = tiles.filter(t => t.tileId !== tile.id);
  tile.remove(); renderConnections(); markDirty();
});

// Tool buttons
document.querySelectorAll(".wb-tool[data-tool]").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".wb-tool").forEach(b => b.classList.remove("active", "active-connect"));
    currentTool = btn.dataset.tool;
    if (currentTool === "connect") {
      btn.classList.add("active-connect");
      tileLayer.classList.add("wb-connect-mode");
    } else {
      btn.classList.add("active");
      tileLayer.classList.remove("wb-connect-mode");
    }
  });
});

// ── Excalidraw ─────────────────────────────────────────────
function mountExcalidraw(savedScene) {
  if (typeof ExcalidrawLib === "undefined") {
    console.warn("Excalidraw CDN unavailable — drawing layer disabled");
    return;
  }
  const { Excalidraw } = ExcalidrawLib;
  const container = document.getElementById("excalidraw-container");
  const initialData = savedScene
    ? { elements: savedScene.elements || [], appState: savedScene.appState || {} }
    : { elements: [], appState: { viewBackgroundColor: "transparent" } };
  function App() {
    return React.createElement(Excalidraw, {
      excalidrawAPI: api => { excalidrawAPI = api; },
      initialData,
      onChange: markDirty,
    });
  }
  ReactDOM.createRoot(container).render(React.createElement(App));
}

function getExcalidrawScene() {
  if (!excalidrawAPI) return "{}";
  return JSON.stringify({
    elements: excalidrawAPI.getSceneElements(),
    appState: { viewBackgroundColor: excalidrawAPI.getAppState().viewBackgroundColor },
  });
}

// ── Image upload ────────────────────────────────────────────
async function uploadImageFile(file) {
  if (!file || !file.type.startsWith("image/")) return;
  setSaveStatus("Uploading…");
  const fd = new FormData();
  fd.append("image", file);
  try {
    const res = await fetch(`${API_BASE}/api/ideas/${IDEA_ID}/images`, { method: "POST", body: fd });
    if (!res.ok) { setSaveStatus("Upload failed"); return; }
    const { url, file_name } = await res.json();
    const cx = Math.max(80, canvas.clientWidth  / 2 - 96);
    const cy = Math.max(80, canvas.clientHeight / 2 - 80);
    createTile("image", { id: Date.now(), url, fileName: file_name, createdAt: new Date().toISOString() }, cx, cy);
    setSaveStatus("Uploaded — save to keep"); markDirty();
  } catch { setSaveStatus("Upload error"); }
}

const uploadBtn   = document.getElementById("wb-upload-btn");
const uploadInput = document.getElementById("wb-upload-input");
if (uploadBtn && uploadInput) {
  uploadBtn.addEventListener("click", () => uploadInput.click());
  uploadInput.addEventListener("change", e => { if (e.target.files[0]) uploadImageFile(e.target.files[0]); });
}
const dropZone = document.getElementById("wb-drop-zone");
if (dropZone) {
  dropZone.addEventListener("dragover",  e => { e.preventDefault(); dropZone.classList.add("wb-drop-active"); });
  dropZone.addEventListener("dragleave", ()  => dropZone.classList.remove("wb-drop-active"));
  dropZone.addEventListener("drop", e => {
    e.preventDefault(); dropZone.classList.remove("wb-drop-active");
    if (e.dataTransfer.files[0]) uploadImageFile(e.dataTransfer.files[0]);
  });
}
canvas.addEventListener("dragover", e => e.preventDefault());
canvas.addEventListener("drop", e => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f && f.type.startsWith("image/")) uploadImageFile(f);
});

// ── Save ────────────────────────────────────────────────────
let autosaveTimer = null;

function markDirty() {
  isDirty = true; setSaveStatus("Unsaved changes");
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(saveState, 3000);
}

async function saveState() {
  const tileData = tiles.map(t => ({
    type: t.type, id: t.id,
    x: parseInt(t.el.style.left, 10),
    y: parseInt(t.el.style.top,  10),
  }));
  setSaveStatus("Saving…");
  try {
    const res = await fetch(`${API_BASE}/api/whiteboard/${IDEA_ID}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tile_data:   JSON.stringify(tileData),
        connections: JSON.stringify(connections),
        excalidraw:  getExcalidrawScene(),
      }),
    });
    setSaveStatus(res.ok ? "All changes saved" : "Error saving");
    if (res.ok) isDirty = false;
  } catch { setSaveStatus("Error saving"); }
}

const saveBtn = document.getElementById("wb-save-btn");
if (saveBtn) saveBtn.addEventListener("click", saveState);

// ── Init ────────────────────────────────────────────────────
async function initWhiteboard() {
  setSaveStatus("Loading…");
  const [stateRes, notesRes, subtasksRes] = await Promise.all([
    fetch(`${API_BASE}/api/whiteboard/${IDEA_ID}`),
    fetch(`${API_BASE}/api/ideas/${IDEA_ID}/notes`),
    fetch(`${API_BASE}/api/ideas/${IDEA_ID}/subtasks`),
  ]);
  const { state }    = await stateRes.json();
  const { notes }    = await notesRes.json();
  const { subtasks } = await subtasksRes.json();

  updateCounts(notes, subtasks);

  const noteMap    = Object.fromEntries((notes    || []).map(n => [n.id, n]));
  const subtaskMap = Object.fromEntries((subtasks || []).map(s => [s.id, s]));

  if (state) {
    restoreLayout(state.tile_data, noteMap, subtaskMap);
    connections   = JSON.parse(state.connections || "[]");
    connIdCounter = connections.reduce((m, c) => Math.max(m, c.id || 0), 0);
    renderConnections();
    mountExcalidraw(state.excalidraw ? JSON.parse(state.excalidraw) : null);
  } else {
    autoLayout(notes || [], subtasks || []);
    mountExcalidraw(null);
  }
  setSaveStatus("All changes saved");
}

initWhiteboard();
```

- [ ] **7.2 Manual integration test**

1. Open `http://localhost:5000/whiteboard/<idea_id>` as admin. Tiles appear in two columns.
2. Drag tiles — they move. After 3 seconds, status shows "All changes saved".
3. Reload — tiles are in their saved positions.
4. Click Connect tool, drag from one tile to another — grey bezier arrow appears.
5. Click an existing arrow — it disappears.
6. Edit a note tile body, click away — blur saves. Open lightbox for the idea — note content updated.
7. Click ✕ on a tile — tile and its connections removed. Lightbox confirms deletion.
8. Draw shapes in the Excalidraw layer below the tiles.
9. Click Save — Excalidraw drawing persists on reload.
10. Upload an image via toolbar button or drag-drop — image tile appears.

- [ ] **7.3 Commit**

```bash
git add static/whiteboard.js
git commit -m "feat: whiteboard.js — tiles, drag, connect, Excalidraw, image upload, save"
```

---

## Task 8: Lightbox — Open Whiteboard Button + Note Delete Button

**Files:** `static/shared.js`

- [ ] **8.1 Add Open Whiteboard button to lightbox header**

In `shared.js`, find the block that conditionally adds the "Save Changes" button (around line 1383):

```javascript
  if (editable && onSave) {
    headerSaveBtn = document.createElement("button");
    // ...
    panel.appendChild(headerSaveBtn);
  }
```

Add the whiteboard link **immediately after** that `if` block, before the `// Header` comment:

```javascript
  const whiteboardBtn = document.createElement("a");
  whiteboardBtn.href = `${API_BASE}/whiteboard/${idea.id}`;
  whiteboardBtn.className = "mini-button";
  whiteboardBtn.style.cssText = "border-color:#3a5a3a;color:#8ec08e;text-decoration:none";
  whiteboardBtn.textContent = "Open Whiteboard \u2197";
  panel.appendChild(whiteboardBtn);
```

- [ ] **8.2 Add delete button to each note entry**

In `shared.js`, find the `if (editable)` block inside the notes loop (around line 1683):

```javascript
      if (editable) {
        const dateInput = document.createElement("input");
        // ...
        entry.appendChild(dateInput);
      }
```

Inside that same `if (editable)` block, after `entry.appendChild(dateInput)`:

```javascript
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "mini-button";
        delBtn.style.cssText = "border-color:#5a3030;color:#c05050;margin-left:auto";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", async () => {
          const res = await fetch(API_BASE + "/api/notes/" + n.id, { method: "DELETE" });
          if (res.ok) entry.remove();
        });
        entry.appendChild(delBtn);
```

- [ ] **8.3 Manual test**

1. Open the board and click any idea card → lightbox opens.
2. "Open Whiteboard ↗" link visible in header → navigates to `/whiteboard/<id>`.
3. As admin, notes in lightbox each have a "Delete" button → clicking removes the note from the list immediately.
4. Confirm deleted note is also gone from the whiteboard tiles on reload.

- [ ] **8.4 Commit**

```bash
git add static/shared.js
git commit -m "feat: Open Whiteboard button and note delete in lightbox"
```

---

## Final Verification

- [ ] **Run all backend tests**

```bash
cd /home/marcie/automation-ideas-dashboard && source venv/bin/activate && pytest tests/ -v
```

Expected: all tests `PASSED`.

- [ ] **End-to-end smoke test** (manual, as admin)

1. Submit or open any idea → lightbox → "Open Whiteboard ↗"
2. Whiteboard loads tiles, Excalidraw layer active
3. Drag tiles → autosave fires → reload → positions preserved
4. Draw something in Excalidraw → save → reload → drawing preserved
5. Connect two tiles → save → reload → connection preserved
6. Upload image → save → reload → image tile preserved
7. Edit note body → blur → lightbox shows updated content
8. Delete a subtask tile → lightbox shows subtask gone
9. Delete note in lightbox → note tile gone from whiteboard on next open

- [ ] **Final commit**

```bash
git add -A && git status   # confirm no surprises
git commit -m "feat: whiteboard complete — tiles, Excalidraw, connections, image upload, note delete"
```
