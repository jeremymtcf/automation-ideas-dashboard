/* shared.js — TCF Dashboard shared rendering module (ES Module) */

const API_BASE = window.APP_ROOT || "";

// ── Status pipeline ──────────────────────────────────────
export const STATUS_ORDER = [
  "submitted", "ideation", "planned", "in_progress",
  "in_testing", "completed", "abandoned",
];

export const STATUS_LABELS = {
  submitted: "Submitted",
  ideation: "Ideation",
  planned: "Planned",
  in_progress: "In Progress",
  in_testing: "In Testing",
  completed: "Completed",
  abandoned: "Abandoned",
};

export const STATUS_COLORS = {
  submitted: "#6a6a68",
  ideation: "#9870f0",
  planned: "#e8a42a",
  in_progress: "#ff8c42",
  in_testing: "#40c8c8",
  completed: "#38c87a",
  abandoned: "#e05555",
};

// ── Workflow phases (project delivery process) ───────────
export const PHASE_ORDER = [
  "pre_design", "schematic_design", "design_development",
  "construction_docs", "construction_admin", "post_construction",
];

export const PHASE_LABELS = {
  pre_design: "Pre-Design",
  schematic_design: "Schematic Design",
  design_development: "Design Development",
  construction_docs: "Construction Docs",
  construction_admin: "Construction Admin",
  post_construction: "Post Construction",
};

// Mirrors the reference workflow image's phase ribbon palette.
export const PHASE_COLORS = {
  pre_design: "#5a3a3a",
  schematic_design: "#e35a4a",
  design_development: "#f0a040",
  construction_docs: "#5cb878",
  construction_admin: "#4a90d8",
  post_construction: "#2a2a2a",
};

// ── Progress / RAG health ─────────────────────────────────
export const STAGE_ORDER = ["pipeline", "active", "done"];

