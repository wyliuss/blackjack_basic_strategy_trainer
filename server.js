"use strict";

/* =========================================================
   Trainer server: serves the static site and a small JSON API
   backed by a local SQLite file (trainer.db).

   Run:  npm start   (node --experimental-sqlite server.js)
   ========================================================= */

const http = require("http");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const PORT = 3000;
const ROOT = __dirname;

/* ---------- Database ---------- */

const db = new DatabaseSync(path.join(ROOT, "trainer.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS decisions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    section    TEXT    NOT NULL,
    row        INTEGER NOT NULL,
    up         INTEGER NOT NULL,
    action     TEXT    NOT NULL,
    optimal    TEXT    NOT NULL,
    correct    INTEGER NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_decisions_combo ON decisions (section, row, up);
`);

function kvGet(key, fallback) {
  const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(key);
  return row ? JSON.parse(row.value) : fallback;
}

function kvSet(key, value) {
  db.prepare(
    "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, JSON.stringify(value));
}

/* ---------- API handlers ---------- */

function getState() {
  const totals = db
    .prepare("SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct FROM decisions")
    .get();
  const combos = db
    .prepare(`SELECT section, row, up,
                     COUNT(*) AS total,
                     COALESCE(SUM(correct), 0) AS correct
              FROM decisions
              GROUP BY section, row, up`)
    .all();
  return {
    balance: kvGet("balance", 100),
    stats: {
      total: Number(totals.total),
      correct: Number(totals.correct),
      streak: kvGet("streak", 0),
    },
    combos,
  };
}

function postDecision(body) {
  db.prepare(
    "INSERT INTO decisions (section, row, up, action, optimal, correct) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(body.section, body.row, body.up, body.action, body.optimal, body.correct ? 1 : 0);
  kvSet("streak", body.correct ? kvGet("streak", 0) + 1 : 0);
  return { ok: true };
}

function postBalance(body) {
  kvSet("balance", body.balance);
  return { ok: true };
}

function postResetStats() {
  db.exec("DELETE FROM decisions");
  kvSet("streak", 0);
  return { ok: true };
}

/* ---------- HTTP server ---------- */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json",
};

function sendJSON(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => { data += chunk; });
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  try {
    if (url.pathname.startsWith("/api/")) {
      if (req.method === "GET" && url.pathname === "/api/state") {
        return sendJSON(res, 200, getState());
      }
      if (req.method === "POST") {
        const body = await readBody(req);
        if (url.pathname === "/api/decision") return sendJSON(res, 200, postDecision(body));
        if (url.pathname === "/api/balance") return sendJSON(res, 200, postBalance(body));
        if (url.pathname === "/api/reset-stats") return sendJSON(res, 200, postResetStats());
      }
      return sendJSON(res, 404, { error: "not found" });
    }

    // Static files
    let filePath = path.normalize(path.join(ROOT, url.pathname === "/" ? "index.html" : url.pathname));
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(404);
        return res.end("Not found");
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
      res.end(content);
    });
  } catch (e) {
    sendJSON(res, 500, { error: String(e) });
  }
});

server.listen(PORT, () => {
  console.log(`Blackjack trainer running at http://localhost:${PORT}`);
});
