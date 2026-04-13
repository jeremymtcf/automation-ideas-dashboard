const board = document.getElementById("board");
const cardTemplate = document.getElementById("card-template");

const searchFilter = document.getElementById("search-filter");
const categoryFilter = document.getElementById("category-filter");
const effortFilter = document.getElementById("effort-filter");
const priorityFilter = document.getElementById("priority-filter");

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
let cardStyleConfig = structuredClone(defaultStyleConfig);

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

function getCardBackgroundColor(idea) {
  if (cardStyleConfig.groupBy === "status") {
    return cardStyleConfig.statusColors[normalize(idea.status)] || "#ffffff";
  }
  return cardStyleConfig.priorityColors[normalize(idea.priority)] || "#ffffff";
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

function createIdeaCard(idea) {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);

  const categoryPill = card.querySelector(".category-pill");
  const priorityPill = card.querySelector(".priority-pill");
  const title = card.querySelector("h3");
  const summary = card.querySelector(".summary");
  const smallMeta = card.querySelector(".small-meta");
  const effortChip = card.querySelector(".effort-chip");
  const imageStrip = card.querySelector(".image-strip");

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

    column.appendChild(heading);
    column.appendChild(list);
    board.appendChild(column);
  }
}

async function loadIdeas() {
  const response = await fetch("/api/public-ideas");
  const data = await response.json();
  ideas = data.ideas || [];
  populateCategoryFilter();
  renderBoard();
}

async function loadCardStyle() {
  const response = await fetch("/api/card-style");
  if (!response.ok) return;
  const data = await response.json();
  if (data.config) {
    cardStyleConfig = data.config;
  }
  renderBoard();
}

[searchFilter, categoryFilter, effortFilter, priorityFilter].forEach((control) => {
  control.addEventListener("input", renderBoard);
  control.addEventListener("change", renderBoard);
});

loadIdeas();
loadCardStyle();