export const STATUS_TO_STAGE = {
  submitted: "pipeline",
  ideation: "pipeline",
  planned: "pipeline",
  in_progress: "active",
  in_testing: "active",
  completed: "done",
  abandoned: "done",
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

export function computeAutoHealth(idea) {
  if (idea.status === "completed" || idea.status === "abandoned") return "green";
  const now = Date.now();
  if (idea.targetDate) {
    const target = new Date(idea.targetDate).getTime();
    if (!isNaN(target)) {
      if (target < now) return "red";
      if (target - now < 7 * 24 * 60 * 60 * 1000) return "amber";
    }
  }
  if (idea.updatedAt) {
    const updated = new Date(idea.updatedAt).getTime();
    if (!isNaN(updated) && now - updated > 30 * 24 * 60 * 60 * 1000) return "amber";
  }
  return "green";
}

export function effectiveHealth(idea) {
  const h = (idea.health || "auto").toLowerCase();
  return h === "auto" ? computeAutoHealth(idea) : h;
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

// ── View tabs ────────────────────────────────────────────
export function createViewTabs(container, onSwitch, { hideModes = [] } = {}) {
  container.textContent = "";
  const tabBar = document.createElement("div");
  tabBar.className = "view-tabs";

  const tabs = [
    { mode: "executive", label: "Dashboard" },
    { mode: "board", label: "Board" },
    { mode: "timeline", label: "Timeline" },
    { mode: "progress", label: "Progress" },
  ].filter(t => !hideModes.includes(t.mode));

  const buttons = tabs.map(({ mode, label }, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "view-tab" + (i === 0 ? " view-tab-active" : "");
    btn.textContent = label;
    btn.dataset.mode = mode;
    return btn;
  });

  function setActive(mode) {
    buttons.forEach((b) => b.classList.toggle("view-tab-active", b.dataset.mode === mode));
    onSwitch(mode);
  }

  buttons.forEach((b) => {
    b.addEventListener("click", () => setActive(b.dataset.mode));
    tabBar.appendChild(b);
  });
  container.appendChild(tabBar);
}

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

/* Helper: build a <select> with a default "all" option, using only safe DOM methods */
function _buildSelectWithDefault(defaultText, options, onChange) {
  const sel = document.createElement("select");
  const defOpt = document.createElement("option");
  defOpt.value = ""; defOpt.textContent = defaultText;
  sel.appendChild(defOpt);
  options.forEach((o) => {
    const opt = document.createElement("option");
    opt.value = typeof o === "object" ? o.value : o;
    opt.textContent = typeof o === "object" ? o.label : o;
    sel.appendChild(opt);
  });
  if (onChange) sel.addEventListener("change", onChange);
  return sel;
}

export function createFilterBar(container, {
  ideas, onFilter, savedFilters = [], onSaveFilter = null,
  onDeleteFilter = null, allTags = [],
}) {
  container.textContent = "";

  const categories = [...new Set(ideas.map((i) => i.category).filter(Boolean))].sort();
  const departments = [...new Set(ideas.map((i) => i.department).filter(Boolean))].sort();
  const assignees = [...new Set(ideas.map((i) => i.assigneeEmail).filter(Boolean))].sort();

  const state = {
    search: "", status: [], priority: "all", effort: "all",
    category: "all", department: "all", assignee: "all",
    tags: [], dateFrom: "", dateTo: "", groupBy: "status", viewMode: "board",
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
    // Build preset options via DOM (no innerHTML)
    const presetDefault = document.createElement("option");
    presetDefault.value = ""; presetDefault.textContent = "Load preset...";
    presetSel.appendChild(presetDefault);
    const presetSave = document.createElement("option");
    presetSave.value = "__save__"; presetSave.textContent = "Save current filters";
    presetSel.appendChild(presetSave);
    savedFilters.forEach((f) => {
      const o = document.createElement("option");
      o.value = String(f.id); o.textContent = f.name;
      o.dataset.config = JSON.stringify(f.filterConfig);
      presetSel.appendChild(o);
    });
    presetSel.addEventListener("change", () => {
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

  // ── Filter toggle + collapsible panel ──
  const filterToggleRow = document.createElement("div");
  filterToggleRow.className = "filter-row filter-toggle-row";

  const filterToggle = document.createElement("button");
  filterToggle.type = "button";
  filterToggle.className = "filter-toggle-btn filter-toggle-open";
  filterToggle.textContent = "Filters";

  const filterBadge = document.createElement("span");
  filterBadge.className = "filter-badge hidden";
  filterToggle.appendChild(filterBadge);

  filterToggleRow.appendChild(filterToggle);
  container.appendChild(filterToggleRow);

  const filterPanel = document.createElement("div");
  filterPanel.className = "filter-panel";

  filterToggle.addEventListener("click", () => {
    filterPanel.classList.toggle("hidden");
    filterToggle.classList.toggle("filter-toggle-open");
  });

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
    const defOpt = document.createElement("option");
    defOpt.value = "all"; defOpt.textContent = placeholder;
    sel.appendChild(defOpt);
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
  const assignDefOpt = document.createElement("option");
  assignDefOpt.value = "all"; assignDefOpt.textContent = "All assignees";
  assignSel.appendChild(assignDefOpt);
  const assignUnOpt = document.createElement("option");
  assignUnOpt.value = "unassigned"; assignUnOpt.textContent = "Unassigned";
  assignSel.appendChild(assignUnOpt);
  assignees.forEach((a) => {
    const o = document.createElement("option");
    o.value = normalize(a); o.textContent = a;
    assignSel.appendChild(o);
  });
  assignSel.addEventListener("change", () => { state.assignee = assignSel.value; emit(); });
  row2.appendChild(assignSel);

  const dateFromWrap = document.createElement("label");
  dateFromWrap.className = "filter-date-label";
  dateFromWrap.textContent = "From";
  const dateFrom = document.createElement("input");
  dateFrom.type = "date"; dateFrom.className = "filter-date";
  dateFromWrap.appendChild(dateFrom);
  dateFrom.addEventListener("change", () => { state.dateFrom = dateFrom.value; emit(); });

  const dateToWrap = document.createElement("label");
  dateToWrap.className = "filter-date-label";
  dateToWrap.textContent = "To";
  const dateTo = document.createElement("input");
  dateTo.type = "date"; dateTo.className = "filter-date";
  dateToWrap.appendChild(dateTo);
  dateTo.addEventListener("change", () => { state.dateTo = dateTo.value; emit(); });

  row2.appendChild(dateFromWrap);
  row2.appendChild(dateToWrap);
  filterPanel.appendChild(row2);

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
  filterPanel.appendChild(row3);
  container.appendChild(filterPanel);

  function updateClearBtn() {
    const activeCount = [
      state.status.length > 0,
      state.priority !== "all",
      state.effort !== "all",
      state.category !== "all",
      state.department !== "all",
      state.assignee !== "all",
      state.tags.length > 0,
      !!state.dateFrom,
      !!state.dateTo,
    ].filter(Boolean).length;

    const def = activeCount === 0;
    clearBtn.classList.toggle("hidden", def);
    filterBadge.textContent = String(activeCount);
    filterBadge.classList.toggle("hidden", def);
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

// ── Progress bar ─────────────────────────────────────────
export function renderProgressBar(container, ideas) {
  container.textContent = "";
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

// ── Card rendering ───────────────────────────────────────
export function createCollapsedCard(idea, { editable = false, onClick, onVote = null }) {
  const card = document.createElement("article");
  card.className = "idea-card idea-card-collapsed";
  if (editable) { card.draggable = true; card.dataset.id = String(idea.id); }
  else { card.classList.add("readonly-card"); }

  const title = document.createElement("h3");
  title.textContent = idea.title || "Untitled idea";

  const summary = document.createElement("p");
  summary.className = "summary summary-clamp";
  summary.textContent = idea.summary || "No summary provided.";

  const row3 = document.createElement("div");
  row3.className = "card-meta-row";
  const pri = document.createElement("span");
  pri.className = "priority-pill";
  pri.textContent = idea.priority || "Medium";
  pri.dataset.priority = normalize(idea.priority || "medium");
  row3.appendChild(pri);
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

  if (onVote) {
    const voteBtn = document.createElement("button");
    voteBtn.type = "button";
    voteBtn.className = "vote-btn";
    voteBtn.dataset.voted = idea.userHasVoted ? "true" : "false";
    voteBtn.textContent = "▲ " + (idea.voteCount || 0);
    voteBtn.title = idea.userHasVoted ? "Remove vote" : "Vote for this idea";
    voteBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      voteBtn.disabled = true;
      const result = await onVote(idea.id);
      if (result) {
        idea.voteCount = result.voteCount;
        idea.userHasVoted = result.userHasVoted;
        voteBtn.textContent = "▲ " + result.voteCount;
        voteBtn.dataset.voted = result.userHasVoted ? "true" : "false";
        voteBtn.title = result.userHasVoted ? "Remove vote" : "Vote for this idea";
      }
      voteBtn.disabled = false;
    });
    row3.appendChild(voteBtn);
  }

  card.appendChild(title);
  card.appendChild(summary);
  card.appendChild(row3);
  card.title = "Click to view details";

  card.addEventListener("click", (e) => {
    if (e.target.closest("button, input, select, textarea, a")) return;
    if (onClick) onClick(idea);
  });

  return card;
}

export function renderBoard(container, ideas, {
  groupBy = "status", editable = false, onCardClick, onStatusChange = null, onVote = null,
}) {
  container.textContent = "";
  container.className = "board";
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
    if (groupColors[gk]) {
      col.style.borderTopColor = groupColors[gk];
      col.style.setProperty("--col-color", groupColors[gk]);
    }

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
    const colLeft = document.createElement("span");
    colLeft.className = "col-heading-left";
    colLeft.textContent = groupLabels[gk] || gk;
    colLeft.appendChild(count);
    const chevron = document.createElement("span");
    chevron.className = "column-chevron";
    const chevronSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    chevronSvg.setAttribute("width", "10"); chevronSvg.setAttribute("height", "10");
    chevronSvg.setAttribute("viewBox", "0 0 10 10"); chevronSvg.setAttribute("fill", "none");
    chevronSvg.setAttribute("stroke", "currentColor"); chevronSvg.setAttribute("stroke-width", "1.6");
    chevronSvg.setAttribute("stroke-linecap", "round"); chevronSvg.setAttribute("stroke-linejoin", "round");
    chevronSvg.setAttribute("aria-hidden", "true");
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    poly.setAttribute("points", "2,3 5,7 8,3");
    chevronSvg.appendChild(poly);
    chevron.appendChild(chevronSvg);
    heading.appendChild(colLeft);
    heading.appendChild(chevron);

    items.forEach((idea) => {
      const card = createCollapsedCard(idea, { editable, onClick: onCardClick, onVote });
      if (editable) {
        card.addEventListener("dragstart", () => {
          container._draggingId = idea.id;
          container._draggingPrevStatus = idea.status;
          card.classList.add("dragging");
        });
        card.addEventListener("dragend", () => { container._draggingId = null; card.classList.remove("dragging"); });
      }
      list.appendChild(card);
    });

    if (editable && groupBy === "status" && onStatusChange) {
      col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("drag-target"); });
      col.addEventListener("dragleave", () => col.classList.remove("drag-target"));
      col.addEventListener("drop", (e) => {
        e.preventDefault(); col.classList.remove("drag-target");
        if (container._draggingId) {
          const prevStatus = container._draggingPrevStatus || null;
          onStatusChange(container._draggingId, gk, prevStatus);
        }
      });
    }

    // All columns collapse to a vertical tab
    const tabLabel = document.createElement("div");
    tabLabel.className = "column-tab-label";
    const tabText = document.createElement("span");
    tabText.className = "column-tab-text";
    tabText.textContent = groupLabels[gk] || gk;
    const tabCount = document.createElement("span");
    tabCount.className = "count";
    tabCount.textContent = String(items.length);
    tabLabel.appendChild(tabText);
    tabLabel.appendChild(tabCount);

    const startCollapsed = groupBy === "status" && gk === "abandoned";
    if (startCollapsed) col.classList.add("column-collapsed");
    heading.style.display = startCollapsed ? "none" : "";
    list.style.display   = startCollapsed ? "none" : "";

    const toggle = () => {
      const isCollapsed = col.classList.toggle("column-collapsed");
      heading.style.display = isCollapsed ? "none" : "";
      list.style.display   = isCollapsed ? "none" : "";
    };

    tabLabel.addEventListener("click", toggle);
    heading.addEventListener("click", toggle);

    col.appendChild(tabLabel);
    col.appendChild(heading);
    col.appendChild(list);

    container.appendChild(col);
  });

  // Empty state
  if (ideas.length === 0) {
    const empty = document.createElement("div");
    empty.className = "board-empty-state";
    const msg = document.createElement("p");
    msg.textContent = "No ideas match your current filters.";
    const hint = document.createElement("p");
    hint.className = "board-empty-hint";
    hint.textContent = "Try adjusting your filters or clearing them.";
    empty.appendChild(msg);
    empty.appendChild(hint);
    container.appendChild(empty);
  }
}

// ── Timeline ─────────────────────────────────────────────
export function renderTimeline(container, ideas, {
  onCardClick, subtasksByIdea = {}, notesByIdea = {},
  editable = false, onUpdateDate = null, onCreateAtDate = null,
  dependencies = [], onCreateDependency = null,
}) {
  container.textContent = "";
  container.className = "timeline-container";

  if (ideas.length === 0) {
    const empty = document.createElement("div");
    empty.className = "board-empty-state";
    const msg = document.createElement("p");
    msg.textContent = "No ideas match your current filters.";
    const hint = document.createElement("p");
    hint.className = "board-empty-hint";
    hint.textContent = "Try adjusting your filters or clearing them.";
    empty.appendChild(msg);
    empty.appendChild(hint);
    container.appendChild(empty);
    return;
  }

  // ── Calculate time range ──
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const viewStart = new Date(today);
  viewStart.setMonth(viewStart.getMonth() - 1);
  const viewEnd = new Date(today);
  viewEnd.setMonth(viewEnd.getMonth() + 5);

  let rangeStartDate = new Date(viewStart);
  let rangeEndDate = new Date(viewEnd);

  // Extend range for all ideas and subtasks
  ideas.forEach((idea) => {
    const created = idea.createdAt ? new Date(idea.createdAt) : null;
    const start = idea.startDate ? new Date(idea.startDate) : null;
    const target = idea.targetDate ? new Date(idea.targetDate) : null;
    if (created && created < rangeStartDate) rangeStartDate = new Date(created);
    if (start && start < rangeStartDate) rangeStartDate = new Date(start);
    if (target && target > rangeEndDate) rangeEndDate = new Date(target);
    (subtasksByIdea[idea.id] || []).forEach((sub) => {
      const ss = sub.startDate ? new Date(sub.startDate) : null;
      const st = sub.targetDate ? new Date(sub.targetDate) : null;
      if (ss && ss < rangeStartDate) rangeStartDate = new Date(ss);
      if (st && st > rangeEndDate) rangeEndDate = new Date(st);
    });
  });

  rangeStartDate = new Date(rangeStartDate.getFullYear(), rangeStartDate.getMonth(), 1);
  rangeEndDate = new Date(rangeEndDate.getFullYear(), rangeEndDate.getMonth() + 1, 0);

  const totalDays = Math.ceil((rangeEndDate - rangeStartDate) / (1000 * 60 * 60 * 24));
  const viewDays = Math.ceil((viewEnd - viewStart) / (1000 * 60 * 60 * 24));
  const scrollWidth = Math.max(container.clientWidth - 220, 600);
  const dayPx = Math.max(scrollWidth / viewDays, 2);
  const totalWidth = Math.ceil(totalDays * dayPx);

  function dateToPx(d) {
    const days = (d - rangeStartDate) / (1000 * 60 * 60 * 24);
    return days * dayPx;
  }

  // ── Sort ideas ──
  const scheduled = ideas.filter((i) => i.startDate).sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
  const unscheduled = ideas.filter((i) => !i.startDate).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const sorted = [...scheduled, ...unscheduled];

  // ── Helper: attach drag behavior to a dot ──
  function attachDrag(dot, bar, otherDot, isStartDot, itemId, isSubtask) {
    dot.classList.add("timeline-dot-draggable");
    dot.addEventListener("click", (e) => { e.stopPropagation(); });
    dot.addEventListener("dblclick", (e) => { e.stopPropagation(); });
    dot.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const origLeft = parseFloat(dot.style.left);
      const otherLeft = otherDot ? parseFloat(otherDot.style.left) : null;

      // Create date popup
      const popup = document.createElement("div");
      popup.className = "timeline-drag-popup";
      document.body.appendChild(popup);

      function onMove(ev) {
        const dx = ev.clientX - startX;
        const newLeft = Math.max(0, origLeft + dx);
        dot.style.left = newLeft + "px";

        // Update bar in real time
        if (bar && otherLeft !== null) {
          if (isStartDot) {
            const barLeft = Math.min(newLeft, otherLeft);
            const barWidth = Math.max(6, Math.abs(otherLeft - newLeft));
            bar.style.left = barLeft + "px";
            bar.style.width = barWidth + "px";
          } else {
            const startLeft = otherLeft;
            const barWidth = Math.max(6, newLeft - startLeft);
            bar.style.left = startLeft + "px";
            bar.style.width = barWidth + "px";
          }
        }

        // Calculate date from pixel position
        const days = newLeft / dayPx;
        const newDate = new Date(rangeStartDate.getTime() + days * 86400000);
        popup.textContent = newDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
        popup.style.left = ev.clientX + "px";
        popup.style.top = (ev.clientY - 30) + "px";
      }

      function onUp() {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        popup.remove();

        // Calculate final date
        const finalLeft = parseFloat(dot.style.left);
        const days = finalLeft / dayPx;
        const newDate = new Date(rangeStartDate.getTime() + days * 86400000);
        const dateStr = newDate.toISOString().slice(0, 10);

        if (onUpdateDate) {
          if (isStartDot) {
            onUpdateDate(itemId, { startDate: dateStr }, isSubtask);
          } else {
            onUpdateDate(itemId, { targetDate: dateStr }, isSubtask);
          }
        }
      }

      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  }

  // ── Helper: render dot-line visualization into a row ──
  function renderDotLine(row, startDate, targetDate, isActual, color, titleText, itemId, isSubtask) {
    if (startDate && targetDate) {
      const s = new Date(startDate);
      const e = new Date(targetDate);
      const leftPx = dateToPx(s);
      const widthPx = Math.max(6, dateToPx(e) - leftPx);

      // Bar between dots
      const bar = document.createElement("div");
      bar.className = isActual ? "timeline-bar-actual" : "timeline-bar-planned";
      bar.style.left = leftPx + "px";
      bar.style.width = widthPx + "px";
      if (isActual) {
        bar.style.backgroundColor = color;
        bar.style.opacity = "0.7";
      } else {
        bar.style.borderTopColor = color;
      }
      bar.title = titleText;
      row.appendChild(bar);

      // Start dot
      const dotS = document.createElement("div");
      dotS.className = "timeline-dot-start " + (isActual ? "timeline-dot-actual" : "timeline-dot-planned");
      dotS.style.left = leftPx + "px";
      dotS.style.backgroundColor = isActual ? color : "";
      if (!isActual) dotS.style.borderColor = color;
      row.appendChild(dotS);

      // End dot
      const dotE = document.createElement("div");
      dotE.className = "timeline-dot-end " + (isActual ? "timeline-dot-actual" : "timeline-dot-planned");
      dotE.style.left = (leftPx + widthPx) + "px";
      dotE.style.backgroundColor = isActual ? color : "";
      if (!isActual) dotE.style.borderColor = color;
      row.appendChild(dotE);

      // Attach drag behavior in editable mode
      if (editable && onUpdateDate && itemId != null) {
        attachDrag(dotS, bar, dotE, true, itemId, isSubtask);
        attachDrag(dotE, bar, dotS, false, itemId, isSubtask);
      }
    } else if (startDate) {
      const s = new Date(startDate);
      const dotS = document.createElement("div");
      dotS.className = "timeline-dot-start " + (isActual ? "timeline-dot-actual" : "timeline-dot-planned");
      dotS.style.left = dateToPx(s) + "px";
      dotS.style.backgroundColor = isActual ? color : "";
      if (!isActual) dotS.style.borderColor = color;
      dotS.title = titleText;
      row.appendChild(dotS);

      // Attach drag for lone start dot
      if (editable && onUpdateDate && itemId != null) {
        attachDrag(dotS, null, null, true, itemId, isSubtask);
      }
    }
  }

  // ── Track collapsed state per idea ──
  const collapsedState = {};
  sorted.forEach((idea) => { collapsedState[idea.id] = true; /* collapsed by default */ });

  // ── Build wrapper ──
  const wrapper = document.createElement("div");
  wrapper.className = "timeline-wrapper";

  const labels = document.createElement("div");
  labels.className = "timeline-labels";
  const labelHeader = document.createElement("div");
  labelHeader.className = "timeline-label-row timeline-label-header";
  labelHeader.textContent = "";
  labels.appendChild(labelHeader);

  const scroll = document.createElement("div");
  scroll.className = "timeline-scroll";
  const inner = document.createElement("div");
  inner.className = "timeline-inner";
  inner.style.width = totalWidth + "px";

  // ── Month headers ──
  const headerRow = document.createElement("div");
  headerRow.className = "timeline-header-row";
  headerRow.style.width = totalWidth + "px";
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const cursor = new Date(rangeStartDate);
  while (cursor <= rangeEndDate) {
    const monthLabel = document.createElement("span");
    monthLabel.className = "timeline-month";
    monthLabel.style.left = dateToPx(cursor) + "px";
    monthLabel.textContent = monthNames[cursor.getMonth()] + " " + cursor.getFullYear();
    headerRow.appendChild(monthLabel);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  inner.appendChild(headerRow);

  // ── Week grid lines ──
  const weekCursor = new Date(rangeStartDate);
  while (weekCursor.getDay() !== 1) weekCursor.setDate(weekCursor.getDate() + 1);
  while (weekCursor <= rangeEndDate) {
    const line = document.createElement("div");
    line.className = "timeline-week-line";
    line.style.left = dateToPx(weekCursor) + "px";
    inner.appendChild(line);
    weekCursor.setDate(weekCursor.getDate() + 7);
  }

  // ── Today marker ──
  const todayLine = document.createElement("div");
  todayLine.className = "timeline-today";
  todayLine.style.left = dateToPx(today) + "px";
  inner.appendChild(todayLine);

  // ── Build rows ──
  const priColor = { critical: "#e05555", high: "#f07830", medium: "#38c87a", low: "#6a6a68" };
  const subtaskPositions = {};
  let rowIdx = 0;

  sorted.forEach((idea) => {
    const subs = subtasksByIdea[idea.id] || subtasksByIdea[String(idea.id)] || [];
    const hasSubs = subs.length > 0;
    const color = STATUS_COLORS[idea.status] || "#6a6a68";
    const isActual = !!idea.isActual;

    // ── Idea label row ──
    const labelRow = document.createElement("div");
    labelRow.className = "timeline-label-row timeline-idea-row";
    labelRow.addEventListener("click", () => { if (onCardClick) onCardClick(idea); });

    if (hasSubs) {
      const toggle = document.createElement("span");
      toggle.className = "timeline-collapse-toggle";
      toggle.textContent = "\u25B6";
      toggle.addEventListener("click", (e) => {
        e.stopPropagation();
        collapsedState[idea.id] = !collapsedState[idea.id];
        toggle.classList.toggle("expanded", !collapsedState[idea.id]);
        // Toggle visibility of subtask rows
        const subLabels = labels.querySelectorAll("[data-parent-idea='" + idea.id + "']");
        const subGrids = inner.querySelectorAll("[data-parent-idea='" + idea.id + "']");
        subLabels.forEach((el) => { el.style.display = collapsedState[idea.id] ? "none" : ""; });
        subGrids.forEach((el) => { el.style.display = collapsedState[idea.id] ? "none" : ""; });
      });
      labelRow.appendChild(toggle);
    }

    const dot = document.createElement("span");
    dot.className = "timeline-label-dot";
    dot.style.backgroundColor = priColor[normalize(idea.priority)] || "#6a6a68";
    const title = document.createElement("span");
    title.className = "timeline-label-title";
    title.textContent = idea.title || "Untitled idea";
    title.title = idea.title || "Untitled idea";
    labelRow.appendChild(dot);
    labelRow.appendChild(title);
    labels.appendChild(labelRow);

    // ── Idea grid row ──
    const gridRow = document.createElement("div");
    gridRow.className = "timeline-row" + (rowIdx % 2 === 0 ? " timeline-row-even" : "");
    // Use a delayed click so double-click can cancel it
    let clickTimer = null;
    gridRow.addEventListener("click", (e) => {
      if (e.target.closest(".timeline-dot-start, .timeline-dot-end, .timeline-dot-draggable")) return;
      if (editable) {
        // Delay to allow dblclick to fire
        if (clickTimer) clearTimeout(clickTimer);
        clickTimer = setTimeout(() => { if (onCardClick) onCardClick(idea); }, 250);
      } else {
        if (onCardClick) onCardClick(idea);
      }
    });

    if (idea.startDate) {
      const tipParts = [(idea.title || "Untitled"), (isActual ? "Confirmed" : "Projected")];
      if (idea.targetDate) tipParts.push(formatDate(idea.startDate) + " \u2192 " + formatDate(idea.targetDate));
      else tipParts.push("started " + formatDate(idea.startDate));
      renderDotLine(gridRow, idea.startDate, idea.targetDate, isActual, color, tipParts.join(" \u2014 "), idea.id, false);
    } else {
      const created = new Date(idea.createdAt);
      const dotEl = document.createElement("div");
      dotEl.className = "timeline-dot";
      dotEl.style.left = dateToPx(created) + "px";
      dotEl.title = (idea.title || "Untitled") + " \u2014 Unscheduled — drag to set start date";
      gridRow.appendChild(dotEl);

      // Make unscheduled dots draggable to assign a start date
      if (editable && onUpdateDate) {
        dotEl.classList.add("timeline-dot-draggable");
        dotEl.addEventListener("click", (e) => { e.stopPropagation(); });
        dotEl.addEventListener("dblclick", (e) => { e.stopPropagation(); });
        dotEl.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const startX = e.clientX;
          const origLeft = parseFloat(dotEl.style.left);
          const popup = document.createElement("div");
          popup.className = "timeline-drag-popup";
          document.body.appendChild(popup);

          function onMove(ev) {
            const newLeft = Math.max(0, origLeft + ev.clientX - startX);
            dotEl.style.left = newLeft + "px";
            const days = newLeft / dayPx;
            const newDate = new Date(rangeStartDate.getTime() + days * 86400000);
            popup.textContent = newDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
            popup.style.left = ev.clientX + "px";
            popup.style.top = (ev.clientY - 30) + "px";
          }
          function onUp() {
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mouseup", onUp);
            popup.remove();
            const finalLeft = parseFloat(dotEl.style.left);
            const days = finalLeft / dayPx;
            const newDate = new Date(rangeStartDate.getTime() + days * 86400000);
            onUpdateDate(idea.id, { startDate: newDate.toISOString().slice(0, 10) }, false);
          }
          document.addEventListener("mousemove", onMove);
          document.addEventListener("mouseup", onUp);
        });
      }
    }

    // ── Double-click to create note/subtask ──
    if (editable && onCreateAtDate) {
      gridRow.addEventListener("dblclick", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
        const rect = inner.getBoundingClientRect();
        const xInTimeline = e.clientX - rect.left + scroll.scrollLeft;
        const days = xInTimeline / dayPx;
        const clickDate = new Date(rangeStartDate.getTime() + days * 86400000);
        const dateStr = clickDate.toISOString().slice(0, 10);
        showTimelineContextMenu(e.clientX, e.clientY, idea.id, dateStr);
      });
    }

    // ── Note markers ──
    const ideaNotes = notesByIdea[idea.id] || notesByIdea[String(idea.id)] || [];
    ideaNotes.forEach((note) => {
      const nd = new Date(note.pinnedDate || note.createdAt);
      if (isNaN(nd.getTime())) return;
      const marker = document.createElement("div");
      marker.className = "timeline-note-marker";
      marker.style.left = dateToPx(nd) + "px";
      const truncated = note.content.length > 60 ? note.content.slice(0, 60) + "\u2026" : note.content;
      marker.title = truncated;
      gridRow.appendChild(marker);

      // Make note markers draggable
      if (editable && onUpdateDate) {
        marker.classList.add("timeline-dot-draggable");
        marker.style.cursor = "ew-resize";
        marker.addEventListener("click", (e) => { e.stopPropagation(); });
        marker.addEventListener("dblclick", (e) => { e.stopPropagation(); });
        marker.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const startX = e.clientX;
          const origLeft = parseFloat(marker.style.left);
          const popup = document.createElement("div");
          popup.className = "timeline-drag-popup";
          document.body.appendChild(popup);

          function onMove(ev) {
            const newLeft = Math.max(0, origLeft + ev.clientX - startX);
            marker.style.left = newLeft + "px";
            const days = newLeft / dayPx;
            const newDate = new Date(rangeStartDate.getTime() + days * 86400000);
            popup.textContent = newDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
            popup.style.left = ev.clientX + "px";
            popup.style.top = (ev.clientY - 30) + "px";
          }
          function onUp() {
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mouseup", onUp);
            popup.remove();
            const finalLeft = parseFloat(marker.style.left);
            const days = finalLeft / dayPx;
            const newDate = new Date(rangeStartDate.getTime() + days * 86400000);
            // PATCH the note's pinned_date
            fetch(API_BASE + "/api/notes/" + note.id, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ pinnedDate: newDate.toISOString().slice(0, 10) }),
            }).then(() => { /* marker already visually moved */ });
          }
          document.addEventListener("mousemove", onMove);
          document.addEventListener("mouseup", onUp);
        });
      }
    });

    inner.appendChild(gridRow);
    rowIdx++;

    // ── Subtask rows (hidden by default) ──
    subs.forEach((sub) => {
      const subLabelRow = document.createElement("div");
      subLabelRow.className = "timeline-label-row timeline-subtask-row";
      subLabelRow.dataset.parentIdea = String(idea.id);
      subLabelRow.style.display = "none";
      const subTitle = document.createElement("span");
      subTitle.className = "timeline-label-title";
      subTitle.textContent = sub.title || "Untitled subtask";
      subTitle.title = sub.title || "Untitled subtask";
      subLabelRow.appendChild(subTitle);
      labels.appendChild(subLabelRow);

      const subGridRow = document.createElement("div");
      subGridRow.className = "timeline-row timeline-subtask-grid-row" + (rowIdx % 2 === 0 ? " timeline-row-even" : "");
      subGridRow.dataset.parentIdea = String(idea.id);
      subGridRow.dataset.subtaskId = String(sub.id);
      subGridRow.style.display = "none";

      const subIsActual = !!sub.isActual;
      if (sub.startDate) {
        const tipParts = [(sub.title || "Subtask"), (subIsActual ? "Confirmed" : "Projected")];
        if (sub.targetDate) tipParts.push(formatDate(sub.startDate) + " \u2192 " + formatDate(sub.targetDate));
        else tipParts.push("started " + formatDate(sub.startDate));
        renderDotLine(subGridRow, sub.startDate, sub.targetDate, subIsActual, color, tipParts.join(" \u2014 "), sub.id, true);
      }

      // Track subtask positions for dependency lines
      if (sub.startDate && sub.targetDate) {
        subtaskPositions[sub.id] = {
          startX: dateToPx(new Date(sub.startDate)),
          endX: dateToPx(new Date(sub.targetDate)),
          y: rowIdx * 36 + 18 + 28,
        };
      } else if (sub.startDate) {
        subtaskPositions[sub.id] = {
          startX: dateToPx(new Date(sub.startDate)),
          endX: dateToPx(new Date(sub.startDate)),
          y: rowIdx * 36 + 18 + 28,
        };
      }

      // Link handle for creating dependencies (editable mode)
      if (editable && sub.targetDate && onCreateDependency) {
        const linkHandle = document.createElement("div");
        linkHandle.className = "timeline-link-handle";
        linkHandle.style.left = (dateToPx(new Date(sub.targetDate)) + 5) + "px";
        linkHandle.title = "Drag to link to another subtask";

        linkHandle.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();

          const tempSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          tempSvg.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:1200;pointer-events:none;";
          const tempLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
          tempLine.setAttribute("stroke", "#e8a42a");
          tempLine.setAttribute("stroke-width", "2");
          tempLine.setAttribute("stroke-dasharray", "6 4");
          const startRect = linkHandle.getBoundingClientRect();
          const x1 = startRect.left + startRect.width / 2;
          const y1 = startRect.top + startRect.height / 2;
          tempLine.setAttribute("x1", x1);
          tempLine.setAttribute("y1", y1);
          tempLine.setAttribute("x2", x1);
          tempLine.setAttribute("y2", y1);
          tempSvg.appendChild(tempLine);
          document.body.appendChild(tempSvg);

          function onMove(ev) {
            tempLine.setAttribute("x2", ev.clientX);
            tempLine.setAttribute("y2", ev.clientY);
          }

          function onUp(ev) {
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mouseup", onUp);
            tempSvg.remove();

            const target = document.elementFromPoint(ev.clientX, ev.clientY);
            const targetRow = target ? target.closest("[data-subtask-id]") : null;
            if (targetRow && targetRow.dataset.subtaskId) {
              const toId = parseInt(targetRow.dataset.subtaskId);
              if (toId !== sub.id) {
                onCreateDependency(sub.id, toId);
              }
            }
          }

          document.addEventListener("mousemove", onMove);
          document.addEventListener("mouseup", onUp);
        });

        subGridRow.appendChild(linkHandle);
      }

      inner.appendChild(subGridRow);
      rowIdx++;
    });
  });

  // ── Dependency lines SVG overlay ──
  if (dependencies.length > 0) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("timeline-dep-svg");
    svg.setAttribute("width", totalWidth);
    svg.setAttribute("height", inner.scrollHeight || 600);
    svg.style.position = "absolute";
    svg.style.top = "0";
    svg.style.left = "0";
    svg.style.pointerEvents = "none";

    dependencies.forEach((dep) => {
      const fromPos = subtaskPositions[dep.fromSubtaskId];
      const toPos = subtaskPositions[dep.toSubtaskId];
      if (!fromPos || !toPos) return;

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const x1 = fromPos.endX;
      const y1 = fromPos.y;
      const x2 = toPos.startX;
      const y2 = toPos.y;
      const midX = (x1 + x2) / 2;
      path.setAttribute("d", `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`);
      path.setAttribute("stroke", "#6a6a68");
      path.setAttribute("stroke-width", "1.5");
      path.setAttribute("stroke-dasharray", "4 3");
      path.setAttribute("fill", "none");
      svg.appendChild(path);
    });

    inner.appendChild(svg);
  }

  // ── Context menu & inline note popup for double-click ──
  function showTimelineContextMenu(x, y, ideaId, dateStr) {
    document.querySelectorAll(".timeline-context-menu").forEach((el) => el.remove());

    const menu = document.createElement("div");
    menu.className = "timeline-context-menu";
    menu.style.left = x + "px";
    menu.style.top = y + "px";

    const noteBtn = document.createElement("button");
    noteBtn.type = "button";
    noteBtn.textContent = "Add Note";
    noteBtn.addEventListener("click", () => {
      menu.remove();
      showInlineNoteInput(x, y, ideaId, dateStr);
    });

    const formattedDate = new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const subtaskBtn = document.createElement("button");
    subtaskBtn.type = "button";
    subtaskBtn.textContent = "Add Subtask at " + formattedDate;
    subtaskBtn.addEventListener("click", () => {
      menu.remove();
      if (onCreateAtDate) onCreateAtDate(ideaId, dateStr, "subtask");
    });

    menu.appendChild(noteBtn);
    menu.appendChild(subtaskBtn);
    document.body.appendChild(menu);

    // Close on outside click
    setTimeout(() => {
      document.addEventListener("click", function handler(ev) {
        if (!menu.contains(ev.target)) {
          menu.remove();
          document.removeEventListener("click", handler);
        }
      });
    }, 0);
  }

  function showInlineNoteInput(x, y, ideaId, dateStr) {
    document.querySelectorAll(".timeline-note-popup").forEach((el) => el.remove());

    const popup = document.createElement("div");
    popup.className = "timeline-note-popup";
    popup.style.left = x + "px";
    popup.style.top = y + "px";

    const ta = document.createElement("textarea");
    ta.placeholder = "Add a note...";
    ta.rows = 2;
    popup.appendChild(ta);

    const postBtn = document.createElement("button");
    postBtn.type = "button";
    postBtn.textContent = "Post";
    postBtn.addEventListener("click", async () => {
      if (ta.value.trim() && onCreateAtDate) {
        await onCreateAtDate(ideaId, dateStr, "note", ta.value.trim());
      }
      popup.remove();
    });
    popup.appendChild(postBtn);

    document.body.appendChild(popup);
    ta.focus();

    // Close on Escape
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape") popup.remove();
    });
  }

  scroll.appendChild(inner);
  wrapper.appendChild(labels);
  wrapper.appendChild(scroll);
  container.appendChild(wrapper);

  // ── Auto-scroll to today at ~25% from left ──
  const todayPx = dateToPx(today);
  const viewportWidth = scroll.clientWidth;
  scroll.scrollLeft = Math.max(0, todayPx - viewportWidth * 0.25);
}

