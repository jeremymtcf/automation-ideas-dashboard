/* static/whiteboard.js */
const API_BASE  = window.APP_ROOT || "";
const IDEA_ID   = window.IDEA_ID;
const EDITABLE  = window.EDITABLE;

const canvas    = document.getElementById("wb-canvas");
const tileLayer = document.getElementById("wb-tile-layer");
const connGroup = document.getElementById("wb-connections");
const tempLine  = document.getElementById("wb-temp-line");

// State
let tiles         = [];
let connections   = [];
let connIdCounter = 0;
let isDirty       = false;
let currentTool   = "select";
let excalidrawAPI = null;
let connectingFrom = null;
let dragTile = null, dragOx = 0, dragOy = 0;

// Helpers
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

// Safe DOM builder — everything created via createElement, user data via textContent
function mkEl(tag, opts = {}) {
  const el = document.createElement(tag);
  if (opts.className) el.className = opts.className;
  if (opts.id)        el.id = opts.id;
  if (opts.text)      el.textContent = opts.text;
  if (opts.dataset)   Object.assign(el.dataset, opts.dataset);
  if (opts.style)     Object.assign(el.style, opts.style);
  return el;
}

function buildTileHeader(labelText) {
  const header   = mkEl("div", { className: "wb-tile-header" });
  const label    = mkEl("span", { className: "wb-tile-label", text: labelText });
  const controls = mkEl("div", { className: "wb-tile-controls" });
  const handle   = mkEl("span", { className: "wb-drag-handle", text: "\u22ee" });
  const del      = mkEl("span", { className: "wb-tile-del", text: "\u2715", dataset: { del: "" } });
  controls.append(handle, del);
  header.append(label, controls);
  return header;
}

function buildTileFooter() {
  const footer = mkEl("div", { className: "wb-tile-footer" });
  const avatar = mkEl("div", { className: "wb-avatar", dataset: { avatar: "" } });
  const user   = mkEl("span", { className: "wb-tile-user", dataset: { user: "" } });
  const date   = mkEl("span", { className: "wb-tile-date", dataset: { date: "" } });
  footer.append(avatar, user, date);
  return footer;
}

function buildTileSkeleton(type) {
  const frag = document.createDocumentFragment();
  if (type === "note") {
    frag.append(
      buildTileHeader("Note"),
      mkEl("div", { className: "wb-tile-body", dataset: { field: "content" } }),
      buildTileFooter(),
    );
  } else if (type === "subtask") {
    frag.append(
      buildTileHeader("Subtask"),
      mkEl("div", { className: "wb-tile-body", dataset: { field: "title" } }),
      mkEl("div", { className: "wb-tile-dates", dataset: { dates: "" } }),
      buildTileFooter(),
    );
  } else if (type === "image") {
    const imgFooter = mkEl("div", { className: "wb-tile-footer" });
    imgFooter.append(
      mkEl("span", { className: "wb-tile-user", dataset: { user: "" } }),
      mkEl("span", { className: "wb-tile-date", dataset: { date: "" } }),
    );
    frag.append(
      buildTileHeader("Image"),
      mkEl("div", { className: "wb-tile-img-area", dataset: { imgArea: "" } }),
      imgFooter,
    );
  }
  frag.append(mkEl("div", { className: "wb-conn-port" }));
  return frag;
}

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
    if (data.startDate) {
      const chip = mkEl("span", { className: "wb-date-chip", text: data.startDate });
      datesEl.appendChild(chip);
    }
    if (data.startDate && data.targetDate) {
      datesEl.appendChild(mkEl("span", { text: "\u2192" }));
    }
    if (data.targetDate) {
      const chip = mkEl("span", { className: "wb-date-chip", text: data.targetDate });
      datesEl.appendChild(chip);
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
  if (!EDITABLE) {
    const del = el.querySelector("[data-del]");
    if (del) del.remove();
  }
  if (EDITABLE) {
    const field = el.querySelector("[data-field]");
    if (field) field.contentEditable = "true";
  }
}

function createTile(type, data, x, y) {
  const tileId = `${type}-${data.id}`;
  const el = mkEl("div", {
    className: `wb-tile wb-tile-${type}`,
    id: tileId,
    dataset: { type, id: String(data.id) },
    style: { left: x + "px", top: y + "px" },
  });
  el.appendChild(buildTileSkeleton(type));
  fillTile(el, type, data);
  tileLayer.appendChild(el);
  const tile = { type, id: data.id, tileId, el };
  tiles.push(tile);
  return tile;
}

// Layout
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

// Connections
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
    hit.style.cursor = "pointer"; hit.style.pointerEvents = "auto";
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

// Drag + connect events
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

// Excalidraw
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

// Image upload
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

// Save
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

// Init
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
