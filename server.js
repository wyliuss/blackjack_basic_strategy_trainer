/* =========================================================
   Trainer server: serves the static site and a small JSON API
   backed by a local SQLite file (trainer.db).

   Run:  npm start   (node --experimental-sqlite server.js)
   ========================================================= */

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const PORT = Number(process.env.PORT) || 3000;
const ROOT = import.meta.dirname;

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

/* Schema upgrades for databases created by earlier versions */
const decisionColumns = db.prepare("PRAGMA table_info(decisions)").all().map(c => c.name);
if (!decisionColumns.includes("hand")) {
  db.exec("ALTER TABLE decisions ADD COLUMN hand TEXT NOT NULL DEFAULT ''");
}
if (!decisionColumns.includes("dealer")) {
  db.exec("ALTER TABLE decisions ADD COLUMN dealer TEXT NOT NULL DEFAULT ''");
}
// Surrender was removed from the trainer, so its rows would skew the chart
db.exec("DELETE FROM decisions WHERE section = 'surrender'");

function kvGet(key, fallback) {
  const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); }
  catch { return fallback; }
}

function kvSet(key, value) {
  db.prepare(
    "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(key, JSON.stringify(value));
}

/* ---------- Request validation ---------- */

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SECTIONS = new Set(["hard", "soft", "pairs"]);
const ACTIONS = new Set(["hit", "stand", "double", "split"]);

function requireObject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "expected a JSON object");
  }
  return body;
}

function requireInt(value, name, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError(400, `${name} must be an integer between ${min} and ${max}`);
  }
  return n;
}

function requireNumber(value, name, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new ApiError(400, `${name} must be a number between ${min} and ${max}`);
  }
  return n;
}

function requireEnum(value, name, allowed) {
  if (typeof value !== "string" || !allowed.has(value)) {
    throw new ApiError(400, `${name} must be one of: ${[...allowed].join(", ")}`);
  }
  return value;
}

function requireText(value, name, maxLength) {
  const s = value === undefined || value === null ? "" : String(value);
  if (s.length > maxLength) {
    throw new ApiError(400, `${name} must be at most ${maxLength} characters`);
  }
  return s;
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
    balance: requireNumber(kvGet("balance", 100), "stored balance", 0, 1e9),
    stats: {
      total: Number(totals.total),
      correct: Number(totals.correct),
      streak: requireInt(kvGet("streak", 0), "stored streak", 0, 1e9),
    },
    combos,
  };
}

function getMistakes(url) {
  const limit = url.searchParams.has("limit")
    ? requireInt(url.searchParams.get("limit"), "limit", 1, 100)
    : 20;
  // Rows recorded before the mistake log existed have no hand to show
  return db
    .prepare(`SELECT hand, dealer, action, optimal, created_at
              FROM decisions
              WHERE correct = 0 AND hand <> ''
              ORDER BY id DESC
              LIMIT ?`)
    .all(limit);
}

function postDecision(body) {
  const b = requireObject(body);
  const decision = {
    section: requireEnum(b.section, "section", SECTIONS),
    row: requireInt(b.row, "row", 2, 21),
    up: requireInt(b.up, "up", 2, 11),
    action: requireEnum(b.action, "action", ACTIONS),
    optimal: requireEnum(b.optimal, "optimal", ACTIONS),
    correct: b.correct ? 1 : 0,
    hand: requireText(b.hand, "hand", 60),
    dealer: requireText(b.dealer, "dealer", 8),
  };

  db.prepare(
    `INSERT INTO decisions (section, row, up, action, optimal, correct, hand, dealer)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    decision.section, decision.row, decision.up, decision.action,
    decision.optimal, decision.correct, decision.hand, decision.dealer
  );
  kvSet("streak", decision.correct ? kvGet("streak", 0) + 1 : 0);
  return { ok: true };
}

function postBalance(body) {
  const b = requireObject(body);
  kvSet("balance", requireNumber(b.balance, "balance", 0, 1e9));
  return { ok: true };
}

function postResetHistory() {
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

// Only the front-end lives here; server.js, the database and package files stay private
const STATIC_DIRS = ["css", "js", "assets"];
const INDEX_FILE = path.join(ROOT, "index.html");

function sendJSON(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let data = "";
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        reject(new ApiError(413, "request body too large"));
        return;
      }
      data += chunk;
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); }
      catch { reject(new ApiError(400, "invalid JSON body")); }
    });
    req.on("error", reject);
  });
}

function resolveStaticPath(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { throw new ApiError(400, "malformed path"); }
  if (decoded.includes("\0")) throw new ApiError(400, "malformed path");

  const full = path.resolve(ROOT, decoded === "/" ? "index.html" : decoded.replace(/^[/\\]+/, ""));
  const allowed =
    full === INDEX_FILE ||
    STATIC_DIRS.some(dir => full.startsWith(path.join(ROOT, dir) + path.sep));
  if (!allowed) throw new ApiError(403, "forbidden");
  return full;
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/state") {
    return sendJSON(res, 200, getState());
  }
  if (req.method === "GET" && url.pathname === "/api/mistakes") {
    return sendJSON(res, 200, getMistakes(url));
  }
  if (req.method === "POST") {
    const body = await readBody(req);
    if (url.pathname === "/api/decision") return sendJSON(res, 200, postDecision(body));
    if (url.pathname === "/api/balance") return sendJSON(res, 200, postBalance(body));
    if (url.pathname === "/api/reset-history") return sendJSON(res, 200, postResetHistory());
  }
  throw new ApiError(404, "unknown endpoint");
}

async function handleStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    throw new ApiError(405, "method not allowed");
  }
  const filePath = resolveStaticPath(url.pathname);
  let content;
  try {
    content = await fs.readFile(filePath);
  } catch {
    throw new ApiError(404, "not found");
  }
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
    "Content-Length": content.length,
    "Cache-Control": "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : content);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else await handleStatic(req, res, url);
  } catch (e) {
    if (res.headersSent) return res.end();
    const status = e instanceof ApiError ? e.status : 500;
    if (status === 500) console.error(e);
    sendJSON(res, status, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`Blackjack trainer running at http://localhost:${PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}
