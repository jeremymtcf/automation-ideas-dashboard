# Whiteboard Feature — Design Spec
**Date:** 2026-04-22
**Project:** automation-ideas-dashboard

---

## Overview

Two related features:

1. **Delete notes** — add a delete affordance to notes in the existing lightbox detail view, mirroring the existing subtask delete pattern.
2. **Per-idea whiteboard** — a full-page canvas view scoped to a single idea, auto-populated with that idea's notes and subtasks as draggable tiles, with a card connection tool, image upload/drop, and an embedded Excalidraw iframe for free-form diagramming. Canvas state (tile positions, connections, Excalidraw scene) persists per idea.

---

## 1. Delete Notes

### Backend
Add `DELETE /api/notes/<note_id>` to `app.py`, following the same pattern as `DELETE /api/subtasks/<subtask_id>` (line 1309). Requires `@login_required`.

### Frontend
Add a delete button (✕) to each note row in the lightbox note list (`shared.js` around line 1656–1729). Visible and active only when `editable: true` is passed to `openLightbox`. On click: call `DELETE /api/notes/<note_id>`, remove the DOM element, refresh the note counter if present. No confirmation dialog — matches the existing subtask UX.

---

## 2. Per-Idea Whiteboard

### Entry Point
An **"Open Whiteboard"** button in the lightbox header (`shared.js`, near the "Save Changes" button, ~line 1383). Navigates to `/whiteboard/<idea_id>`. Visible to all users; editing is admin-only (see Auth below).

### Route
`GET /whiteboard/<idea_id>` — new Flask route in `app.py`. Requires the idea to exist (404 otherwise). Passes `idea`, `editable` (True if admin), and `app_root` to the template.

### Template
New `templates/whiteboard.html`. Full-page layout: toolbar + canvas. Does **not** extend a base template (none exists); imports `styles.css` and a new `static/whiteboard.js`.

### Canvas Architecture — Two Layers