// ── Workflow ─────────────────────────────────────────────
// Renders ideas mapped to project-delivery phases, mirroring the
// "AI Work Flow Overview" reference. Tiles can sit above or below
// a central phase ribbon; an editable notes box sits to the right
// of each tile to capture how the tool fits into the larger process.
export function renderWorkflow(container, ideas, {
  editable = false, onCardClick, onUpdatePhases = null, onUpdateNotes = null,
}) {
  container.textContent = "";
  container.className = "workflow-view";

  if (ideas.length === 0) {
    const empty = document.createElement("div");
    empty.className = "board-empty-state";
    const msg = document.createElement("p");
    msg.textContent = "No ideas match your current filters.";
    const hint = document.createElement("p");
    hint.className = "board-empty-hint";
    hint.textContent = "Try adjusting your filters or clearing them.";
    empty.appendChild(msg); empty.appendChild(hint);
    container.appendChild(empty);
    return;
  }

  const scroll = document.createElement("div");
  scroll.className = "workflow-scroll";

  // Column definitions: an "unassigned" bucket followed by the six phases.
  const cols = [
    { key: "__unassigned__", label: "Unassigned", color: "#3a3a38" },
    ...PHASE_ORDER.map((k) => ({ key: k, label: PHASE_LABELS[k], color: PHASE_COLORS[k] })),
  ];

  // Pre-bucket ideas per column so we can alternate above/below by index.
  const buckets = {};
  cols.forEach((c) => { buckets[c.key] = []; });
  ideas.forEach((idea) => {
    const phases = idea.processPhases || [];
    if (!phases.length) buckets["__unassigned__"].push(idea);
    else phases.forEach((p) => { if (buckets[p]) buckets[p].push(idea); });
  });

  cols.forEach((col) => {
    const colEl = document.createElement("section");
    colEl.className = "workflow-col";
    colEl.dataset.phase = col.key;

    const top = document.createElement("div");
    top.className = "workflow-col-top";
    const bottom = document.createElement("div");
    bottom.className = "workflow-col-bottom";

    const ribbon = document.createElement("div");
    ribbon.className = "workflow-ribbon-segment";
    ribbon.style.backgroundColor = col.color;
    if (col.key === "__unassigned__") ribbon.classList.add("workflow-ribbon-unassigned");
    const ribbonLabel = document.createElement("span");
    ribbonLabel.textContent = col.label;
    const ribbonCount = document.createElement("span");
    ribbonCount.className = "workflow-ribbon-count";
    ribbonCount.textContent = String(buckets[col.key].length);
    ribbon.appendChild(ribbonLabel);
    ribbon.appendChild(ribbonCount);

    buckets[col.key].forEach((idea, i) => {
      const tile = buildWorkflowTile(idea, col.key, {
        editable, onCardClick, onUpdatePhases, onUpdateNotes,
      });
      // Alternate placement: even indices above the ribbon, odd indices below.
      (i % 2 === 0 ? top : bottom).appendChild(tile);
    });

    if (editable && onUpdatePhases && col.key !== "__unassigned__") {
      // Whole column is a drop target — drop adds this phase to the dragged idea.
      const acceptDrag = (e) => {
        if (!container._draggingId) return;
        e.preventDefault();
        colEl.classList.add("workflow-col-drop");
      };
      colEl.addEventListener("dragover", acceptDrag);
      colEl.addEventListener("dragenter", acceptDrag);
      colEl.addEventListener("dragleave", (e) => {
        if (e.target === colEl) colEl.classList.remove("workflow-col-drop");
      });
      colEl.addEventListener("drop", (e) => {
        e.preventDefault();
        colEl.classList.remove("workflow-col-drop");
        const id = container._draggingId;
        if (!id) return;
        const idea = ideas.find((x) => x.id === id);
        if (!idea) return;
        const current = idea.processPhases || [];
        if (current.includes(col.key)) return;
        onUpdatePhases(id, [...current, col.key]);
      });
    }

    colEl.appendChild(top);
    colEl.appendChild(ribbon);
    colEl.appendChild(bottom);
    scroll.appendChild(colEl);
  });

  container.appendChild(scroll);
}

