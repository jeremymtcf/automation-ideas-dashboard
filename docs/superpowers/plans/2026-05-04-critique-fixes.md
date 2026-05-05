# Critique Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Address all issues from the May 2026 design critique — contrast, drag undo, font hygiene, column accent anti-pattern, filter preset UX, theme toggle SVG, admin drawer, button defaults, lightbox backdrop, and dead code removal.

**Architecture:** Six sequential tasks, each independently committable. Tasks 1–3 are pure CSS/HTML with no JS behaviour changes. Tasks 4–6 touch JS. No backend changes required.

**Tech Stack:** Vanilla JS ES Modules, CSS custom properties, Flask/Jinja2 templates, existing `/api/ideas/:id` PATCH endpoint.

---

## Files Modified

| File | Tasks |
|------|-------|
| `templates/dashboard.html` | 1, 3, 6 |
| `templates/board.html` | 1, 3 |
| `templates/intake.html` | 1, 3 |
| `templates/login.html` | 1, 3 |
| `static/styles.css` | 2, 3, 4, 5, 6 |
| `static/shared.js` | 4, 5 |
| `static/dashboard.js` | 5, 6 |

---

## Task 1: Font hygiene + dead code removal

**Files:**
- Modify: `templates/dashboard.html:9`
- Modify: `templates/board.html:9`
- Modify: `templates/intake.html:9`
- Modify: `templates/login.html:9`
- Modify: `templates/intake.html:17-18`
- Modify: `static/styles.css` (`.eyebrow` rule)

- [ ] **Step 1: Remove Inter from Google Fonts URL in all 4 templates**

  In each of the four templates, replace line 9 with the Inter-free version:
  ```html
  <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=Epilogue:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
  ```

- [ ] **Step 2: Fix `.eyebrow` font in styles.css**

  Find `.eyebrow` (around line 145). Change:
  ```css
  font-family: 'Inter', var(--font-body);
  ```
  To:
  ```css
  font-family: var(--font-mono);
  ```

- [ ] **Step 3: Remove dead bg-shape divs from intake.html**

  In `templates/intake.html`, remove lines 17–18:
  ```html
  <div class="bg-shape bg-shape-a"></div>
  <div class="bg-shape bg-shape-b"></div>
  ```

- [ ] **Step 4: Verify**

  Open DevTools → Network → filter "Font". Confirm `Inter` does not appear. Confirm eyebrow label renders in monospace. Confirm no dead bg-shape divs in the DOM.

- [ ] **Step 5: Commit**
  ```bash
  git add templates/dashboard.html templates/board.html templates/intake.html templates/login.html static/styles.css
  git commit -m "fix: remove Inter font, fix eyebrow to mono, remove dead bg-shape markup"
  ```

---

## Task 2: CSS polish — contrast, backdrop, button defaults, column accent

**Files:**
- Modify: `static/styles.css`

