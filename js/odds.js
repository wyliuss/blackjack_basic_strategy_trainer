/* =========================================================
   Live win/push/lose probabilities.

   Exact recursive computation with an infinite-deck
   approximation (each rank 1/13, ten-value 4/13):

   - Dealer: S17 playout distribution. While the hole card is
     hidden, blackjack is excluded (the dealer already peeked).
   - Player: assumes the rest of the hand is played by basic
     strategy (hit/stand/double from strategy.js). Splitting
     is not modelled — a pair hand is evaluated as played.
   ========================================================= */

import { cardValue, handTotals } from "./cards.js";
import { hardAction, softAction } from "./strategy.js";

const ODDS_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

function oddsProb(v) {
  return v === 10 ? 4 / 13 : 1 / 13;
}

function oddsAddCard(total, soft, v) {
  let aces = (soft ? 1 : 0) + (v === 11 ? 1 : 0);
  let t = total + v;
  while (t > 21 && aces > 0) { t -= 10; aces--; }
  return { total: t, soft: aces > 0 };
}

/* ---------- Dealer ---------- */

const dealerPlayMemo = new Map();

function dealerPlayDist(total, soft) {
  if (total > 21) return { bust: 1 };
  if (total >= 17) return { [total]: 1 }; // stands on all 17
  const key = `${total}${soft ? "s" : "h"}`;
  if (dealerPlayMemo.has(key)) return dealerPlayMemo.get(key);
  const out = {};
  for (const v of ODDS_RANKS) {
    const p = oddsProb(v);
    const next = oddsAddCard(total, soft, v);
    const sub = dealerPlayDist(next.total, next.soft);
    for (const k in sub) out[k] = (out[k] || 0) + p * sub[k];
  }
  dealerPlayMemo.set(key, out);
  return out;
}

const dealerUpMemo = new Map();

/* Hole card unknown; blackjack ruled out by the peek */
function dealerDistFromUp(up) {
  if (dealerUpMemo.has(up)) return dealerUpMemo.get(up);
  const out = {};
  let norm = 0;
  for (const v of ODDS_RANKS) {
    if ((up === 11 && v === 10) || (up === 10 && v === 11)) continue;
    const p = oddsProb(v);
    norm += p;
    const start = oddsAddCard(up, up === 11, v);
    const sub = dealerPlayDist(start.total, start.soft);
    for (const k in sub) out[k] = (out[k] || 0) + p * sub[k];
  }
  for (const k in out) out[k] /= norm;
  dealerUpMemo.set(up, out);
  return out;
}

/* ---------- Player (plays basic strategy from here) ---------- */

const playerPlayMemo = new Map();

function playerPlayDist(total, soft, canDouble, up) {
  if (total > 21) return { bust: 1 };
  const key = `${total}|${soft ? 1 : 0}|${canDouble ? 1 : 0}|${up}`;
  if (playerPlayMemo.has(key)) return playerPlayMemo.get(key);

  const code = soft ? softAction(total, up) : hardAction(total, up);
  let action;
  if (code === "S") action = "stand";
  else if (code === "H") action = "hit";
  else if (code === "D") action = canDouble ? "double" : "hit";
  else action = canDouble ? "double" : "stand"; // Ds

  let out;
  if (action === "stand") {
    out = { [total]: 1 };
  } else {
    out = {};
    for (const v of ODDS_RANKS) {
      const p = oddsProb(v);
      const next = oddsAddCard(total, soft, v);
      const sub = action === "double"
        ? (next.total > 21 ? { bust: 1 } : { [next.total]: 1 })
        : playerPlayDist(next.total, next.soft, false, up);
      for (const k in sub) out[k] = (out[k] || 0) + p * sub[k];
    }
  }
  playerPlayMemo.set(key, out);
  return out;
}

/* ---------- Combine ---------- */

function combineOdds(playerDist, dealerDist) {
  let win = 0, push = 0, lose = 0;
  for (const pf in playerDist) {
    const pp = playerDist[pf];
    if (pf === "bust") { lose += pp; continue; }
    const pt = Number(pf);
    for (const df in dealerDist) {
      const dp = dealerDist[df] * pp;
      if (df === "bust") { win += dp; continue; }
      const dt = Number(df);
      if (pt > dt) win += dp;
      else if (pt === dt) push += dp;
      else lose += dp;
    }
  }
  return { win, push, lose };
}

/**
 * Win/push/lose probabilities for one player hand.
 * @param {Array} cards - player's cards
 * @param {Array} dealerCards - dealer's cards (index 0 = upcard)
 * @param {boolean} holeHidden - dealer's hole card still face down
 * @param {Object} opts - { done, canDouble }
 */
export function handOdds(cards, dealerCards, holeHidden, opts) {
  const up = cardValue(dealerCards[0]);
  const { total, soft } = handTotals(cards);

  let playerDist;
  if (total > 21) playerDist = { bust: 1 };
  else if (opts.done) playerDist = { [total]: 1 };
  else playerDist = playerPlayDist(total, soft, opts.canDouble, up);

  let dealerDist;
  if (holeHidden) {
    dealerDist = dealerDistFromUp(up);
  } else {
    const d = handTotals(dealerCards);
    dealerDist = d.total > 21 ? { bust: 1 } : dealerPlayDist(d.total, d.soft);
  }

  return combineOdds(playerDist, dealerDist);
}