function buildWorkflowTile(idea, columnKey, {
  editable, onCardClick, onUpdatePhases, onUpdateNotes,
}) {
  const tile = document.createElement("div");
  tile.className = "workflow-tile";
  tile.dataset.ideaId = idea.id;

  const card = document.createElement("div");
  card.className = "workflow-tile-card";
  card.style.borderLeftColor = STATUS_COLORS[idea.status] || "#6a6a68";

  const titleRow = document.createElement("div");
  titleRow.className = "workflow-tile-title-row";
  const title = document.createElement("span");
  title.className = "workflow-tile-title";
  title.textContent = idea.title || "Untitled";
  titleRow.appendChild(title);

  // × removes this idea from the current phase (only inside a real phase column).
  if (editable && onUpdatePhases && columnKey !== "__unassigned__") {
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "workflow-tile-remove";
    removeBtn.title = "Remove from this phase";
    removeBtn.textContent = "\u00d7";
    removeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const next = (idea.processPhases || []).filter((p) => p !== columnKey);
      onUpdatePhases(idea.id, next);
    });
    titleRow.appendChild(removeBtn);
  }
  card.appendChild(titleRow);

  const meta = document.createElement("div");
  meta.className = "workflow-tile-meta";
  const statusPill = document.createElement("span");
  statusPill.className = "workflow-tile-status";
  statusPill.textContent = STATUS_LABELS[idea.status] || idea.status;
  statusPill.style.color = STATUS_COLORS[idea.status] || "#6a6a68";
  statusPill.style.borderColor = STATUS_COLORS[idea.status] || "#6a6a68";
  meta.appendChild(statusPill);
  if (idea.category) {
    const cat = document.createElement("span");
    cat.className = "workflow-tile-cat";
    cat.textContent = idea.category;
    meta.appendChild(cat);
  }
  card.appendChild(meta);

  card.addEventListener("click", () => { if (onCardClick) onCardClick(idea); });

  if (editable && onUpdatePhases) {
    card.draggable = true;
    card.addEventListener("dragstart", (e) => {
      const root = tile.closest(".workflow-view");
      if (root) root._draggingId = idea.id;
      tile.classList.add("workflow-tile-dragging");
      // Some browsers require setData for drag to fire.
      try { e.dataTransfer.setData("text/plain", String(idea.id)); } catch {}
    });
    card.addEventListener("dragend", () => {
      const root = tile.closest(".workflow-view");
      if (root) root._draggingId = null;
      tile.classList.remove("workflow-tile-dragging");
    });
  }

  // Notes panel to the right of each tile.
  const notes = document.createElement("div");
  notes.className = "workflow-tile-notes";
  if (editable && onUpdateNotes) {
    const ta = document.createElement("textarea");
    ta.className = "workflow-tile-notes-input";
    ta.placeholder = "How does this fit into the larger process?";
    ta.value = idea.processNotes || "";
    ta.rows = 4;
    let lastSaved = ta.value;
    ta.addEventListener("blur", () => {
      const v = ta.value.trim();
      if (v === (lastSaved || "").trim()) return;
      lastSaved = v;
      onUpdateNotes(idea.id, v);
    });
    notes.appendChild(ta);
  } else {
    const p = document.createElement("p");
    p.className = "workflow-tile-notes-text";
    p.textContent = idea.processNotes || "—";
    if (!idea.processNotes) p.classList.add("workflow-tile-notes-empty");
    notes.appendChild(p);
  }

  tile.appendChild(card);
  tile.appendChild(notes);
  return tile;
}

