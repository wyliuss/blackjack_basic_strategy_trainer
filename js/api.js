/* =========================================================
   Thin wrapper around the JSON API. Every call is optional:
   with no server the trainer still plays, it just doesn't persist.
   ========================================================= */

async function request(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.error || `${method} ${path} failed (${res.status})`);
  }
  return res.json();
}

/** Fire-and-forget: a lost decision must never interrupt play */
function send(path, body) {
  request("POST", path, body).catch(() => { /* offline — stats just won't persist */ });
}

export function fetchState() {
  return request("GET", "/api/state");
}

export function fetchMistakes(limit) {
  return request("GET", `/api/mistakes?limit=${limit}`);
}

export function saveDecision(decision) {
  send("/api/decision", decision);
}

export function saveBalance(balance) {
  send("/api/balance", { balance });
}

export function resetHistory() {
  return request("POST", "/api/reset-history", {});
}