- [ ] **Step 1: Fix `.small-meta` contrast**

  Find `.small-meta` (around line 462). Change `color: var(--muted-2)` to `color: var(--muted)`.

  `--muted-2` (#3a3a38) on `--surface-3` (#2a2a2a) is ~1.2:1 contrast — effectively invisible. `--muted` (#6a6a68) is ~3.1:1, passing WCAG Large Text.

- [ ] **Step 2: Fix lightbox backdrop opacity**

  Find `.lightbox-backdrop` (around line 981). Change:
  ```css
  background: rgba(0,0,0,0.7);
  ```
  To:
  ```css
  background: rgba(0,0,0,0.55);
  ```

- [ ] **Step 3: Fix button default width**

  Find the base `button` rule (around line 569). Change:
  ```css
  button {
    display: block;
    width: 100%;
  ```
  To:
  ```css
  button {
    display: inline-block;
    width: auto;
  ```

  Then add full-width scoping immediately after the base `button` rule:
  ```css
  /* Form submit buttons are full-width by context */
  .admin-form > button[type="submit"],
  .intake-form-panel form > button[type="submit"],
  .login-panel form > button[type="submit"] {
    display: block;
    width: 100%;
  }
  ```

- [ ] **Step 4: Fix column status accent — remove border-top colors, add h3 label color**

  In the `.column` rule (around line 241), remove this line:
  ```css
  border-top: 3px solid var(--muted-2);
  ```
  The existing `border: 1px solid var(--border)` shorthand already covers all sides uniformly.

  Then find and **delete** all five `border-top-color` overrides (around lines 254–259):
  ```css
  /* DELETE all five of these: */
  .column[data-status="submitted"]    { border-top-color: var(--muted); }
  .column[data-status="in_discovery"] { border-top-color: var(--blue); }
  .column[data-status="planned"]      { border-top-color: var(--accent); }
  .column[data-status="in_progress"]  { border-top-color: var(--orange); }
  .column[data-status="completed"]    { border-top-color: var(--green); }
  ```

  Replace with h3 label coloring, covering all 8 statuses. Add after the `.column h3 { ... }` rule:
  ```css
  /* Status color on column header label — all 8 statuses */
  .column[data-status="submitted"] h3        { color: var(--muted); }
  .column[data-status="ideation"] h3         { color: var(--purple); }
  .column[data-status="planned"] h3          { color: var(--accent); }
  .column[data-status="pending_approval"] h3 { color: var(--accent); }
  .column[data-status="in_progress"] h3      { color: var(--orange); }
  .column[data-status="in_testing"] h3       { color: var(--blue); }
  .column[data-status="completed"] h3        { color: var(--green); }
  .column[data-status="abandoned"] h3        { color: var(--red); }
  ```

- [ ] **Step 5: Verify**

  - Card sub-meta timestamps should be visibly readable (not near-invisible).
  - Lightbox backdrop should feel softer against the dark interface.
  - Kanban column headers show their status color in the label text; all 8 statuses including ideation, pending_approval, in_testing, abandoned should be colored.
  - Base button elements should be `display: inline-block`. Form submit buttons should still span full width.

- [ ] **Step 6: Commit**
  ```bash
  git add static/styles.css
  git commit -m "fix: card meta contrast, backdrop opacity, button width defaults, column status label colors"
  ```

---

## Task 3: Theme toggle — CSS SVG icons, no JS innerHTML

**Strategy:** Move icon rendering entirely to CSS using `background-image` with data URI SVGs, keyed off the `[data-theme]` attribute already on `<html>`. The JS `update()` function only needs to update `aria-label` — no `innerHTML` or `textContent` emoji.

**Files:**
- Modify: `static/styles.css`
- Modify: `templates/dashboard.html`
- Modify: `templates/board.html`
- Modify: `templates/intake.html`

- [ ] **Step 1: Add theme toggle CSS icon rules to styles.css**

  Find or add a `.theme-toggle` rule in `styles.css`. Replace any existing rule (or add if absent) with:
  ```css
  .theme-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    margin-top: 10px;
    margin-right: 4px;
    background-color: transparent;
    background-repeat: no-repeat;
    background-position: center;
    background-size: 16px 16px;
    color: var(--text-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: border-color 0.15s, background-color 0.15s;
  }
  .theme-toggle:hover {
    border-color: var(--accent-mid);
    background-color: var(--accent-lo);
    transform: none;
  }

  /* Sun icon — shown in dark mode (click to go light) */
  [data-theme="dark"] .theme-toggle {
    background-image: url("data:image/svg+xml,%3Csvg width='16' height='16' viewBox='0 0 16 16' fill='none' stroke='%23b0b0ae' stroke-width='1.5' stroke-linecap='round' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='8' cy='8' r='2.8'/%3E%3Cline x1='8' y1='1' x2='8' y2='2.8'/%3E%3Cline x1='8' y1='13.2' x2='8' y2='15'/%3E%3Cline x1='1' y1='8' x2='2.8' y2='8'/%3E%3Cline x1='13.2' y1='8' x2='15' y2='8'/%3E%3Cline x1='3.2' y1='3.2' x2='4.4' y2='4.4'/%3E%3Cline x1='11.6' y1='11.6' x2='12.8' y2='12.8'/%3E%3Cline x1='12.8' y1='3.2' x2='11.6' y2='4.4'/%3E%3Cline x1='4.4' y1='11.6' x2='3.2' y2='12.8'/%3E%3C/svg%3E");
  }

  /* Moon icon — shown in light mode (click to go dark) */
  [data-theme="light"] .theme-toggle {
    background-image: url("data:image/svg+xml,%3Csvg width='16' height='16' viewBox='0 0 16 16' fill='none' stroke='%234a4a48' stroke-width='1.5' stroke-linecap='round' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M13.5 10.5A6 6 0 0 1 5.5 2.5a6 6 0 1 0 8 8z'/%3E%3C/svg%3E");
  }
  ```

- [ ] **Step 2: Update theme-toggle button — add aria-label attribute**

  In **dashboard.html**, **board.html**, and **intake.html**, find the theme toggle button element and add `aria-label`:
  ```html
  <button class="theme-toggle" id="theme-toggle" type="button" title="Toggle light/dark mode" aria-label="Toggle light/dark mode"></button>
  ```

- [ ] **Step 3: Simplify the inline update() function in dashboard.html, board.html, intake.html**

  In the inline `<script>` at the bottom of each template, the `update()` function currently sets `btn.textContent` to emoji. Replace it so it only updates `aria-label`:

  ```js
  // BEFORE (in each template):
  function update(){var t=document.documentElement.getAttribute("data-theme")||"light";btn.textContent=t==="dark"?"\u2600\uFE0F":"\uD83C\uDF19";}

  // AFTER (in each template):
  function update(){var t=document.documentElement.getAttribute("data-theme")||"light";btn.setAttribute("aria-label","Switch to "+(t==="dark"?"light":"dark")+" mode");}
  ```

  The icon is now driven entirely by CSS, so no textContent or innerHTML is needed.

- [ ] **Step 4: Verify**

  In dark mode: theme toggle button should show a sun icon (CSS background). In light mode: moon icon. Toggle the theme — icon should swap instantly (CSS responds to `data-theme` attribute change). Button should be a clean 36×36 icon with border, no emoji visible anywhere. Inspect the button in DevTools — `aria-label` should read "Switch to light mode" or "Switch to dark mode" depending on current theme.

- [ ] **Step 5: Commit**
  ```bash
  git add static/styles.css templates/dashboard.html templates/board.html templates/intake.html
  git commit -m "fix: theme toggle — CSS SVG icons, remove emoji, add dynamic aria-label"
  ```

---

## Task 4: Filter preset inline input (replace window.prompt)

**Files:**
- Modify: `static/shared.js` (~line 291)
- Modify: `static/styles.css`

- [ ] **Step 1: Add CSS for the inline save row**

  In `static/styles.css`, add after the `.filter-preset` rule in the filter bar section:
  ```css
  /* ── Filter preset inline save ── */
  .filter-preset-save-row {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: var(--sp-2);
    animation: fade-up 0.2s cubic-bezier(0.16,1,0.3,1) both;
  }
  .filter-preset-save-row input[type="text"] {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    padding: 7px 12px;
    margin-top: 0;
  }
  .filter-preset-save-row .mini-button {
    margin-top: 0;
    flex-shrink: 0;
  }
  .filter-preset-save-row .filter-clear-btn {
    margin-top: 0;
    flex-shrink: 0;
  }
  ```

- [ ] **Step 2: Replace prompt() with inline save row in shared.js**

  Find the `presetSel.addEventListener("change", ...)` handler (around line 290). Replace only the `__save__` branch:

  ```js
  // BEFORE:
  if (presetSel.value === "__save__") {
    const name = prompt("Filter preset name:");
    if (name) onSaveFilter(name, { ...state });
    presetSel.value = "";
    return;
  }

  // AFTER:
  if (presetSel.value === "__save__") {
    presetSel.value = "";
    // Toggle: if save row already visible, dismiss it
    const existing = container.querySelector(".filter-preset-save-row");
    if (existing) { existing.remove(); return; }

    const saveRow = document.createElement("div");
    saveRow.className = "filter-preset-save-row";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.placeholder = "Preset name\u2026";
    nameInput.maxLength = 40;

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "mini-button";
    saveBtn.textContent = "Save";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "filter-clear-btn";
    cancelBtn.textContent = "Cancel";

    function removeSaveRow() { saveRow.remove(); }

    saveBtn.addEventListener("click", () => {
      const name = nameInput.value.trim();
      if (!name) { nameInput.focus(); return; }
      onSaveFilter(name, { ...state });
      removeSaveRow();
    });
    cancelBtn.addEventListener("click", removeSaveRow);
    nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") saveBtn.click();
      if (e.key === "Escape") removeSaveRow();
    });

    saveRow.appendChild(nameInput);
    saveRow.appendChild(saveBtn);
    saveRow.appendChild(cancelBtn);
    row1.after(saveRow);
    nameInput.focus();
    return;
  }
  ```

- [ ] **Step 3: Verify**

  On the admin dashboard, open the filter dropdown → select "Save current filters". An inline text input with Save and Cancel should appear below the filter row (no browser dialog). Type a name and press Enter — preset saves, row disappears. Select the same option again — row should re-appear as a toggle. Press Escape — row disappears.

- [ ] **Step 4: Commit**
  ```bash
  git add static/shared.js static/styles.css
  git commit -m "fix: replace window.prompt() for filter preset with inline save row"
  ```

---

## Task 5: Drag-and-drop undo toast

**Files:**
- Modify: `static/shared.js`
- Modify: `static/dashboard.js`
- Modify: `static/styles.css`

**Data flow:** `dragstart` captures `idea.status` into `container._draggingPrevStatus` → `drop` passes it as third arg to `onStatusChange(id, newStatus, prevStatus)` → `dashboard.js` callback patches the new status, then shows a 5-second undo toast. Clicking Undo patches back to `prevStatus`. The `confirm()` dialog for dragging to Abandoned is removed — the toast handles recovery.

- [ ] **Step 1: Add toast CSS to styles.css**

  Add after the `@keyframes fade-in` block (around line 874):
  ```css
  /* ── Undo toast ── */
  .undo-toast {
    position: fixed;
    bottom: 28px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 3000;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px 10px 16px;
    background: var(--surface-3);
    border: 1px solid var(--border-hi);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow);
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-2);
    white-space: nowrap;
    animation: toast-in 0.25s cubic-bezier(0.16,1,0.3,1) both;
  }
  @keyframes toast-in {
    from { opacity: 0; transform: translateX(-50%) translateY(10px); }
    to   { opacity: 1; transform: translateX(-50%) translateY(0); }
  }
  .undo-toast.toast-exit {
    animation: toast-out 0.2s ease forwards;
  }
  @keyframes toast-out {
    from { opacity: 1; transform: translateX(-50%) translateY(0); }
    to   { opacity: 0; transform: translateX(-50%) translateY(8px); }
  }
  .undo-toast-btn {
    display: inline-block;
    width: auto;
    margin: 0;
    padding: 4px 10px;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    background: var(--accent);
    color: #0a0800;
    border: none;
    border-radius: var(--radius-xs);
    cursor: pointer;
    transition: background 0.15s;
  }
  .undo-toast-btn:hover { background: var(--accent-hi); transform: none; }
  ```

- [ ] **Step 2: Export showUndoToast from shared.js**

  Add at the **end** of `static/shared.js`:
  ```js
  // ── Undo toast ───────────────────────────────────────────
  let _toastTimer = null;
  let _toastEl = null;

  export function showUndoToast(message, onUndo, timeout = 5000) {
    // Dismiss any existing toast first
    if (_toastEl) {
      clearTimeout(_toastTimer);
      _toastEl.remove();
      _toastEl = null;
    }

    const toast = document.createElement("div");
    toast.className = "undo-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");

    const msgEl = document.createElement("span");
    msgEl.className = "undo-toast-msg";
    msgEl.textContent = message;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "undo-toast-btn";
    btn.textContent = "Undo";
    btn.addEventListener("click", () => { dismiss(); onUndo(); });

    toast.appendChild(msgEl);
    toast.appendChild(btn);
    document.body.appendChild(toast);
    _toastEl = toast;

    function dismiss() {
      clearTimeout(_toastTimer);
      if (_toastEl === toast) _toastEl = null;
      toast.classList.add("toast-exit");
      toast.addEventListener("animationend", () => toast.remove(), { once: true });
    }

    _toastTimer = setTimeout(dismiss, timeout);
  }
  ```

- [ ] **Step 3: Capture prevStatus on dragstart in shared.js**

  Find the `dragstart` listener in `renderBoard` (around line 704):
  ```js
  card.addEventListener("dragstart", () => { container._draggingId = idea.id; card.classList.add("dragging"); });
  ```
  Change to:
  ```js
  card.addEventListener("dragstart", () => {
    container._draggingId = idea.id;
    container._draggingPrevStatus = idea.status;
    card.classList.add("dragging");
  });
  ```

- [ ] **Step 4: Pass prevStatus in drop handler and remove confirm() in shared.js**

  Find the `drop` event listener in `renderBoard` (around line 713):
  ```js
  col.addEventListener("drop", (e) => {
    e.preventDefault(); col.classList.remove("drag-target");
    if (container._draggingId) {
      if (gk === "abandoned") {
        if (!confirm("Move this idea to Abandoned? This marks it as dropped.")) return;
      }
      onStatusChange(container._draggingId, gk);
    }
  });
  ```
  Change to:
  ```js
  col.addEventListener("drop", (e) => {
    e.preventDefault(); col.classList.remove("drag-target");
    if (container._draggingId) {
      const prevStatus = container._draggingPrevStatus || null;
      onStatusChange(container._draggingId, gk, prevStatus);
    }
  });
  ```

- [ ] **Step 5: Import showUndoToast and STATUS_LABELS in dashboard.js, update onStatusChange**

  At the top of `static/dashboard.js`, find the import from `"./shared.js"` and add `showUndoToast` and `STATUS_LABELS` to the import list if not already present:
  ```js
  import { ..., STATUS_LABELS, showUndoToast } from "./shared.js";
  ```

  Then find the `onStatusChange` callback (around line 175):
  ```js
  onStatusChange: async (id, status) => { if (await patchIdea(id, { status })) loadAuditLogs(); },
  ```
  Change to:
  ```js
  onStatusChange: async (id, status, prevStatus) => {
    if (await patchIdea(id, { status })) {
      loadAuditLogs();
      if (prevStatus !== null && prevStatus !== status) {
        showUndoToast(
          "Moved to " + (STATUS_LABELS[status] || status),
          async () => {
            if (await patchIdea(id, { status: prevStatus })) loadAuditLogs();
          }
        );
      }
    }
  },
  ```

- [ ] **Step 6: Verify**

  Drag a card to a different column — a toast appears at bottom-center: "Moved to [Status] — Undo". Click Undo — card returns to previous column. Drag a card to Abandoned — no `confirm()` dialog, just the toast. Drag a second card while toast is visible — first toast is replaced. Toast auto-dismisses after 5 seconds.

- [ ] **Step 7: Commit**
  ```bash
  git add static/shared.js static/dashboard.js static/styles.css
  git commit -m "feat: undo toast on drag status change, remove confirm() for abandoned drop"
  ```

---

## Task 6: Admin settings drawer

**Files:**
- Modify: `templates/dashboard.html`
- Modify: `static/styles.css`
- Modify: `static/dashboard.js`

Move Color Settings, User Management, and Audit Logs out of the main layout into a right-side slide-in drawer triggered by a gear icon in the topbar. SVG for the gear and close button are embedded directly in the HTML template as static markup — no JS DOM creation needed.

- [ ] **Step 1: Add drawer CSS to styles.css**

  Add after the `.dashboard-layout` rule:
  ```css
  /* ── Admin settings drawer ── */
  .admin-drawer-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    margin-top: 10px;
    margin-right: 4px;
    background: transparent;
    color: var(--text-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s, background 0.15s;
  }
  .admin-drawer-btn:hover {
    color: var(--accent);
    border-color: var(--accent-mid);
    background: var(--accent-lo);
    transform: none;
  }

  .admin-drawer-backdrop {
    position: fixed;
    inset: 0;
    z-index: 500;
    background: rgba(0,0,0,0.5);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.25s ease;
  }
  .admin-drawer-backdrop.drawer-open {
    opacity: 1;
    pointer-events: auto;
  }

  .admin-drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 501;
    width: min(500px, 94vw);
    background: var(--bg-2);
    border-left: 1px solid var(--border);
    box-shadow: -8px 0 48px rgba(0,0,0,0.45);
    display: flex;
    flex-direction: column;
    transform: translateX(100%);
    transition: transform 0.3s cubic-bezier(0.16,1,0.3,1), visibility 0s 0.3s;
    visibility: hidden;
    overflow: hidden;
  }
  .admin-drawer.drawer-open {
    transform: translateX(0);
    transition: transform 0.3s cubic-bezier(0.16,1,0.3,1), visibility 0s 0s;
    visibility: visible;
  }

  .admin-drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 24px;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }
  .admin-drawer-title {
    font-family: var(--font-head);
    font-size: 17px;
    font-weight: 700;
    color: var(--text);
    letter-spacing: -0.01em;
  }
  .admin-drawer-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    margin: 0;
    background: var(--surface-2);
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
  }
  .admin-drawer-close:hover { color: var(--text); border-color: var(--border-hi); transform: none; }

  .admin-drawer-body {
    flex: 1;
    overflow-y: auto;
    padding: 20px 24px;
    display: grid;
    gap: 16px;
  }
  .admin-drawer-body::-webkit-scrollbar { width: 4px; }
  .admin-drawer-body::-webkit-scrollbar-track { background: transparent; }
  .admin-drawer-body::-webkit-scrollbar-thumb { background: var(--border-hi); border-radius: 2px; }

  .admin-drawer-body .settings-panel,
  .admin-drawer-body .user-panel,
  .admin-drawer-body .logs-panel {
    padding: var(--sp-5);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: none;
  }
  ```

- [ ] **Step 2: Restructure dashboard.html — add gear button to topbar**

  Find the topbar's right-side `<div>` (around line 23) and add the gear button before the logout link. The SVG is static markup — no JS required:
  ```html
  <div>
    <button class="theme-toggle" id="theme-toggle" type="button" title="Toggle light/dark mode" aria-label="Toggle light/dark mode"></button>
    <button class="admin-drawer-btn" id="admin-drawer-btn" type="button" title="Admin settings" aria-label="Admin settings">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="8" cy="8" r="2.2"/>
        <path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3.05 3.05l1.06 1.06M11.89 11.89l1.06 1.06M12.95 3.05l-1.06 1.06M4.11 11.89l-1.06 1.06"/>
      </svg>
    </button>
    <a class="logout-link" href="{{ url_for('logout') }}">Log out</a>
  </div>
  ```

- [ ] **Step 3: Remove three panels from `<main>` in dashboard.html**

  Inside `<main class="dashboard-layout">`, delete the three admin sections entirely — they move to the drawer in the next step:
  ```html
  <!-- DELETE these three sections: -->
  <section class="panel settings-panel">...</section>
  <section class="panel user-panel">...</section>
  <section class="panel logs-panel">...</section>
  ```
  After deletion, `<main>` should contain only `<div class="tabbed-panel-wrapper">`.

- [ ] **Step 4: Add drawer markup to dashboard.html before </body>**

  Paste this block immediately before the closing `</body>` tag (after the existing inline scripts):
  ```html
  <!-- Admin settings drawer -->
  <div class="admin-drawer-backdrop" id="admin-drawer-backdrop" aria-hidden="true"></div>
  <aside class="admin-drawer" id="admin-drawer" role="dialog" aria-modal="true" aria-label="Admin Settings">
    <div class="admin-drawer-header">
      <span class="admin-drawer-title">Admin Settings</span>
      <button class="admin-drawer-close" id="admin-drawer-close" type="button" aria-label="Close admin settings">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
          <line x1="1" y1="1" x2="11" y2="11"/>
          <line x1="11" y1="1" x2="1" y2="11"/>
        </svg>
      </button>
    </div>
    <div class="admin-drawer-body">

      <section class="settings-panel">
        <h2>Card Color Settings</h2>
        <p class="subtitle">Choose whether cards are color-coded by priority or by status.</p>
        <form id="card-style-form" class="admin-form">
          <label>Color by
            <select name="groupBy" id="style-group-by">
              <option value="priority">Priority</option>
              <option value="status">Status</option>
            </select>
          </label>
          <p class="mini-title">Priority colors</p>
          <div class="color-grid">
            <label>Critical <input type="color" name="priority_critical" /></label>
            <label>High <input type="color" name="priority_high" /></label>
            <label>Medium <input type="color" name="priority_medium" /></label>
            <label>Low <input type="color" name="priority_low" /></label>
          </div>
          <p class="mini-title">Status colors</p>
          <div class="color-grid">
            <label>Submitted <input type="color" name="status_submitted" /></label>
            <label>Ideation <input type="color" name="status_ideation" /></label>
            <label>Planned <input type="color" name="status_planned" /></label>
            <label>Pending Approval <input type="color" name="status_pending_approval" /></label>
            <label>In Progress <input type="color" name="status_in_progress" /></label>
            <label>In Testing <input type="color" name="status_in_testing" /></label>
            <label>Completed <input type="color" name="status_completed" /></label>
            <label>Abandoned <input type="color" name="status_abandoned" /></label>
          </div>
          <button type="submit">Save Card Colors</button>
        </form>
        <p id="style-status" class="form-status" role="status"></p>
      </section>

      <section class="user-panel">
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

      <section class="logs-panel">
        <h2>Audit Logs</h2>
        <p class="subtitle">Recent security and management actions.</p>
        <div id="audit-logs" class="audit-logs"></div>
      </section>

    </div>
  </aside>
  ```

- [ ] **Step 5: Add drawer toggle JS to dashboard.js**

  Add this block near the top of `static/dashboard.js`, after the module-level `const` declarations and before `async function init()`:
  ```js
  // ── Admin drawer ─────────────────────────────────────────
  (function initDrawer() {
    const drawerBtn = document.getElementById("admin-drawer-btn");
    const drawer = document.getElementById("admin-drawer");
    const backdrop = document.getElementById("admin-drawer-backdrop");
    const closeBtn = document.getElementById("admin-drawer-close");
    if (!drawerBtn || !drawer) return;

    function openDrawer() {
      drawer.classList.add("drawer-open");
      backdrop.classList.add("drawer-open");
      backdrop.removeAttribute("aria-hidden");
      closeBtn.focus();
    }

    function closeDrawer() {
      drawer.classList.remove("drawer-open");
      backdrop.classList.remove("drawer-open");
      backdrop.setAttribute("aria-hidden", "true");
      drawerBtn.focus();
    }

    drawerBtn.addEventListener("click", openDrawer);
    closeBtn.addEventListener("click", closeDrawer);
    backdrop.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer.classList.contains("drawer-open")) closeDrawer();
    });
  })();
  ```

- [ ] **Step 6: Verify**

  - Admin dashboard main view shows only the board (no panels stacked below).
  - Gear icon appears in the topbar between theme toggle and Log out.
  - Clicking gear opens right-side drawer with Card Color Settings, User Management, Audit Logs inside.
  - Clicking backdrop or pressing Escape closes the drawer cleanly.
  - All forms inside the drawer (Save Card Colors, Add User) still function.
  - Audit logs still load (the `id="audit-logs"` div is now inside the drawer — verify `dashboard.js` still finds it via `document.getElementById`).

- [ ] **Step 7: Commit**
  ```bash
  git add templates/dashboard.html static/styles.css static/dashboard.js
  git commit -m "feat: admin panels moved into settings drawer, gear button in topbar"
  ```

---

## Self-Review

**Spec coverage:**
- ✅ Inter removal + eyebrow fix → Task 1
- ✅ bg-shape dead code → Task 1
- ✅ `.small-meta` contrast → Task 2
- ✅ Lightbox backdrop opacity → Task 2
- ✅ Button default width → Task 2
- ✅ Column border-top anti-pattern + all 8 statuses → Task 2
- ✅ Theme toggle SVG + aria-label → Task 3
- ✅ Filter preset prompt() replacement → Task 4
- ✅ Drag undo toast → Task 5
- ✅ confirm() removed for abandoned drag → Task 5
- ✅ Admin settings drawer → Task 6

**Name consistency:**
- `showUndoToast` — defined/exported shared.js Task 5 Step 2, imported dashboard.js Task 5 Step 5 ✅
- `STATUS_LABELS` — already in shared.js, added to import in Task 5 Step 5 ✅
- `container._draggingPrevStatus` — written Task 5 Step 3, read Task 5 Step 4 ✅
- `drawer-open` CSS class — Task 6 CSS Step 1 and Task 6 JS Step 5 ✅
- Element IDs `admin-drawer-btn`, `admin-drawer`, `admin-drawer-backdrop`, `admin-drawer-close` — consistent across Task 6 Steps 2, 3, 4, 5 ✅
- `toast-exit` class — Task 5 CSS Step 1, Task 5 JS Step 2 ✅

**No placeholders.** All steps contain complete code.
