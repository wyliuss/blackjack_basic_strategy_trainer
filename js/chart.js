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

buildChart(document.getElementById("chart-content"));
