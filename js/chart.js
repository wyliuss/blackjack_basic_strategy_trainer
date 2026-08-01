"use strict";

/* =========================================================
   Strategy chart drawer — the tables are generated straight
   from the functions in strategy.js, so the chart always
   matches what the trainer grades against.
   ========================================================= */

const CHART_UPCARDS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const CHART_UP_LABELS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "A"];

const CHART_CELL_CLASS = {
  H: "c-h", S: "c-s", D: "c-d", Ds: "c-ds",
  Y: "c-y", N: "c-n", SUR: "c-sur", "": "c-empty",
};

function chartMakeTable(section, rows) {
  // rows: [{ key, label, cells: [codes per upcard] }]
  const table = document.createElement("table");
  table.className = "chart-table";

  const head = document.createElement("tr");
  head.innerHTML = "<th></th>" + CHART_UP_LABELS.map(l => `<th>${l}</th>`).join("");
  table.appendChild(head);

  for (const row of rows) {
    const tr = document.createElement("tr");
    const label = document.createElement("th");
    label.className = "row-label";
    label.textContent = row.label;
    tr.appendChild(label);

    row.cells.forEach((code, i) => {
      const td = document.createElement("td");
      td.className = "chart-cell " + (CHART_CELL_CLASS[code] || "c-empty");
      td.textContent = code;
      td.dataset.section = section;
      td.dataset.row = row.key;
      td.dataset.up = CHART_UPCARDS[i];
      td.dataset.code = code;
      tr.appendChild(td);
    });
    table.appendChild(tr);
  }
  return table;
}

function chartSection(title, table) {
  const wrap = document.createElement("div");
  const h = document.createElement("div");
  h.className = "chart-section-title";
  h.textContent = title;
  wrap.appendChild(h);
  wrap.appendChild(table);
  return wrap;
}

function buildChart(container) {
  const hardRows = [];
  for (let t = 17; t >= 8; t--) {
    hardRows.push({
      key: t,
      label: t === 17 ? "17+" : String(t),
      cells: CHART_UPCARDS.map(up => hardAction(t, up)),
    });
  }

  const softRows = [];
  for (let t = 20; t >= 13; t--) {
    softRows.push({
      key: t,
      label: `A,${t - 11}`,
      cells: CHART_UPCARDS.map(up => softAction(t, up)),
    });
  }

  const pairLabels = { 11: "A,A", 10: "T,T" };
  const pairRows = [];
  for (const v of [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) {
    pairRows.push({
      key: v,
      label: pairLabels[v] || `${v},${v}`,
      cells: CHART_UPCARDS.map(up => (shouldSplit(v, up, true) ? "Y" : "N")),
    });
  }

  const surRows = [16, 15].map(t => ({
    key: t,
    label: String(t),
    cells: CHART_UPCARDS.map(up => (shouldSurrender(t, up) ? "SUR" : "")),
  }));

  container.appendChild(chartSection("Hard totals", chartMakeTable("hard", hardRows)));
  container.appendChild(chartSection("Soft totals", chartMakeTable("soft", softRows)));
  container.appendChild(chartSection("Pair splitting", chartMakeTable("pairs", pairRows)));
  container.appendChild(chartSection("Surrender", chartMakeTable("surrender", surRows)));

  const legend = document.createElement("div");
  legend.className = "chart-legend";
  legend.innerHTML = `
    <span><i class="chart-cell c-h">H</i> Hit</span>
    <span><i class="chart-cell c-s">S</i> Stand</span>
    <span><i class="chart-cell c-d">D</i> Double, else hit</span>
    <span><i class="chart-cell c-ds">Ds</i> Double, else stand</span>
    <span><i class="chart-cell c-y">Y</i> Split</span>
    <span><i class="chart-cell c-n">N</i> Don't split</span>
    <span><i class="chart-cell c-sur">SUR</i> Surrender</span>`;
  container.appendChild(legend);
}

/* ---------- Custom drill selection ---------- */

let drillCells = [];
try {
  drillCells = JSON.parse(localStorage.getItem("bj-drill")) || [];
} catch { drillCells = []; }

function drillKey(c) {
  return `${c.section}|${c.row}|${c.up}`;
}

function getDrillCells() {
  return drillCells;
}

function saveDrill() {
  localStorage.setItem("bj-drill", JSON.stringify(drillCells));
}

function applyDrillClasses() {
  const keys = new Set(drillCells.map(drillKey));
  document.querySelectorAll(".chart-content .chart-cell").forEach(cell => {
    if (!cell.dataset.section) return;
    cell.classList.toggle("drill", keys.has(drillKey(cell.dataset)));
  });
}

function toggleDrillCell(cellData) {
  const key = drillKey(cellData);
  const idx = drillCells.findIndex(c => drillKey(c) === key);
  if (idx >= 0) drillCells.splice(idx, 1);
  else drillCells.push({ section: cellData.section, row: Number(cellData.row), up: Number(cellData.up) });
  saveDrill();
  applyDrillClasses();
}

/* ---------- Accuracy overlay (weak spots) ---------- */

let accOverlayOn = false;

function accHeatColor(pct) {
  // 0% = red, 100% = green
  return `hsl(${Math.round(pct * 1.35)}, 55%, 38%)`;
}

function applyAccOverlay() {
  document.querySelectorAll(".chart-content .chart-cell").forEach(cell => {
    if (!cell.dataset.section || cell.dataset.code === "") return;
    if (!accOverlayOn) {
      cell.textContent = cell.dataset.code;
      cell.style.background = "";
      cell.style.color = "";
      cell.classList.remove("acc-none");
      cell.title = "";
      return;
    }
    const stats = state.comboStats.get(`${cell.dataset.section}|${cell.dataset.row}|${cell.dataset.up}`);
    if (!stats || !stats.total) {
      cell.textContent = "·";
      cell.classList.add("acc-none");
      cell.title = "No attempts yet";
    } else {
      const pct = Math.round((stats.correct / stats.total) * 100);
      cell.innerHTML =
        `<span class="acc-n">${stats.total}×</span><span class="acc-p">${pct}%</span>`;
      cell.classList.remove("acc-none");
      cell.style.background = accHeatColor(pct);
      cell.style.color = "#fff";
      cell.title = `${stats.correct}/${stats.total} correct (${pct}%) — ${cell.dataset.code}`;
    }
  });
}

function toggleAccOverlay() {
  accOverlayOn = !accOverlayOn;
  document.getElementById("btn-acc-overlay").classList.toggle("active", accOverlayOn);
  applyAccOverlay();
}

/* Called after every recorded decision so an open overlay stays live */
function refreshAccOverlay() {
  if (accOverlayOn) applyAccOverlay();
}

/* All-time summary in the chart header (full database history) */
function updateChartSummary() {
  const { correct, total } = state.allTime;
  const elSummary = document.getElementById("chart-alltime");
  if (total === 0) {
    elSummary.textContent = "All time: no decisions yet";
    return;
  }
  const wrong = total - correct;
  const pct = Math.round((correct / total) * 100);
  elSummary.innerHTML =
    `All time: <b>${total}</b> decisions · ` +
    `<span class="ok">${correct} correct</span> · ` +
    `<span class="bad">${wrong} wrong</span> · ` +
    `<b>${pct}%</b>`;
}

/* Highlight (blink) the cell for the hand currently on the table */
function updateChartHighlight(cell) {
  document.querySelectorAll(".chart-cell.blink").forEach(c => c.classList.remove("blink"));
  if (!cell) return;
  const target = document.querySelector(
    `.chart-cell[data-section="${cell.section}"][data-row="${cell.row}"][data-up="${cell.up}"]`
  );
  if (target) target.classList.add("blink");
}

/* ---------- Drawer ---------- */

const chartDrawer = document.getElementById("chart-drawer");

function toggleChart() {
  chartDrawer.classList.toggle("open");
}

document.getElementById("btn-chart").addEventListener("click", toggleChart);
document.getElementById("btn-close-chart").addEventListener("click", toggleChart);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && chartDrawer.classList.contains("open")) toggleChart();
});

