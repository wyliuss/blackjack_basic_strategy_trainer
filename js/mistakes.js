/* =========================================================
   Mistake log — the last wrong decisions with the hand,
   the dealer's upcard, what you played and what the book says.
   Loaded from the database on start, appended to live.
   ========================================================= */

import { SETTINGS, state } from "./state.js";
import { el } from "./dom.js";
import { fetchMistakes } from "./api.js";
import { ACTION_LABELS } from "./strategy.js";

const RED_SUITS = ["♥", "♦"];

/* SQLite stores UTC as "YYYY-MM-DD HH:MM:SS" */
function parseSqlDate(value) {
  const date = new Date(`${String(value).replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay ? time : `${date.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

function cardsNode(text) {
  const wrap = document.createElement("span");
  wrap.className = "m-cards";
  for (const token of String(text).split(" ").filter(Boolean)) {
    const card = document.createElement("span");
    card.className = "m-card";
    if (RED_SUITS.includes(token.slice(-1))) card.classList.add("red");
    card.textContent = token;
    wrap.appendChild(card);
  }
  return wrap;
}

function mistakeRow(entry) {
  const row = document.createElement("div");
  row.className = "mistake-row";

  const time = document.createElement("span");
  time.className = "m-time";
  time.textContent = formatTime(entry.at);
  row.appendChild(time);

  row.appendChild(cardsNode(entry.hand));

  const vs = document.createElement("span");
  vs.className = "m-vs";
  vs.textContent = "vs";
  row.appendChild(vs);

  row.appendChild(cardsNode(entry.dealer));

  const played = document.createElement("span");
  played.className = "m-played";
  played.textContent = ACTION_LABELS[entry.action] || entry.action;
  row.appendChild(played);

  const arrow = document.createElement("span");
  arrow.className = "m-arrow";
  arrow.textContent = "→";
  row.appendChild(arrow);

  const book = document.createElement("span");
  book.className = "m-book";
  book.textContent = ACTION_LABELS[entry.optimal] || entry.optimal;
  row.appendChild(book);

  return row;
}

export function renderMistakes() {
  el.mistakeList.innerHTML = "";
  if (state.mistakes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "mistake-empty";
    empty.textContent = "No mistakes recorded yet. Play a few hands.";
    el.mistakeList.appendChild(empty);
    return;
  }
  const legend = document.createElement("div");
  legend.className = "mistake-legend";
  legend.textContent = "your hand · dealer · you played → book says";
  el.mistakeList.appendChild(legend);
  for (const entry of state.mistakes) {
    el.mistakeList.appendChild(mistakeRow(entry));
  }
}

export function addMistake({ hand, dealer, action, optimal }) {
  state.mistakes.unshift({ at: new Date().toISOString(), hand, dealer, action, optimal });
  state.mistakes.length = Math.min(state.mistakes.length, SETTINGS.maxMistakes);
  updateMistakeBadge();
  if (isMistakesOpen()) renderMistakes();
}

export function clearMistakes() {
  state.mistakes = [];
  updateMistakeBadge();
  renderMistakes();
}

export async function loadMistakes() {
  try {
    const rows = await fetchMistakes(SETTINGS.maxMistakes);
    state.mistakes = rows.map(r => ({
      at: parseSqlDate(r.created_at).toISOString(),
      hand: r.hand,
      dealer: r.dealer,
      action: r.action,
      optimal: r.optimal,
    }));
  } catch { /* no server — the log starts empty and fills up live */ }
  updateMistakeBadge();
  renderMistakes();
}

function updateMistakeBadge() {
  el.btnMistakes.classList.toggle("has-mistakes", state.mistakes.length > 0);
  el.btnMistakes.title = state.mistakes.length
    ? `Mistake log — ${state.mistakes.length} recorded (M)`
    : "Mistake log (M)";
}

export function isMistakesOpen() {
  return !el.mistakesBackdrop.hidden;
}

export function openMistakes() {
  renderMistakes();
  el.mistakesBackdrop.hidden = false;
}

export function closeMistakes() {
  el.mistakesBackdrop.hidden = true;
}

export function initMistakes() {
  el.btnMistakes.addEventListener("click", () => {
    if (isMistakesOpen()) closeMistakes();
    else openMistakes();
  });
  el.btnCloseMistakes.addEventListener("click", closeMistakes);
  el.mistakesBackdrop.addEventListener("click", (e) => {
    if (e.target === el.mistakesBackdrop) closeMistakes();
  });
}
