import {
  applyFilters, createFilterBar, renderProgressBar,
  renderBoard, renderTimeline, openLightbox,
} from "./shared.js";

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
  currentFilter = filterState;
  const filtered = applyFilters(ideas, filterState);
  renderProgressBar(progressBarEl, filtered);
  boardEl.classList.add("board-updating");
  requestAnimationFrame(() => {
    if (filterState.viewMode === "timeline") {
      renderTimeline(boardEl, filtered, { onCardClick: handleCardClick });
    } else {
      renderBoard(boardEl, filtered, {
        groupBy: filterState.groupBy || "status",
        editable: false,
        onCardClick: handleCardClick,
      });
    }
    requestAnimationFrame(() => boardEl.classList.remove("board-updating"));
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
