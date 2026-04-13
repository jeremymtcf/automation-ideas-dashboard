const board = document.getElementById("board");
const cardTemplate = document.getElementById("card-template");

const searchFilter = document.getElementById("search-filter");
const categoryFilter = document.getElementById("category-filter");
const effortFilter = document.getElementById("effort-filter");
const priorityFilter = document.getElementById("priority-filter");

const createUserForm = document.getElementById("create-user-form");
const userFormStatus = document.getElementById("user-form-status");
const usersList = document.getElementById("users-list");
const auditLogsEl = document.getElementById("audit-logs");

const cardStyleForm = document.getElementById("card-style-form");
const styleStatus = document.getElementById("style-status");

const statusOrder = JSON.parse(board.dataset.statusOrder || "[]");
const statusLabels = {
  submitted: "Submitted",
  triage: "Triage",
  in_discovery: "In Discovery",
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
};

const defaultStyleConfig = {
  groupBy: "priority",
  priorityColors: {
    critical: "#ffe4e4",
    high: "#fff0d8",
    medium: "#ebf8ea",
    low: "#edf3fb",
  },
  statusColors: {
    submitted: "#f1f7ff",
    triage: "#eaf5ff",
    in_discovery: "#f6efff",
    planned: "#eefceb",
    in_progress: "#fff6ea",
    completed: "#e8f8ef",
  },
};

let ideas = [];
let users = [];
let cardStyleConfig = structuredClone(defaultStyleConfig);
let draggingId = null;

function normalize(value) {
  return (value || "").toString().trim().toLowerCase();
}

function priorityRank(priority) {
  const p = normalize(priority);
  if (p === "critical") return 1;
  if (p === "high") return 2;
  if (p === "medium") return 3;
  return 4;
}

function effortRank(effort) {
  const e = normalize(effort);
  if (e === "low") return 1;
  if (e === "medium") return 2;
  if (e === "high") return 3;
  return 4;
}

function sortIdeas(list) {
  return [...list].sort((a, b) => {
    const p = priorityRank(a.priority) - priorityRank(b.priority);
    if (p !== 0) return p;

    const e = effortRank(a.effort) - effortRank(b.effort);
    if (e !== 0) return e;

    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}

function getCardBackgroundColor(idea) {
  if (cardStyleConfig.groupBy === "status") {
    return cardStyleConfig.statusColors[normalize(idea.status)] || "#ffffff";
  }
  return cardStyleConfig.priorityColors[normalize(idea.priority)] || "#ffffff";
}

function fillCardStyleForm() {
  cardStyleForm.elements.groupBy.value = cardStyleConfig.groupBy;
  cardStyleForm.elements.priority_critical.value = cardStyleConfig.priorityColors.critical;
  cardStyleForm.elements.priority_high.value = cardStyleConfig.priorityColors.high;
  cardStyleForm.elements.priority_medium.value = cardStyleConfig.priorityColors.medium;
  cardStyleForm.elements.priority_low.value = cardStyleConfig.priorityColors.low;

  cardStyleForm.elements.status_submitted.value = cardStyleConfig.statusColors.submitted;
  cardStyleForm.elements.status_triage.value = cardStyleConfig.statusColors.triage;
  cardStyleForm.elements.status_in_discovery.value = cardStyleConfig.statusColors.in_discovery;
  cardStyleForm.elements.status_planned.value = cardStyleConfig.statusColors.planned;
  cardStyleForm.elements.status_in_progress.value = cardStyleConfig.statusColors.in_progress;
  cardStyleForm.elements.status_completed.value = cardStyleConfig.statusColors.completed;
}

function populateCategoryFilter() {
  const categories = [...new Set(ideas.map((idea) => idea.category).filter(Boolean))].sort();
  const current = categoryFilter.value;
  categoryFilter.innerHTML = '<option value="all">All categories</option>';

  categories.forEach((category) => {
    const option = document.createElement("option");
    option.value = normalize(category);
    option.textContent = category;
    categoryFilter.appendChild(option);
  });

  if ([...categoryFilter.options].some((option) => option.value === current)) {
    categoryFilter.value = current;
  }
}

function filteredIdeas() {
  const text = normalize(searchFilter.value);
  const category = categoryFilter.value;
  const effort = effortFilter.value;
  const priority = priorityFilter.value;

  return ideas.filter((idea) => {
    const matchesSearch =
      !text ||
      normalize(idea.title).includes(text) ||
      normalize(idea.summary).includes(text) ||
      normalize(idea.details).includes(text);

    const matchesCategory = category === "all" || normalize(idea.category) === category;
    const matchesEffort = effort === "all" || normalize(idea.effort) === effort;
    const matchesPriority = priority === "all" || normalize(idea.priority) === priority;

    return matchesSearch && matchesCategory && matchesEffort && matchesPriority;
  });
}

function fillEditForm(form, idea) {
  form.elements.title.value = idea.title || "";
  form.elements.category.value = idea.category || "";
  form.elements.priority.value = idea.priority || "Medium";
  form.elements.effort.value = idea.effort || "Unknown";
  form.elements.status.value = idea.status || "submitted";
  form.elements.submitterName.value = idea.submitterName || "";
  form.elements.submitterEmail.value = idea.submitterEmail || "";
  form.elements.department.value = idea.department || "";
  form.elements.summary.value = idea.summary || "";
  form.elements.details.value = idea.details || "";
  form.elements.impact.value = idea.impact || "";
}

function createIdeaCard(idea) {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);
  card.dataset.id = String(idea.id);

  const categoryPill = card.querySelector(".category-pill");
  const priorityPill = card.querySelector(".priority-pill");
  const title = card.querySelector("h3");
  const summary = card.querySelector(".summary");
  const smallMeta = card.querySelector(".small-meta");
  const effortChip = card.querySelector(".effort-chip");
  const imageStrip = card.querySelector(".image-strip");
  const editButton = card.querySelector(".mini-button");
  const editForm = card.querySelector(".edit-form");

  card.style.backgroundColor = getCardBackgroundColor(idea);

  categoryPill.textContent = idea.category || "Uncategorized";
  priorityPill.textContent = idea.priority || "Medium";
  priorityPill.dataset.priority = normalize(idea.priority || "medium");
  title.textContent = idea.title || "Untitled idea";
  summary.textContent = idea.summary || "No summary provided.";
  smallMeta.textContent = [idea.submitterName, idea.department].filter(Boolean).join(" | ") || "No submitter metadata";
  effortChip.textContent = `${idea.effort || "Unknown"} effort`;

  for (const imageUrl of idea.images || []) {
    const img = document.createElement("img");
    img.loading = "lazy";
    img.src = imageUrl;
    img.alt = `${idea.title || "idea"} reference`;
    imageStrip.appendChild(img);
  }

  fillEditForm(editForm, idea);

  card.addEventListener("dragstart", () => {
    draggingId = idea.id;
    card.classList.add("dragging");
  });

  card.addEventListener("dragend", () => {
    draggingId = null;
    card.classList.remove("dragging");
  });

  editButton.addEventListener("click", () => {
    editForm.classList.toggle("hidden");
  });

  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      title: editForm.elements.title.value,
      category: editForm.elements.category.value,
      priority: editForm.elements.priority.value,
      effort: editForm.elements.effort.value,
      status: editForm.elements.status.value,
      submitterName: editForm.elements.submitterName.value,
      submitterEmail: editForm.elements.submitterEmail.value,
      department: editForm.elements.department.value,
      summary: editForm.elements.summary.value,
      details: editForm.elements.details.value,
      impact: editForm.elements.impact.value,
    };

    const ok = await patchIdea(idea.id, payload);
    if (ok) {
      editForm.classList.add("hidden");
      await loadAuditLogs();
    }
  });

  return card;
}