// ── Progress view ─────────────────────────────────────────
export function renderProgress(container, ideas, { onCardClick } = {}) {
  container.textContent = "";
  container.className = "progress-container";

  const closed = ideas.filter((i) => i.status === "completed" || i.status === "abandoned");
  const active = ideas.filter((i) => i.status !== "completed" && i.status !== "abandoned");
  const atRisk = active.filter((i) => { const h = effectiveHealth(i); return h === "red" || h === "amber"; });
  const onTrack = active.filter((i) => effectiveHealth(i) === "green");

  const sections = [
    { label: "Needs attention", list: atRisk, emptyMsg: "Nothing needs attention." },
    { label: "On track", list: onTrack, emptyMsg: "No active ideas on track." },
    { label: "Closed", list: closed, emptyMsg: "No closed ideas." },
  ];

  sections.forEach(({ label, list, emptyMsg }) => {
    const sec = document.createElement("div");
    sec.className = "progress-section";

    const hdr = document.createElement("div");
    hdr.className = "progress-section-header";
    hdr.textContent = `${label} (${list.length})`;
    sec.appendChild(hdr);

    if (list.length === 0) {
      const empty = document.createElement("div");
      empty.className = "progress-empty";
      empty.textContent = emptyMsg;
      sec.appendChild(empty);
    } else {
      list.forEach((idea) => {
        const row = document.createElement("div");
        row.className = "progress-row";
        if (onCardClick) row.style.cursor = "pointer";

        const dot = document.createElement("span");
        dot.className = "health-dot";
        dot.dataset.health = effectiveHealth(idea);
        row.appendChild(dot);

        const info = document.createElement("div");
        info.className = "progress-row-info";

        const titleEl = document.createElement("span");
        titleEl.className = "progress-row-title";
        titleEl.textContent = idea.title || "Untitled";
        info.appendChild(titleEl);

        const meta = document.createElement("span");
        meta.className = "progress-row-meta";
        const parts = [STATUS_LABELS[idea.status] || idea.status];
        if (idea.targetDate) parts.push("due " + formatDate(idea.targetDate));
        meta.textContent = parts.join("  ·  ");
        info.appendChild(meta);

        row.appendChild(info);

        const stage = STATUS_TO_STAGE[idea.status] || "pipeline";
        const stageBar = document.createElement("div");
        stageBar.className = "stage-bar";
        STAGE_ORDER.forEach((s) => {
          const seg = document.createElement("span");
          seg.className = "stage-bar-segment" + (STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf(s) ? " active" : "");
          stageBar.appendChild(seg);
        });
        row.appendChild(stageBar);

        if (onCardClick) row.addEventListener("click", () => onCardClick(idea));
        sec.appendChild(row);
      });
    }

    container.appendChild(sec);
  });
}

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
  editable = false, onSave = null, onDelete = null, milestones = [], allTags = [], loading = false,
  subtasks = [], onCreateSubtask = null, onDeleteSubtask = null,
  notes = [], onCreateNote = null,
}) {
  closeLightbox();

  const backdrop = document.createElement("div");
  backdrop.className = "lightbox-backdrop";
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeLightbox(); });

  const panel = document.createElement("div");
  panel.className = "lightbox-panel";

  // Close button
  const closeBtn = document.createElement("button");
  closeBtn.type = "button"; closeBtn.className = "lightbox-close"; closeBtn.textContent = "\u00d7";
  closeBtn.addEventListener("click", closeLightbox);
  panel.appendChild(closeBtn);

  // Save button in header (wired up in edit form section)
  let headerSaveBtn = null;
  if (editable && onSave) {
    headerSaveBtn = document.createElement("button");
    headerSaveBtn.type = "button";
    headerSaveBtn.className = "lightbox-save-header";
    headerSaveBtn.textContent = "Save Changes";
    panel.appendChild(headerSaveBtn);
  }

  const whiteboardBtn = document.createElement("a");
  whiteboardBtn.href = `${API_BASE}/whiteboard/${idea.id}`;
  whiteboardBtn.style.cssText = "position:absolute;top:16px;left:30px;display:inline-flex;align-items:center;gap:4px;padding:5px 11px;font-size:11px;font-family:var(--font-mono);font-weight:500;letter-spacing:.06em;text-transform:uppercase;border:1px solid #3a5a3a;border-radius:6px;color:#8ec08e;background:transparent;text-decoration:none;cursor:pointer;white-space:nowrap;z-index:1;";
  whiteboardBtn.textContent = "Open Whiteboard \u2197";
  panel.appendChild(whiteboardBtn);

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

  if (loading) {
    const loadingEl = document.createElement("div");
    loadingEl.className = "lightbox-loading";
    loadingEl.textContent = "Loading details...";
    panel.appendChild(loadingEl);
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    function onKey(e) { if (e.key === "Escape") closeLightbox(); }
    document.addEventListener("keydown", onKey);
    backdrop._onKeydown = onKey;
    document.body.classList.add("lightbox-open");
    return;
  }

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
    // isActual toggle/label
    if (editable && onSave) {
      const actualLabel = document.createElement("label");
      actualLabel.className = "lightbox-actual-toggle";
      const actualCb = document.createElement("input");
      actualCb.type = "checkbox";
      actualCb.checked = !!idea.isActual;
      actualCb.addEventListener("change", () => {
        onSave(idea.id, { isActual: actualCb.checked });
      });
      actualLabel.appendChild(actualCb);
      actualLabel.appendChild(document.createTextNode("Actual"));
      row.appendChild(actualLabel);
    } else {
      const actualTag = document.createElement("span");
      actualTag.className = "lightbox-meta-value";
      actualTag.textContent = idea.isActual ? "Confirmed" : "Projected";
      row.appendChild(actualTag);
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

  // Subtasks
  if (editable && onCreateSubtask && onDeleteSubtask) {
    const subSec = document.createElement("div");
    subSec.className = "lightbox-section";
    const subH = document.createElement("h4"); subH.textContent = "Subtasks";
    subSec.appendChild(subH);

    const subList = document.createElement("div");
    subList.className = "lightbox-subtasks-list";
    (subtasks || []).forEach((sub) => {
      const item = document.createElement("div");
      item.className = "lightbox-subtask-item";

      const subTitle = document.createElement("span");
      subTitle.className = "lightbox-subtask-title";
      subTitle.textContent = sub.title;

      const subDates = document.createElement("span");
      subDates.className = "lightbox-subtask-dates";
      const dateParts = [];
      if (sub.startDate) dateParts.push(formatDate(sub.startDate));
      if (sub.targetDate) dateParts.push(formatDate(sub.targetDate));
      subDates.textContent = dateParts.join(" \u2192 ");

      const subActual = document.createElement("span");
      subActual.className = "lightbox-meta-value";
      subActual.textContent = sub.isActual ? "Confirmed" : "Projected";
      subActual.style.fontSize = "10px";

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "lightbox-subtask-delete";
      delBtn.textContent = "\u00d7";
      delBtn.addEventListener("click", async () => {
        await onDeleteSubtask(sub.id);
      });

      item.appendChild(subTitle);
      item.appendChild(subDates);
      item.appendChild(subActual);
      item.appendChild(delBtn);
      subList.appendChild(item);
    });
    if ((subtasks || []).length === 0) {
      const empty = document.createElement("span");
      empty.className = "lightbox-meta-value";
      empty.textContent = "No subtasks yet";
      subList.appendChild(empty);
    }
    subSec.appendChild(subList);

    // Add subtask form
    const addForm = document.createElement("div");
    addForm.className = "lightbox-add-subtask";

    // Row 1: Title
    const titleLbl = document.createElement("label");
    titleLbl.textContent = "Title";
    titleLbl.className = "lightbox-add-subtask-full";
    const titleInp = document.createElement("input");
    titleInp.type = "text";
    titleInp.placeholder = "Subtask title";
    titleLbl.appendChild(titleInp);
    addForm.appendChild(titleLbl);

    // Row 2: Actual toggle
    const actualLbl = document.createElement("label");
    actualLbl.className = "lightbox-actual-toggle lightbox-add-subtask-full";
    const actualCb = document.createElement("input");
    actualCb.type = "checkbox";
    actualLbl.appendChild(actualCb);
    actualLbl.appendChild(document.createTextNode(" Actual (confirmed dates)"));
    addForm.appendChild(actualLbl);

    // Row 3: Dates + button
    const startLbl = document.createElement("label");
    startLbl.textContent = "Start";
    const startInp = document.createElement("input");
    startInp.type = "date";
    startLbl.appendChild(startInp);
    addForm.appendChild(startLbl);

    const targetLbl = document.createElement("label");
    targetLbl.textContent = "Target";
    const targetInp = document.createElement("input");
    targetInp.type = "date";
    targetLbl.appendChild(targetInp);
    addForm.appendChild(targetLbl);

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.textContent = "Add";
    addBtn.addEventListener("click", async () => {
      const t = titleInp.value.trim();
      if (!t) return;
      await onCreateSubtask(idea.id, {
        title: t,
        startDate: startInp.value || null,
        targetDate: targetInp.value || null,
        isActual: actualCb.checked,
      });
    });
    addForm.appendChild(addBtn);
    subSec.appendChild(addForm);
    panel.appendChild(subSec);
  }

  // Notes
  {
    const noteSec = document.createElement("div");
    noteSec.className = "lightbox-section";
    const noteH = document.createElement("h4"); noteH.textContent = "Notes";
    noteSec.appendChild(noteH);

    const noteList = document.createElement("div");
    noteList.className = "lightbox-notes-list";
    (notes || []).forEach((n) => {
      const entry = document.createElement("div");
      entry.className = "lightbox-note-entry";
      const noteMeta = document.createElement("div");
      noteMeta.className = "lightbox-note-meta";
      const author = document.createElement("span");
      author.className = "lightbox-note-author";
      author.textContent = n.authorEmail || "Unknown";
      const date = document.createElement("span");
      date.className = "lightbox-note-date";
      date.textContent = formatDateTime(n.createdAt);
      noteMeta.appendChild(author);
      noteMeta.appendChild(date);
      const content = document.createElement("p");
      content.className = "lightbox-note-content";
      content.textContent = n.content;
      entry.appendChild(noteMeta);
      entry.appendChild(content);
      if (editable) {
        const controls = document.createElement("div");
        controls.className = "lightbox-note-controls";

        const dateInput = document.createElement("input");
        dateInput.type = "date";
        dateInput.value = n.pinnedDate || "";
        dateInput.className = "lightbox-note-date-input";
        dateInput.addEventListener("change", async () => {
          await fetch(API_BASE + "/api/notes/" + n.id, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pinnedDate: dateInput.value }),
          });
        });
        controls.appendChild(dateInput);

        const spacer = document.createElement("span");
        spacer.style.flex = "1";
        controls.appendChild(spacer);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.style.cssText = "display:inline-flex;align-items:center;width:auto;margin:0;padding:3px 9px;font-size:10px;font-family:var(--font-mono);letter-spacing:.05em;text-transform:uppercase;background:transparent;border:1px solid #5a3030;border-radius:4px;color:#c05050;cursor:pointer;";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", async () => {
          const res = await fetch(API_BASE + "/api/notes/" + n.id, { method: "DELETE" });
          if (res.ok) entry.remove();
        });
        controls.appendChild(delBtn);

        entry.appendChild(controls);
      }
      noteList.appendChild(entry);
    });
    if (!(notes || []).length) {
      const empty = document.createElement("span");
      empty.className = "lightbox-meta-value";
      empty.textContent = "No notes yet";
      noteList.appendChild(empty);
    }
    noteSec.appendChild(noteList);

    if (editable && onCreateNote) {
      const noteForm = document.createElement("div");
      noteForm.className = "lightbox-note-form";
      const ta = document.createElement("textarea");
      ta.placeholder = "Add a note...";
      ta.rows = 2;
      noteForm.appendChild(ta);
      const postBtn = document.createElement("button");
      postBtn.type = "button";
      postBtn.className = "mini-button";
      postBtn.textContent = "Post";
      postBtn.addEventListener("click", async () => {
        const text = ta.value.trim();
        if (!text) return;
        postBtn.disabled = true;
        postBtn.textContent = "Posting...";
        await onCreateNote(idea.id, text);
      });
      noteForm.appendChild(postBtn);
      noteSec.appendChild(noteForm);
    }
    panel.appendChild(noteSec);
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

  // Metrics & Visibility (admin only)
  if (editable && onSave) {
    const metricSec = document.createElement("div");
    metricSec.className = "lightbox-section";
    const metricH = document.createElement("h4"); metricH.textContent = "Metrics & Visibility";
    metricSec.appendChild(metricH);

    const metricGrid = document.createElement("div");
    metricGrid.className = "lightbox-metric-grid";

    function metricField(labelText, fieldKey, currentVal, hint) {
      const lbl = document.createElement("label");
      lbl.className = "lightbox-metric-label";
      const span = document.createElement("span"); span.textContent = labelText;
      lbl.appendChild(span);
      const inp = document.createElement("input");
      inp.type = "number"; inp.min = "0"; inp.step = "0.01";
      inp.className = "lightbox-metric-input";
      inp.value = currentVal != null ? currentVal : "";
      inp.placeholder = hint || "";
      inp.addEventListener("blur", () => {
        const v = inp.value.trim() === "" ? null : parseFloat(inp.value);
        if (inp.value.trim() !== "" && isNaN(v)) return;
        onSave(idea.id, { [fieldKey]: v });
      });
      lbl.appendChild(inp);
      return lbl;
    }

    metricGrid.appendChild(metricField("Est. Hours", "estimatedHours", idea.estimatedHours, "hours"));
    metricGrid.appendChild(metricField("Hours Saved", "hoursSaved", idea.hoursSaved, "hours"));
    metricGrid.appendChild(metricField("Money Saved ($)", "moneySaved", idea.moneySaved, "leave blank to auto-compute"));

    const pinLabel = document.createElement("label");
    pinLabel.className = "lightbox-metric-label lightbox-metric-pin";
    const pinCb = document.createElement("input"); pinCb.type = "checkbox"; pinCb.checked = !!idea.isPinned;
    pinCb.addEventListener("change", () => onSave(idea.id, { isPinned: pinCb.checked }));
    const pinSpan = document.createElement("span"); pinSpan.textContent = "📌 Pin to Top 3";
    pinLabel.appendChild(pinCb); pinLabel.appendChild(pinSpan);
    metricGrid.appendChild(pinLabel);

    metricSec.appendChild(metricGrid);
    panel.appendChild(metricSec);
  }

  // Edit form (admin only)
  if (editable && onSave) {
    const editSec = document.createElement("div");
    editSec.className = "lightbox-edit-section";
    const editH = document.createElement("h4"); editH.textContent = "Edit";
    editSec.appendChild(editH);
    const form = document.createElement("form");
    form.className = "lightbox-edit-form";

    const gridFields = document.createElement("div");
    gridFields.className = "lightbox-edit-grid";

    function field(container, labelText, name, type, value, options) {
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
      container.appendChild(lbl);
    }

    field(gridFields, "Title", "title", "text", idea.title);
    field(gridFields, "Status", "status", "select", idea.status, STATUS_ORDER.map((s) => ({ value: s, label: STATUS_LABELS[s] })));
    field(gridFields, "Health (RAG)", "health", "select", idea.health || "auto", [
      { value: "auto", label: "Auto" },
      { value: "green", label: "Green" },
      { value: "amber", label: "Amber" },
      { value: "red", label: "Red" },
    ]);
    field(gridFields, "Priority", "priority", "select", idea.priority, ["Critical", "High", "Medium", "Low"]);
    field(gridFields, "Effort", "effort", "select", idea.effort, ["Low", "Medium", "High", "Unknown"]);
    field(gridFields, "Category", "category", "text", idea.category);
    field(gridFields, "Submitter Name", "submitterName", "text", idea.submitterName);
    field(gridFields, "Submitter Email", "submitterEmail", "text", idea.submitterEmail);
    field(gridFields, "Department", "department", "text", idea.department);
    field(gridFields, "Assignee Email", "assigneeEmail", "text", idea.assigneeEmail);
    field(gridFields, "Start Date", "startDate", "date", idea.startDate);
    field(gridFields, "Target Date", "targetDate", "date", idea.targetDate);
    field(gridFields, "Tags (comma separated)", "tags", "text", (idea.tags || []).join(", "));
    form.appendChild(gridFields);

    // Process phases — multi-select via checkboxes; lives in the Workflow view but editable everywhere.
    const phaseLbl = document.createElement("label");
    phaseLbl.className = "lightbox-phase-label";
    phaseLbl.textContent = "Workflow Phases";
    const phaseWrap = document.createElement("div");
    phaseWrap.className = "lightbox-phase-checkboxes";
    const currentPhases = new Set(idea.processPhases || []);
    PHASE_ORDER.forEach((p) => {
      const opt = document.createElement("label");
      opt.className = "lightbox-phase-option";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.name = "phase_" + p;
      cb.value = p;
      cb.checked = currentPhases.has(p);
      opt.appendChild(cb);
      const swatch = document.createElement("span");
      swatch.className = "lightbox-phase-swatch";
      swatch.style.backgroundColor = PHASE_COLORS[p];
      opt.appendChild(swatch);
      const txt = document.createElement("span");
      txt.textContent = PHASE_LABELS[p];
      opt.appendChild(txt);
      phaseWrap.appendChild(opt);
    });
    phaseLbl.appendChild(phaseWrap);
    form.appendChild(phaseLbl);

    // Full-width textareas below the grid
    field(form, "Summary", "summary", "textarea", idea.summary);
    field(form, "Details", "details", "textarea", idea.details);
    field(form, "Impact", "impact", "textarea", idea.impact);
    field(form, "Workflow Notes (how it fits into the larger process)", "processNotes", "textarea", idea.processNotes);

    // Wire header save button to submit the form
    if (headerSaveBtn) {
      headerSaveBtn.addEventListener("click", () => {
        form.requestSubmit();
      });
    }
    const saveStatus = document.createElement("p"); saveStatus.className = "form-status";
    form.appendChild(saveStatus);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      saveStatus.textContent = "Saving...";
      const tags = form.elements.tags.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
      const processPhases = PHASE_ORDER.filter((p) => {
        const el = form.elements["phase_" + p];
        return el && el.checked;
      });
      const payload = {
        title: form.elements.title.value, status: form.elements.status.value,
        health: form.elements.health.value,
        priority: form.elements.priority.value, effort: form.elements.effort.value,
        category: form.elements.category.value, submitterName: form.elements.submitterName.value,
        submitterEmail: form.elements.submitterEmail.value, department: form.elements.department.value,
        assigneeEmail: form.elements.assigneeEmail.value, startDate: form.elements.startDate.value,
        targetDate: form.elements.targetDate.value, summary: form.elements.summary.value,
        details: form.elements.details.value, impact: form.elements.impact.value, tags,
        processPhases, processNotes: form.elements.processNotes.value,
      };
      const ok = await onSave(idea.id, payload);
      if (ok) { saveStatus.textContent = "Saved."; setTimeout(closeLightbox, 400); }
      else { saveStatus.textContent = "Save failed."; }
    });

    editSec.appendChild(form);

    // Delete button
    if (onDelete) {
      const deleteSep = document.createElement("div");
      deleteSep.className = "lightbox-delete-section";
      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "lightbox-delete-btn";
      deleteBtn.textContent = "Delete this idea";
      deleteBtn.addEventListener("click", async () => {
        if (!confirm("Permanently delete \"" + (idea.title || "Untitled idea") + "\"? This cannot be undone.")) return;
        deleteBtn.textContent = "Deleting...";
        deleteBtn.disabled = true;
        const ok = await onDelete(idea.id);
        if (ok) {
          closeLightbox();
        } else {
          deleteBtn.textContent = "Delete failed — try again";
          deleteBtn.disabled = false;
        }
      });
      deleteSep.appendChild(deleteBtn);
      editSec.appendChild(deleteSep);
    }

    panel.appendChild(editSec);
  }

  backdrop.appendChild(panel);
  document.body.appendChild(backdrop);
  function onKey(e) { if (e.key === "Escape") closeLightbox(); }
  document.addEventListener("keydown", onKey);
  backdrop._onKeydown = onKey;
  document.body.classList.add("lightbox-open");
}