document.getElementById("btn-acc-overlay").addEventListener("click", toggleAccOverlay);
document.getElementById("btn-clear-drill").addEventListener("click", () => {
  drillCells = [];
  saveDrill();
  applyDrillClasses();
  document.getElementById("chart-hint").textContent = "Click cells to build a custom drill";
});

/* Select every played cell whose accuracy is below the chosen threshold */
document.getElementById("btn-select-weak").addEventListener("click", () => {
  const input = document.getElementById("weak-threshold");
  const threshold = Math.min(100, Math.max(1, Number(input.value) || 80));
  input.value = threshold;

  // Weak = played below the threshold, plus everything not played yet
  drillCells = [];
  let weak = 0;
  let unplayed = 0;
  document.querySelectorAll(".chart-content .chart-cell").forEach(cell => {
    if (!cell.dataset.section || cell.dataset.code === "") return;
    const stats = state.comboStats.get(`${cell.dataset.section}|${cell.dataset.row}|${cell.dataset.up}`);
    if (stats && stats.total) {
      if ((stats.correct / stats.total) * 100 >= threshold) return;
      weak++;
    } else {
      unplayed++;
    }
    drillCells.push({
      section: cell.dataset.section,
      row: Number(cell.dataset.row),
      up: Number(cell.dataset.up),
    });
  });
  saveDrill();
  applyDrillClasses();

  const hint = document.getElementById("chart-hint");
  if (drillCells.length === 0) {
    hint.textContent = `Everything played at ${threshold}%+ — nothing selected`;
  } else {
    // Switch to custom mode so the next deals come from these cells
    state.settings.practiceMode = "custom";
    el.selectMode.value = "custom";
    saveSettings();
    hint.textContent = `${drillCells.length} cells selected (${weak} weak, ${unplayed} unplayed) — Custom mode on`;
  }
});

document.getElementById("chart-content").addEventListener("click", (e) => {
  const cell = e.target.closest(".chart-cell");
  if (!cell || !cell.dataset.section || cell.dataset.code === "") return;
  toggleDrillCell(cell.dataset);
});

buildChart(document.getElementById("chart-content"));
applyDrillClasses();