function renderBoard() {
  board.innerHTML = "";
  const visibleIdeas = sortIdeas(filteredIdeas());

  for (const status of statusOrder) {
    const column = document.createElement("section");
    column.className = "column";
    column.dataset.status = status;

    const heading = document.createElement("h3");
    const count = document.createElement("span");
    count.className = "count";

    const list = document.createElement("div");
    list.className = "card-list";

    const byStatus = visibleIdeas.filter((idea) => idea.status === status);
    count.textContent = String(byStatus.length);
    heading.textContent = statusLabels[status] || status;
    heading.appendChild(count);

    byStatus.forEach((idea) => {
      list.appendChild(createIdeaCard(idea));
    });

    column.addEventListener("dragover", (event) => {
      event.preventDefault();
      column.classList.add("drag-target");
    });

    column.addEventListener("dragleave", () => {
      column.classList.remove("drag-target");
    });

    column.addEventListener("drop", (event) => {
      event.preventDefault();
      column.classList.remove("drag-target");
      if (!draggingId) return;
      patchIdea(draggingId, { status }).then((ok) => {
        if (ok) {
          loadAuditLogs();
        }
      });
    });

    column.appendChild(heading);
    column.appendChild(list);
    board.appendChild(column);
  }
}

function renderUsers() {
  usersList.innerHTML = "";

  users.forEach((user) => {
    const card = document.createElement("article");
    card.className = "user-card";
    if (!user.isActive) card.classList.add("inactive-user");

    const head = document.createElement("div");
    head.className = "user-head";

    const email = document.createElement("strong");
    email.textContent = `${user.email}${user.isActive ? "" : " (inactive)"}`;

    const role = document.createElement("select");
    role.innerHTML = `
      <option value="viewer">viewer</option>
      <option value="admin">admin</option>
    `;
    role.value = user.role;
    role.addEventListener("change", async () => {
      const res = await fetch(`/api/users/${user.id}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: role.value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        userFormStatus.textContent = data.error || "Role update failed.";
        role.value = user.role;
        return;
      }
      user.role = role.value;
      userFormStatus.textContent = `Updated role for ${user.email}.`;
      await loadAuditLogs();
    });

    head.appendChild(email);
    head.appendChild(role);

    const resetRow = document.createElement("div");
    resetRow.className = "reset-row";

    const newPassword = document.createElement("input");
    newPassword.type = "text";
    newPassword.placeholder = "New password (min 8 chars)";

    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "mini-button";
    resetButton.textContent = "Reset Password";
    resetButton.addEventListener("click", async () => {
      const pwd = newPassword.value;
      const res = await fetch(`/api/users/${user.id}/password`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pwd }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        userFormStatus.textContent = data.error || "Password reset failed.";
        return;
      }
      newPassword.value = "";
      userFormStatus.textContent = `Password reset for ${user.email}.`;
      await loadAuditLogs();
    });

    const activeButton = document.createElement("button");
    activeButton.type = "button";
    activeButton.className = "mini-button";
    activeButton.textContent = user.isActive ? "Deactivate" : "Reactivate";
    activeButton.addEventListener("click", async () => {
      const res = await fetch(`/api/users/${user.id}/active`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        userFormStatus.textContent = data.error || "Could not update user activity.";
        return;
      }
      userFormStatus.textContent = `${user.email} ${user.isActive ? "deactivated" : "reactivated"}.`;
      await loadUsers();
      await loadAuditLogs();
    });

    resetRow.appendChild(newPassword);
    resetRow.appendChild(resetButton);
    resetRow.appendChild(activeButton);

    card.appendChild(head);
    card.appendChild(resetRow);
    usersList.appendChild(card);
  });
}

function renderAuditLogs(logs) {
  auditLogsEl.innerHTML = "";
  if (!logs.length) {
    auditLogsEl.textContent = "No audit logs yet.";
    return;
  }

  logs.forEach((log) => {
    const row = document.createElement("div");
    row.className = "log-row";
    const actor = log.actorEmail || "system";
    row.textContent = `${log.createdAt} | ${actor} | ${log.action} | ${log.targetType || "-"} ${log.targetId || ""}`;
    auditLogsEl.appendChild(row);
  });
}

async function patchIdea(id, patch) {
  const response = await fetch(`/api/ideas/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });

  if (!response.ok) {
    return false;
  }

  const data = await response.json();
  const idx = ideas.findIndex((item) => item.id === id);
  if (idx >= 0) {
    ideas[idx] = data.idea;
    populateCategoryFilter();
    renderBoard();
  }
  return true;
}

async function loadIdeas() {
  const response = await fetch("/api/ideas");
  if (!response.ok) return;
  const data = await response.json();
  ideas = data.ideas || [];
  populateCategoryFilter();
  renderBoard();
}

async function loadUsers() {
  const response = await fetch("/api/users");
  if (!response.ok) return;
  const data = await response.json();
  users = data.users || [];
  renderUsers();
}

async function loadAuditLogs() {
  const response = await fetch("/api/audit-logs?limit=80");
  if (!response.ok) return;
  const data = await response.json();
  renderAuditLogs(data.logs || []);
}

async function loadCardStyle() {
  const response = await fetch("/api/card-style");
  if (!response.ok) return;
  const data = await response.json();
  if (data.config) {
    cardStyleConfig = data.config;
  }
  fillCardStyleForm();
  renderBoard();
}

cardStyleForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  styleStatus.textContent = "Saving card style...";

  const payload = {
    groupBy: cardStyleForm.elements.groupBy.value,
    priorityColors: {
      critical: cardStyleForm.elements.priority_critical.value,
      high: cardStyleForm.elements.priority_high.value,
      medium: cardStyleForm.elements.priority_medium.value,
      low: cardStyleForm.elements.priority_low.value,
    },
    statusColors: {
      submitted: cardStyleForm.elements.status_submitted.value,
      triage: cardStyleForm.elements.status_triage.value,
      in_discovery: cardStyleForm.elements.status_in_discovery.value,
      planned: cardStyleForm.elements.status_planned.value,
      in_progress: cardStyleForm.elements.status_in_progress.value,
      completed: cardStyleForm.elements.status_completed.value,
    },
  };

  const response = await fetch("/api/card-style", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    styleStatus.textContent = data.error || "Could not save card style.";
    return;
  }

  const data = await response.json();
  cardStyleConfig = data.config;
  styleStatus.textContent = "Card colors updated.";
  renderBoard();
  await loadAuditLogs();
});

createUserForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  userFormStatus.textContent = "Creating user...";

  const formData = new FormData(createUserForm);
  const payload = {
    email: formData.get("email"),
    role: formData.get("role"),
    password: formData.get("password"),
  };

  const response = await fetch("/api/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    userFormStatus.textContent = data.error || "Could not create user.";
    return;
  }

  createUserForm.reset();
  userFormStatus.textContent = "User created.";
  await loadUsers();
  await loadAuditLogs();
});

[searchFilter, categoryFilter, effortFilter, priorityFilter].forEach((control) => {
  control.addEventListener("input", renderBoard);
  control.addEventListener("change", renderBoard);
});

loadIdeas();
loadUsers();
loadCardStyle();
loadAuditLogs();
