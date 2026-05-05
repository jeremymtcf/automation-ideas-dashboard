import {
  applyFilters, createFilterBar, createViewTabs, renderProgressBar,
  renderBoard, renderTimeline, renderWorkflow, renderProgress, renderExecutive, openLightbox,
  showUndoToast, STATUS_LABELS,
} from "./shared.js";

const API_BASE = window.APP_ROOT || "";

const viewTabsEl = document.getElementById("view-tabs");
const filterBarEl = document.getElementById("filter-bar");
const progressBarEl = document.getElementById("progress-bar");
const boardEl = document.getElementById("board");
const createUserForm = document.getElementById("create-user-form");
const userFormStatus = document.getElementById("user-form-status");
const usersList = document.getElementById("users-list");
const auditLogsEl = document.getElementById("audit-logs");
const cardStyleForm = document.getElementById("card-style-form");
const styleStatus = document.getElementById("style-status");

let ideas = [], users = [], allTags = [], savedFilters = [], feedNotes = [];
let currentFilter = { groupBy: "status", viewMode: "executive" };
let hourlyRate = 150;

async function deleteIdea(id) {
  const r = await fetch(API_BASE + "/api/ideas/" + id, { method: "DELETE" });
  if (!r.ok) return false;
  ideas = ideas.filter((i) => i.id !== id);
  rebuildFilters();
  refresh();
  loadAuditLogs();
  return true;
}

async function handleCardClick(idea) {
  openLightbox(idea, { editable: true, onSave: patchIdea, onDelete: deleteIdea, milestones: [], allTags, loading: true });
  let ms = [];
  let subs = [];
  let ideaNotes = [];
  try { const r = await fetch(API_BASE + "/api/ideas/" + idea.id + "/milestones"); if (r.ok) ms = (await r.json()).milestones || []; } catch {}
  try { const r = await fetch(API_BASE + "/api/ideas/" + idea.id + "/subtasks"); if (r.ok) subs = (await r.json()).subtasks || []; } catch {}
  try { const r = await fetch(API_BASE + "/api/ideas/" + idea.id + "/notes"); if (r.ok) ideaNotes = (await r.json()).notes || []; } catch {}

  async function onCreateSubtask(ideaId, data) {
    const r = await fetch(API_BASE + "/api/ideas/" + ideaId + "/subtasks", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: data.title, start_date: data.startDate, target_date: data.targetDate, is_actual: data.isActual ? 1 : 0 }),
    });
    if (r.ok) { handleCardClick(idea); }
  }
  async function onDeleteSubtask(subId) {
    const r = await fetch(API_BASE + "/api/subtasks/" + subId, { method: "DELETE" });
    if (r.ok) { handleCardClick(idea); }
  }
  async function onCreateNote(ideaId, content) {
    const r = await fetch(API_BASE + "/api/ideas/" + ideaId + "/notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    if (r.ok) { handleCardClick(idea); }
  }

  openLightbox(idea, { editable: true, onSave: patchIdea, onDelete: deleteIdea, milestones: ms, allTags, subtasks: subs, onCreateSubtask, onDeleteSubtask, notes: ideaNotes, onCreateNote });
}

async function loadAllSubtasks() {
  try {
    const r = await fetch(API_BASE + "/api/subtasks/bulk");
    if (r.ok) return (await r.json()).subtasksByIdea || {};
  } catch {}
  return {};
}

async function loadAllNotes() {
  try {
    const r = await fetch(API_BASE + "/api/notes/bulk");
    if (r.ok) return (await r.json()).notesByIdea || {};
  } catch {}
  return {};
}

async function loadDependencies() {
  try {
    const r = await fetch(API_BASE + "/api/dependencies/bulk");
    if (r.ok) return (await r.json()).dependencies || [];
  } catch {}
  return [];
}