// ── Executive Dashboard ───────────────────────────────────

const PRIORITY_RANK_EXEC = { critical: 1, high: 2, medium: 3, low: 4 };
const ACTIVE_POOL = new Set(["in_progress", "in_testing", "planned"]);

function _fmt_currency(val) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(val);
}

function _exec_rank(idea) {
  return [
    idea.isPinned ? 0 : 1,
    PRIORITY_RANK_EXEC[normalize(idea.priority)] || 9,
    -(idea.voteCount || 0),
  ];
}

function _compare_exec(a, b) {
  const ra = _exec_rank(a), rb = _exec_rank(b);
  for (let i = 0; i < ra.length; i++) { if (ra[i] !== rb[i]) return ra[i] - rb[i]; }
  return 0;
}

function _kpi_card(value, label, color) {
  const card = document.createElement("div");
  card.className = "exec-kpi-card";
  const num = document.createElement("span");
  num.className = "exec-kpi-value";
  if (color) num.style.color = color;
  num.textContent = value;
  const lbl = document.createElement("span");
  lbl.className = "exec-kpi-label";
  lbl.textContent = label;
  card.appendChild(num);
  card.appendChild(lbl);
  return card;
}

function _section_header(text) {
  const hdr = document.createElement("div");
  hdr.className = "exec-section-header";
  hdr.textContent = text;
  return hdr;
}

