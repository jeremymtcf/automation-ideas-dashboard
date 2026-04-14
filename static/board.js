import {
  applyFilters, createFilterBar, createViewTabs, renderProgressBar,
  renderBoard, renderTimeline, openLightbox,
} from "./shared.js";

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
    const r = await fetch("/api/ideas/" + idea.id + "/milestones");
    if (r.ok) milestones = (await r.json()).milestones || [];
  } catch {}
  openLightbox(idea, { editable: false, milestones });
}

function refresh(filterState) {
  if (filterState) currentFilter = filterState;
  const filtered = applyFilters(ideas, currentFilter);
  renderProgressBar(progressBarEl, filtered);

  // Hide group-by when in timeline mode
  const groupBy = filterBarEl.querySelector(".filter-group-by");
  if (groupBy) groupBy.style.display = currentFilter.viewMode === "timeline" ? "none" : "";

  boardEl.classList.add("board-updating");
  requestAnimationFrame(() => {
    if (currentFilter.viewMode === "timeline") {
      renderTimeline(boardEl, filtered, { onCardClick: handleCardClick });
    } else {
      renderBoard(boardEl, filtered, {
        groupBy: currentFilter.groupBy || "status",
        editable: false,
        onCardClick: handleCardClick,
      });
    }
    requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
  });
}

function handleViewSwitch(mode) {
  currentFilter.viewMode = mode;
  refresh();
}

async function loadIdeas() {
  const r = await fetch("/api/public-ideas");
  if (!r.ok) return;
  ideas = (await r.json()).ideas || [];
  createViewTabs(viewTabsEl, handleViewSwitch);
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