async function refresh(fs) {
  if (fs) currentFilter = fs;
  const filtered = applyFilters(ideas, currentFilter);
  const isExec = currentFilter.viewMode === "executive";

  filterBarEl.style.display = isExec ? "none" : "";
  progressBarEl.style.display = isExec ? "none" : "";
  if (!isExec) renderProgressBar(progressBarEl, filtered);

  const groupBy = filterBarEl.querySelector(".filter-group-by");
  if (groupBy) groupBy.style.display = currentFilter.viewMode === "board" ? "" : "none";

  boardEl.classList.add("board-updating");
  if (currentFilter.viewMode === "timeline") {
    const [subs, bulkNotes, deps] = await Promise.all([loadAllSubtasks(), loadAllNotes(), loadDependencies()]);
    requestAnimationFrame(() => {
      renderTimeline(boardEl, filtered, {
        onCardClick: handleCardClick, subtasksByIdea: subs, notesByIdea: bulkNotes,
        editable: true,
        dependencies: deps,
        onCreateDependency: async (fromId, toId) => {
          await fetch(API_BASE + "/api/dependencies", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fromSubtaskId: fromId, toSubtaskId: toId }),
          });
          refresh();
        },
        onUpdateDate: async (id, dates, isSubtask) => {
          if (isSubtask) {
            await fetch(API_BASE + "/api/subtasks/" + id, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(dates),
            });
          } else {
            await patchIdea(id, dates);
          }
          refresh();
        },
        onCreateAtDate: async (ideaId, dateStr, type, content) => {
          if (type === "note") {
            await fetch(API_BASE + "/api/ideas/" + ideaId + "/notes", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content: content || "Note at " + dateStr }),
            });
          } else if (type === "subtask") {
            await fetch(API_BASE + "/api/ideas/" + ideaId + "/subtasks", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ title: "New subtask", start_date: dateStr, target_date: dateStr }),
            });
          }
          refresh();
        },
      });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  } else if (currentFilter.viewMode === "workflow") {
    requestAnimationFrame(() => {
      renderWorkflow(boardEl, filtered, {
        editable: true,
        onCardClick: handleCardClick,
        onUpdatePhases: async (id, phases) => {
          if (await patchIdea(id, { processPhases: phases })) loadAuditLogs();
        },
        onUpdateNotes: async (id, notes) => {
          if (await patchIdea(id, { processNotes: notes })) loadAuditLogs();
        },
      });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  } else if (currentFilter.viewMode === "progress") {
    requestAnimationFrame(() => {
      renderProgress(boardEl, filtered, { onCardClick: handleCardClick });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  } else if (currentFilter.viewMode === "executive") {
    boardEl.classList.remove("board-updating");
    renderExecutive(boardEl, ideas, { onCardClick: handleCardClick, onVote: handleVote, hourlyRate, feedNotes });
  } else {
    requestAnimationFrame(() => {
      renderBoard(boardEl, filtered, {
        groupBy: currentFilter.groupBy || "status", editable: true,
        onCardClick: handleCardClick,
        onVote: handleVote,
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
      });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  }
}

function handleViewSwitch(mode) {
  currentFilter.viewMode = mode;
  refresh();
}

async function handleVote(ideaId) {
  const r = await fetch(API_BASE + "/api/ideas/" + ideaId + "/vote", { method: "POST" });
  if (!r.ok) return null;
  const data = await r.json();
  const idx = ideas.findIndex((i) => i.id === ideaId);
  if (idx >= 0) {
    ideas[idx].voteCount = data.voteCount;
    ideas[idx].userHasVoted = data.userHasVoted;
  }
  return data;
}

async function patchIdea(id, patch) {
  const r = await fetch(API_BASE + "/api/ideas/" + id, {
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
      const r = await fetch(API_BASE + "/api/filters", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, filterConfig: config }),
      });
      if (r.ok) { await loadSavedFilters(); rebuildFilters(); }
    },
    onDeleteFilter: async (id) => {
      await fetch(API_BASE + "/api/filters/" + id, { method: "DELETE" });
      await loadSavedFilters(); rebuildFilters();
    },
    allTags,
  });
}

async function loadFeedNotes() {
  try {
    const r = await fetch(API_BASE + "/api/notes/feed");
    if (r.ok) feedNotes = (await r.json()).notes || [];
  } catch {}
}

async function loadIdeas() {
  const [ideasRes, rateRes] = await Promise.all([
    fetch(API_BASE + "/api/ideas"),
    fetch(API_BASE + "/api/settings/hourly-rate"),
    loadFeedNotes(),
  ]);
  if (!ideasRes.ok) return;
  ideas = (await ideasRes.json()).ideas || [];
  if (rateRes.ok) hourlyRate = (await rateRes.json()).hourlyRate ?? 150;
  createViewTabs(viewTabsEl, handleViewSwitch);
  rebuildFilters(); refresh(currentFilter);
}

async function loadTags() {
  try { const r = await fetch(API_BASE + "/api/tags"); if (r.ok) allTags = (await r.json()).tags || []; } catch {}
}

async function loadSavedFilters() {
  try { const r = await fetch(API_BASE + "/api/filters"); if (r.ok) savedFilters = (await r.json()).filters || []; } catch {}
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
      const r = await fetch(API_BASE + "/api/users/" + user.id + "/role", {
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
      const r = await fetch(API_BASE + "/api/users/" + user.id + "/password", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: np.value }),
      });
      if (!r.ok) { const d = await r.json().catch(() => ({})); userFormStatus.textContent = d.error || "Password reset failed."; return; }
      np.value = ""; userFormStatus.textContent = "Password reset for " + user.email + "."; loadAuditLogs();
    });
    const ab = document.createElement("button"); ab.type = "button"; ab.className = "mini-button";
    ab.textContent = user.isActive ? "Deactivate" : "Reactivate";
    ab.addEventListener("click", async () => {
      const r = await fetch(API_BASE + "/api/users/" + user.id + "/active", {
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
  const r = await fetch(API_BASE + "/api/users"); if (!r.ok) return;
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
  const r = await fetch(API_BASE + "/api/audit-logs?limit=80"); if (!r.ok) return;
  renderAuditLogs((await r.json()).logs || []);
}

// ── Card style ──
async function loadCardStyle() {
  const r = await fetch(API_BASE + "/api/card-style"); if (!r.ok) return;
  const d = await r.json();
  if (!d.config) return;
  const c = d.config;
  cardStyleForm.elements.groupBy.value = c.groupBy;
  cardStyleForm.elements.priority_critical.value = c.priorityColors.critical;
  cardStyleForm.elements.priority_high.value = c.priorityColors.high;
  cardStyleForm.elements.priority_medium.value = c.priorityColors.medium;
  cardStyleForm.elements.priority_low.value = c.priorityColors.low;
  const statusMap = {
    status_submitted: "submitted", status_ideation: "ideation",
    status_planned: "planned",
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
    status_submitted: "submitted", status_ideation: "ideation",
    status_planned: "planned",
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
  const r = await fetch(API_BASE + "/api/card-style", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!r.ok) { const d = await r.json().catch(() => ({})); styleStatus.textContent = d.error || "Could not save card style."; return; }
  styleStatus.textContent = "Card colors updated."; loadAuditLogs();
});

createUserForm.addEventListener("submit", async (e) => {
  e.preventDefault(); userFormStatus.textContent = "Creating user...";
  const fd = new FormData(createUserForm);
  const r = await fetch(API_BASE + "/api/users", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: fd.get("email"), role: fd.get("role"), password: fd.get("password") }),
  });
  if (!r.ok) { const d = await r.json().catch(() => ({})); userFormStatus.textContent = d.error || "Could not create user."; return; }
  createUserForm.reset(); userFormStatus.textContent = "User created."; loadUsers(); loadAuditLogs();
});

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

Promise.all([loadTags(), loadSavedFilters()]).then(() => {
  loadIdeas(); loadUsers(); loadCardStyle(); loadAuditLogs();
});