export function renderExecutive(container, ideas, { onCardClick, onVote, hourlyRate = 150, feedNotes = [] } = {}) {
  container.textContent = "";
  container.className = "exec-container";

  // ── KPI Row ──
  const nonClosed = ideas.filter((i) => i.status !== "abandoned");
  const active = ideas.filter((i) => ACTIVE_POOL.has(i.status));
  const completed = ideas.filter((i) => i.status === "completed");
  const kpiPool = [...active, ...completed];

  let totalHours = 0, totalMoney = 0;
  kpiPool.forEach((i) => {
    totalHours += (i.hoursSaved || 0);
    totalMoney += (i.moneySaved != null ? i.moneySaved : (i.estimatedHours || 0) * hourlyRate);
  });

  const kpiRow = document.createElement("div");
  kpiRow.className = "exec-kpi-row";
  kpiRow.appendChild(_kpi_card(nonClosed.length, "Total Ideas"));
  kpiRow.appendChild(_kpi_card(active.length, "Active"));
  kpiRow.appendChild(_kpi_card(completed.length, "Completed", "var(--green)"));
  kpiRow.appendChild(_kpi_card(
    totalHours > 0 ? totalHours.toLocaleString("en-US", { maximumFractionDigits: 0 }) + " hrs" : "—",
    "Hours Saved",
  ));
  kpiRow.appendChild(_kpi_card(
    totalMoney > 0 ? _fmt_currency(totalMoney) : "—",
    "Est. Money Saved",
  ));
  container.appendChild(kpiRow);

  // ── Top 3 ──
  const top3Pool = ideas.filter((i) => ACTIVE_POOL.has(i.status));
  const top3 = [...top3Pool].sort(_compare_exec).slice(0, 3);

  const top3Sec = document.createElement("div");
  top3Sec.className = "exec-section";
  top3Sec.appendChild(_section_header("Top Ideas"));

  const top3Grid = document.createElement("div");
  top3Grid.className = "exec-top3-grid";

  if (top3.length === 0) {
    const empty = document.createElement("p");
    empty.className = "exec-empty";
    empty.textContent = "No active ideas yet.";
    top3Grid.appendChild(empty);
  } else {
    top3.forEach((idea, idx) => {
      const card = document.createElement("div");
      card.className = "exec-idea-card";
      if (idea.isPinned) card.classList.add("exec-idea-pinned");

      const badge = document.createElement("div");
      badge.className = "exec-rank-badge";
      badge.textContent = "#" + (idx + 1);
      if (idea.isPinned) {
        const pin = document.createElement("span");
        pin.className = "exec-pin-icon";
        pin.textContent = "📌";
        badge.appendChild(pin);
      }
      card.appendChild(badge);

      const titleEl = document.createElement("h3");
      titleEl.className = "exec-idea-title";
      titleEl.textContent = idea.title || "Untitled";
      if (onCardClick) {
        titleEl.style.cursor = "pointer";
        titleEl.addEventListener("click", () => onCardClick(idea));
      }
      card.appendChild(titleEl);

      if (idea.summary) {
        const sumEl = document.createElement("p");
        sumEl.className = "exec-idea-summary";
        sumEl.textContent = idea.summary;
        card.appendChild(sumEl);
      }

      const meta = document.createElement("div");
      meta.className = "exec-idea-meta";

      const pri = document.createElement("span");
      pri.className = "priority-pill";
      pri.textContent = idea.priority || "Medium";
      pri.dataset.priority = normalize(idea.priority || "medium");
      meta.appendChild(pri);

      const statusPill = document.createElement("span");
      statusPill.className = "exec-status-pill";
      statusPill.textContent = STATUS_LABELS[idea.status] || idea.status;
      meta.appendChild(statusPill);

      if (idea.assigneeEmail) {
        const assignee = document.createElement("span");
        assignee.className = "exec-assignee-chip";
        assignee.textContent = idea.assigneeEmail.split("@")[0];
        assignee.title = idea.assigneeEmail;
        meta.appendChild(assignee);
      }

      const voteWrap = document.createElement("span");
      voteWrap.className = "vote-btn" + (idea.userHasVoted ? " vote-btn-active" : "");
      voteWrap.dataset.voted = idea.userHasVoted ? "true" : "false";
      if (onVote) {
        voteWrap.style.cursor = "pointer";
        voteWrap.addEventListener("click", async () => {
          const result = await onVote(idea.id);
          if (result) {
            idea.voteCount = result.voteCount;
            idea.userHasVoted = result.userHasVoted;
            voteWrap.textContent = "▲ " + result.voteCount;
            voteWrap.dataset.voted = result.userHasVoted ? "true" : "false";
            voteWrap.className = "vote-btn" + (result.userHasVoted ? " vote-btn-active" : "");
          }
        });
      }
      voteWrap.textContent = "▲ " + (idea.voteCount || 0);
      meta.appendChild(voteWrap);

      card.appendChild(meta);
      top3Grid.appendChild(card);
    });
  }

  top3Sec.appendChild(top3Grid);
  container.appendChild(top3Sec);

  // ── People ──
  const peopleSec = document.createElement("div");
  peopleSec.className = "exec-section";

  const peopleHeader = document.createElement("div");
  peopleHeader.className = "exec-section-header-row";
  const peopleTitle = _section_header("People");
  peopleHeader.appendChild(peopleTitle);

  const tabBar = document.createElement("div");
  tabBar.className = "exec-people-tabs";
  const btnPerson = document.createElement("button");
  btnPerson.type = "button"; btnPerson.className = "exec-people-tab exec-people-tab-active"; btnPerson.textContent = "By Person";
  const btnIdea = document.createElement("button");
  btnIdea.type = "button"; btnIdea.className = "exec-people-tab"; btnIdea.textContent = "By Idea";
  tabBar.appendChild(btnPerson); tabBar.appendChild(btnIdea);
  peopleHeader.appendChild(tabBar);
  peopleSec.appendChild(peopleHeader);

  // By Person view
  const byPersonView = document.createElement("div");
  byPersonView.className = "exec-people-view";
  const grouped = {};
  ideas.forEach((idea) => {
    if (!ACTIVE_POOL.has(idea.status)) return;
    const key = idea.assigneeEmail || "__unassigned__";
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(idea);
  });
  const sortedKeys = Object.keys(grouped).sort((a, b) => {
    if (a === "__unassigned__") return 1;
    if (b === "__unassigned__") return -1;
    return a.localeCompare(b);
  });
  if (sortedKeys.length === 0) {
    const empty = document.createElement("p"); empty.className = "exec-empty"; empty.textContent = "No assigned active ideas.";
    byPersonView.appendChild(empty);
  } else {
    sortedKeys.forEach((key) => {
      const group = document.createElement("div");
      group.className = "exec-person-group";
      const personHdr = document.createElement("div");
      personHdr.className = "exec-person-name";
      personHdr.textContent = key === "__unassigned__" ? "Unassigned" : key;
      const count = document.createElement("span");
      count.className = "exec-person-count";
      count.textContent = grouped[key].length + " idea" + (grouped[key].length !== 1 ? "s" : "");
      personHdr.appendChild(count);
      group.appendChild(personHdr);
      grouped[key].forEach((idea) => {
        const row = document.createElement("div");
        row.className = "exec-person-idea-row";
        const dot = document.createElement("span");
        dot.className = "health-dot";
        dot.dataset.health = effectiveHealth(idea);
        row.appendChild(dot);
        const info = document.createElement("span");
        info.className = "exec-person-idea-title";
        info.textContent = idea.title || "Untitled";
        if (onCardClick) { info.style.cursor = "pointer"; info.addEventListener("click", () => onCardClick(idea)); }
        row.appendChild(info);
        const statusTag = document.createElement("span");
        statusTag.className = "exec-status-pill";
        statusTag.textContent = STATUS_LABELS[idea.status] || idea.status;
        row.appendChild(statusTag);
        group.appendChild(row);
      });
      byPersonView.appendChild(group);
    });
  }
  peopleSec.appendChild(byPersonView);

  // By Idea view
  const byIdeaView = document.createElement("div");
  byIdeaView.className = "exec-people-view";
  byIdeaView.style.display = "none";
  const assignedIdeas = ideas.filter((i) => ACTIVE_POOL.has(i.status));
  if (assignedIdeas.length === 0) {
    const empty = document.createElement("p"); empty.className = "exec-empty"; empty.textContent = "No active ideas.";
    byIdeaView.appendChild(empty);
  } else {
    assignedIdeas.forEach((idea) => {
      const row = document.createElement("div");
      row.className = "exec-by-idea-row";
      const titleEl = document.createElement("span");
      titleEl.className = "exec-by-idea-title";
      titleEl.textContent = idea.title || "Untitled";
      if (onCardClick) { titleEl.style.cursor = "pointer"; titleEl.addEventListener("click", () => onCardClick(idea)); }
      row.appendChild(titleEl);
      const assigneeEl = document.createElement("span");
      assigneeEl.className = "exec-by-idea-assignee";
      assigneeEl.textContent = idea.assigneeEmail ? idea.assigneeEmail.split("@")[0] : "—";
      if (idea.assigneeEmail) assigneeEl.title = idea.assigneeEmail;
      row.appendChild(assigneeEl);
      const statusEl = document.createElement("span");
      statusEl.className = "exec-status-pill";
      statusEl.textContent = STATUS_LABELS[idea.status] || idea.status;
      row.appendChild(statusEl);
      const priEl = document.createElement("span");
      priEl.className = "priority-pill";
      priEl.textContent = idea.priority || "Medium";
      priEl.dataset.priority = normalize(idea.priority || "medium");
      row.appendChild(priEl);
      byIdeaView.appendChild(row);
    });
  }
  peopleSec.appendChild(byIdeaView);

  // Tab switching
  btnPerson.addEventListener("click", () => {
    btnPerson.classList.add("exec-people-tab-active");
    btnIdea.classList.remove("exec-people-tab-active");
    byPersonView.style.display = "";
    byIdeaView.style.display = "none";
  });
  btnIdea.addEventListener("click", () => {
    btnIdea.classList.add("exec-people-tab-active");
    btnPerson.classList.remove("exec-people-tab-active");
    byPersonView.style.display = "none";
    byIdeaView.style.display = "";
  });

  container.appendChild(peopleSec);

  // ── Action Needed ──
  const HEALTH_RANK = { red: 0, amber: 1, green: 2 };
  const PRIORITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };

  const actionIdeas = ideas
    .filter((i) => ACTIVE_POOL.has(i.status))
    .sort((a, b) => {
      const ha = HEALTH_RANK[effectiveHealth(a)] ?? 2;
      const hb = HEALTH_RANK[effectiveHealth(b)] ?? 2;
      if (ha !== hb) return ha - hb;
      const pa = PRIORITY_RANK[normalize(a.priority)] ?? 9;
      const pb = PRIORITY_RANK[normalize(b.priority)] ?? 9;
      return pa - pb;
    });

  const actionSec = document.createElement("div");
  actionSec.className = "exec-section";
  actionSec.appendChild(_section_header("Action Needed"));

  if (actionIdeas.length === 0) {
    const empty = document.createElement("p");
    empty.className = "exec-empty";
    empty.textContent = "No active ideas.";
    actionSec.appendChild(empty);
  } else {
    const table = document.createElement("div");
    table.className = "exec-action-table";

    const thead = document.createElement("div");
    thead.className = "exec-action-thead";
    ["Idea", "Urgency", "Est. Impact", "Assignee", "Status"].forEach((col) => {
      const th = document.createElement("span");
      th.className = "exec-action-th";
      th.textContent = col;
      thead.appendChild(th);
    });
    table.appendChild(thead);

    actionIdeas.forEach((idea) => {
      const row = document.createElement("div");
      row.className = "exec-action-row";

      // Idea title
      const titleEl = document.createElement("span");
      titleEl.className = "exec-action-title";
      titleEl.textContent = idea.title || "Untitled";
      if (onCardClick) {
        titleEl.style.cursor = "pointer";
        titleEl.addEventListener("click", () => onCardClick(idea));
      }
      row.appendChild(titleEl);

      // Urgency: health dot + priority
      const urgencyEl = document.createElement("span");
      urgencyEl.className = "exec-action-urgency";
      const dot = document.createElement("span");
      dot.className = "health-dot";
      dot.dataset.health = effectiveHealth(idea);
      const pri = document.createElement("span");
      pri.className = "priority-pill";
      pri.textContent = idea.priority || "Medium";
      pri.dataset.priority = normalize(idea.priority || "medium");
      urgencyEl.appendChild(dot);
      urgencyEl.appendChild(pri);
      row.appendChild(urgencyEl);

      // Est. Impact
      const impactEl = document.createElement("span");
      impactEl.className = "exec-action-impact";
      const impactVal = idea.moneySaved != null
        ? idea.moneySaved
        : (idea.estimatedHours || 0) * hourlyRate;
      impactEl.textContent = impactVal > 0 ? _fmt_currency(impactVal) : "—";
      row.appendChild(impactEl);

      // Assignee
      const assigneeEl = document.createElement("span");
      assigneeEl.className = "exec-action-assignee";
      assigneeEl.textContent = idea.assigneeEmail ? idea.assigneeEmail.split("@")[0] : "—";
      if (idea.assigneeEmail) assigneeEl.title = idea.assigneeEmail;
      row.appendChild(assigneeEl);

      // Status
      const statusEl = document.createElement("span");
      statusEl.className = "exec-status-pill";
      statusEl.textContent = STATUS_LABELS[idea.status] || idea.status;
      row.appendChild(statusEl);

      table.appendChild(row);
    });

    actionSec.appendChild(table);
  }

  container.insertBefore(actionSec, peopleSec);

  // ── Progress Feed ──
  const feedSec = document.createElement("div");
  feedSec.className = "exec-section";
  feedSec.appendChild(_section_header("Progress Feed"));

  if (feedNotes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "exec-empty";
    empty.textContent = "No notes recorded yet.";
    feedSec.appendChild(empty);
  } else {
    const feed = document.createElement("div");
    feed.className = "exec-feed";

    // Group notes by calendar day
    const byDay = [];
    let lastDay = null;
    feedNotes.forEach((note) => {
      const dayKey = note.createdAt ? note.createdAt.slice(0, 10) : "unknown";
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        byDay.push({ dayKey, notes: [] });
      }
      byDay[byDay.length - 1].notes.push(note);
    });

    byDay.forEach(({ dayKey, notes: dayNotes }) => {
      const dayHeader = document.createElement("div");
      dayHeader.className = "exec-feed-day";
      dayHeader.textContent = dayKey !== "unknown"
        ? new Date(dayKey + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
        : "Unknown date";
      feed.appendChild(dayHeader);

      dayNotes.forEach((note) => {
        const entry = document.createElement("div");
        entry.className = "exec-feed-entry";

        const dot = document.createElement("span");
        dot.className = "exec-feed-dot";
        entry.appendChild(dot);

        const body = document.createElement("div");
        body.className = "exec-feed-body";

        const ideaChip = document.createElement("span");
        ideaChip.className = "exec-feed-idea-chip";
        ideaChip.textContent = note.ideaTitle || "Untitled";
        if (onCardClick) {
          ideaChip.style.cursor = "pointer";
          ideaChip.addEventListener("click", () => {
            const idea = ideas.find((i) => i.id === note.ideaId);
            if (idea) onCardClick(idea);
          });
        }
        body.appendChild(ideaChip);

        const content = document.createElement("p");
        content.className = "exec-feed-content";
        content.textContent = note.content;
        body.appendChild(content);

        const meta = document.createElement("div");
        meta.className = "exec-feed-meta";
        if (note.authorEmail) {
          const author = document.createElement("span");
          author.className = "exec-feed-author";
          author.textContent = note.authorEmail.split("@")[0];
          meta.appendChild(author);
        }
        if (note.createdAt) {
          const time = document.createElement("time");
          time.className = "exec-feed-time";
          const d = new Date(note.createdAt);
          time.textContent = isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
          time.dateTime = note.createdAt;
          meta.appendChild(time);
        }
        body.appendChild(meta);

        entry.appendChild(body);
        feed.appendChild(entry);
      });
    });

    feedSec.appendChild(feed);
  }

  container.insertBefore(feedSec, peopleSec);
}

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