#### Layer 1: Tile Layer (foreground, z-index: 20)
Absolutely-positioned `<div>` elements representing notes, subtasks, and uploaded images. Draggable via pointer events. Each tile has:
- **Header:** type label (Note / Subtask / Image), drag handle, delete button
- **Body:** `contenteditable` for notes and subtask titles; image preview for image tiles
- **Footer:** avatar initials, author display name, created date
- **Color coding:** muted left-border accent — amber (#fbbf24) for notes, blue (#60a5fa) for subtasks, purple (#c084fc) for images. Headers and footers use a very light tint of the accent color. Body is white.

#### Layer 2: Excalidraw iframe (background, z-index: 5)
Excalidraw embedded via `<iframe src="https://excalidraw.com">` (or self-hosted build). The iframe fills the canvas behind the tile layer. On load, the saved Excalidraw scene JSON is injected via `postMessage` using the `updateScene` Excalidraw API. On scene change events from the iframe, the scene JSON is captured and debounce-saved to the backend.

#### Connection Tool (SVG overlay, z-index: 10)
An SVG element sits between the two layers (pointer-events: none except during active connection drawing). When the Connect tool is active:
- Mousedown on a tile starts drawing a temp dashed green line from that tile's edge.
- Mouseup on a different tile creates a permanent bezier-curve connection (grey arrow, `marker-end`).
- Connections are stored as `{fromId, toId}` in JS state and re-rendered whenever a tile moves.
- Clicking an existing connection line deletes it.
- Connections are persisted as part of `tile_data` JSON (see Data Model).

### Auto-Population (First Open)
When no saved `whiteboard_state` exists for an idea, the page fetches `/api/ideas/<idea_id>/subtasks` and `/api/ideas/<idea_id>/notes` and lays out tiles in a default grid:
- Subtask tiles: left column, starting at (80, 80), 160px vertical gap.
- Note tiles: right column, starting at (420, 80), 140px vertical gap.
- Excalidraw scene: empty (blank canvas).

On subsequent opens, positions are loaded from saved state.

### Inline Editing
Note and subtask tile bodies are `contenteditable`. On `blur`:
- Notes call `PATCH /api/notes/<note_id>` — **requires a new `content` field support** in that endpoint (currently only patches `pinned_date`). The endpoint must be updated to also accept `content`.
- Subtasks call `PATCH /api/subtasks/<subtask_id>` with `{title: ...}` (already supported).

Editable only when `editable = true` (admin). Non-admin users see read-only tiles.

### Image Upload
The toolbar "Upload Image" button and the drop zone (bottom-right) both accept image files. The existing image upload is embedded in idea creation/update only — a new dedicated endpoint is required. On drop/select:
1. POST multipart to new `POST /api/ideas/<idea_id>/images` (file field: `image`). Saves to `UPLOAD_DIR`, inserts into `idea_images`, returns `{url, file_name}`.
2. On success, create a new image tile at a default position (center of viewport).
3. Image tile body shows an `<img>` thumbnail pointing to the returned URL (`/uploads/<file_name>`).

### Delete on Whiteboard
Tile delete buttons (✕) remove the tile from the DOM and from saved tile_data. For notes and subtasks, deletion also calls the respective `DELETE` API endpoint, removing the record from the database entirely (not just from the canvas view).

### Save
A **Save** button in the toolbar POSTs to `POST /api/whiteboard/<idea_id>` with the full canvas state JSON. A debounced auto-save (3s after last change) also fires. Save indicator shows "Saving…" / "All changes saved" / "Error saving".

---

## Data Model

### New table: `whiteboard_state`
```sql
CREATE TABLE IF NOT EXISTS whiteboard_state (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    idea_id      INTEGER NOT NULL UNIQUE,
    tile_data    TEXT NOT NULL DEFAULT '[]',   -- JSON array of tile position records
    connections  TEXT NOT NULL DEFAULT '[]',   -- JSON array of {fromId, toId}
    excalidraw   TEXT NOT NULL DEFAULT '{}',   -- Excalidraw scene JSON blob
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
);
```

**tile_data record shape:**
```json
{
  "type": "note" | "subtask" | "image",
  "id": 42,
  "x": 120,
  "y": 80,
  "w": 210,
  "h": null
}
```
`w` is fixed per type; `h` is null (auto from content). `id` references the corresponding DB record.

---

## API Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `DELETE` | `/api/notes/<note_id>` | login_required | Delete a note |
| `PATCH` | `/api/notes/<note_id>` | admin_required | Update pinned_date **and/or content** |
| `GET` | `/whiteboard/<idea_id>` | public | Render whiteboard page |
| `GET` | `/api/whiteboard/<idea_id>` | public | Return saved whiteboard state JSON |
| `POST` | `/api/whiteboard/<idea_id>` | login_required | Save whiteboard state JSON |
| `POST` | `/api/ideas/<idea_id>/images` | login_required | Upload a single image, returns `{url, file_name}` |

---

## Frontend Files

| File | Change |
|------|--------|
| `app.py` | Add `DELETE /api/notes/<note_id>`, update `PATCH /api/notes/<note_id>` to accept `content`, add `GET /whiteboard/<idea_id>`, add `GET/POST /api/whiteboard/<idea_id>`, add `whiteboard_state` table creation |
| `templates/whiteboard.html` | New full-page whiteboard template |
| `static/whiteboard.js` | New: tile rendering, drag, connect tool, Excalidraw bridge, save logic |
| `static/styles.css` | Whiteboard-specific CSS (toolbar, tile styles, canvas) — append to existing file |
| `shared.js` | Add "Open Whiteboard" button to `openLightbox`, add delete button to note list |

---

## Auth

Follows the existing pattern:
- **Reading the whiteboard:** public (no login required), matching `/board`.
- **Editing (drag, inline edit, connect, upload, save):** admin only. The `editable` flag is passed from the route to the template, then to JS as a global. When `editable = false`, `contenteditable` is removed, drag is disabled, the Connect tool is hidden, and the Save button is hidden.
- **Delete buttons on tiles:** admin only (hidden when not editable).

---

## Out of Scope (v1)
- Real-time multi-user collaboration
- Excalidraw self-hosting (uses excalidraw.com embed for v1)
- Undo/redo
- Zoom/pan of the tile layer (Excalidraw handles its own pan/zoom independently)
- Exporting the whiteboard as an image or PDF
