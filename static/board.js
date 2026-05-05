import {
  applyFilters, createFilterBar, createViewTabs, renderProgressBar,
  renderBoard, renderTimeline, renderWorkflow, renderProgress, openLightbox,
} from "./shared.js";

const API_BASE = window.APP_ROOT || "";

const viewTabsEl = document.getElementById("view-tabs");
const filterBarEl = document.getElementById("filter-bar");
const progressBarEl = document.getElementById("progress-bar");
const boardEl = document.getElementById("board");

let ideas = [];
let allTags = [];
let currentFilter = { groupBy: "status", viewMode: "board" };

async function handleCardClick(idea) {
  openLightbox(idea, { editable: false, milestones: [], loading: true });
  let milestones = [];
  try {
    const r = await fetch(API_BASE + "/api/ideas/" + idea.id + "/milestones");
    if (r.ok) milestones = (await r.json()).milestones || [];
  } catch {}
  openLightbox(idea, { editable: false, milestones });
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

async function refresh(filterState) {
  if (filterState) currentFilter = filterState;
  const filtered = applyFilters(ideas, currentFilter);
  renderProgressBar(progressBarEl, filtered);

  // Hide group-by when not in board view (timeline + workflow have their own grouping)
  const groupBy = filterBarEl.querySelector(".filter-group-by");
  if (groupBy) groupBy.style.display = currentFilter.viewMode === "board" ? "" : "none";

  boardEl.classList.add("board-updating");
  if (currentFilter.viewMode === "timeline") {
    const [subs, bulkNotes, deps] = await Promise.all([loadAllSubtasks(), loadAllNotes(), loadDependencies()]);
    requestAnimationFrame(() => {
      renderTimeline(boardEl, filtered, { onCardClick: handleCardClick, subtasksByIdea: subs, notesByIdea: bulkNotes, dependencies: deps });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  } else if (currentFilter.viewMode === "workflow") {
    requestAnimationFrame(() => {
      renderWorkflow(boardEl, filtered, { editable: false, onCardClick: handleCardClick });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  } else if (currentFilter.viewMode === "progress") {
    requestAnimationFrame(() => {
      renderProgress(boardEl, filtered, { onCardClick: handleCardClick });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  } else {
    requestAnimationFrame(() => {
      renderBoard(boardEl, filtered, {
        groupBy: currentFilter.groupBy || "status",
        editable: false,
        onCardClick: handleCardClick,
      });
      requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
    });
  }
}

function handleViewSwitch(mode) {
  currentFilter.viewMode = mode;
  refresh();
}

async function loadIdeas() {
  const r = await fetch(API_BASE + "/api/public-ideas");
  if (!r.ok) return;
  ideas = (await r.json()).ideas || [];
  createViewTabs(viewTabsEl, handleViewSwitch, { hideModes: ["executive"] });
  createFilterBar(filterBarEl, { ideas, onFilter: refresh, allTags });
  refresh(currentFilter);
}

async function loadTags() {
  try {
    const r = await fetch(API_BASE + "/api/tags");
    if (r.ok) allTags = (await r.json()).tags || [];
  } catch {}
}

loadTags().then(loadIdeas);
