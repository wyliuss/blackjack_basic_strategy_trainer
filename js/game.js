/* =========================================================
   Blackjack — game logic and entry point.
   Rules: 6 decks, dealer stands on all 17 (S17),
   blackjack pays 3:2, double on any 2 cards,
   double after split (DAS) allowed, split up to 4 hands,
   split aces get one card each, no surrender.
   ========================================================= */

import { SETTINGS, state } from "./state.js";
import { el, isTypingTarget } from "./dom.js";
import {
  buildShoe, cardLabel, cardValue, handLabel, handTotals,
  isBlackjack, isBust, makeCardOfValue, nextCardId,
} from "./cards.js";
import { ACTION_LABELS, getOptimalAction } from "./strategy.js";
import { handOdds } from "./odds.js";
import * as api from "./api.js";
import { loadSettings, saveSettings } from "./settings.js";
import { initAudio, playDealSound, playWinSound, unlockAudio } from "./sound.js";
import {
  closeChart, getDrillCells, initChart, isChartOpen, refreshAccOverlay,
  toggleChart, updateChartHighlight, updateChartSummary,
} from "./chart.js";
import {
  addMistake, clearMistakes, closeMistakes, initMistakes, isMistakesOpen,
  loadMistakes, openMistakes,
} from "./mistakes.js";

/* ---------- Server state ---------- */

async function loadServerState() {
  try {
    const data = await api.fetchState();
    state.balance = data.balance;
    state.allTime.correct = data.stats.correct;
    state.allTime.total = data.stats.total;
    state.stats.streak = data.stats.streak; // streak carries over between sessions
    state.comboStats = new Map(
      data.combos.map(c => [`${c.section}|${c.row}|${c.up}`, { correct: c.correct, total: c.total }])
    );
    renderStats();
    updateChartSummary();
    refreshAccOverlay();
    render();
  } catch { /* server API unavailable — play without persistence */ }
}

/* ---------- Basic strategy evaluation ---------- */

function onPlayerAction(action, hand, dealerUp) {
  const opts = {
    canDouble: hand.cards.length === 2 && state.balance >= hand.bet && !hand.splitAces,
    canSplit: canSplit(hand),
    das: true,
  };
  const optimal = getOptimalAction(hand.cards, dealerUp, opts);
  const correct = action === optimal;

  state.stats.total++;
  state.allTime.total++;
  if (correct) {
    state.stats.correct++;
    state.allTime.correct++;
    state.stats.streak++;
  } else {
    state.stats.streak = 0;
  }

  const cell = chartCellForHand(hand);
  const key = `${cell.section}|${cell.row}|${cell.up}`;
  const combo = state.comboStats.get(key) || { correct: 0, total: 0 };
  combo.total++;
  if (correct) combo.correct++;
  state.comboStats.set(key, combo);

  const handText = handLabel(hand.cards);
  const dealerText = cardLabel(dealerUp);
  api.saveDecision({ ...cell, action, optimal, correct, hand: handText, dealer: dealerText });
  if (!correct) {
    addMistake({ hand: handText, dealer: dealerText, action, optimal });
  }

  renderStats();
  refreshAccOverlay();
  updateChartSummary();
  if (state.settings.feedback) showFeedback(correct, action, optimal);
}

function showFeedback(correct, action, optimal) {
  el.strategyFeedback.hidden = false;
  el.strategyFeedback.className = "strategy-feedback " + (correct ? "good" : "bad");
  el.strategyFeedback.innerHTML = correct
    ? `✓ <span class="fb-book">${ACTION_LABELS[action]}</span> — correct`
    : `✗ You: <span class="fb-book">${ACTION_LABELS[action]}</span> · Book: <span class="fb-book">${ACTION_LABELS[optimal]}</span>`;
  // Restart the pop animation
  el.strategyFeedback.style.animation = "none";
  void el.strategyFeedback.offsetWidth;
  el.strategyFeedback.style.animation = "";
}

function renderStats() {
  const { correct, total, streak } = state.stats;
  el.accuracy.textContent = total === 0 ? "—" : `${Math.round((correct / total) * 100)}%`;
  el.accuracyStat.title =
    `Session: ${correct}/${total} correct — click to reset (all-time history stays in the chart)`;
  el.streak.textContent = streak;
}

const clamp = (value, lo, hi) => Math.min(Math.max(value, lo), hi);

/* Which chart cell this hand belongs to — the way you'd read a real chart:
   a splittable pair goes to the pairs section, then soft totals
   (A,A that can no longer be split is the soft 12 row), then hard totals. */
function chartCellForHand(hand) {
  const up = cardValue(dealerUpCard());
  const cards = hand.cards;
  const { total, soft } = handTotals(cards);
  const isPair = cards.length === 2 && cardValue(cards[0]) === cardValue(cards[1]);

  if (isPair && canSplit(hand)) {
    return { section: "pairs", row: cardValue(cards[0]), up };
  }
  if (soft) {
    return { section: "soft", row: clamp(total, 12, 20), up };
  }
  return { section: "hard", row: clamp(total, 8, 17), up };
}

/* ---------- Shoe ---------- */

function ensureShoe() {
  const minCards = SETTINGS.decks * 52 * SETTINGS.reshufflePenetration;
  if (state.shoe.length < minCards) {
    state.shoe = buildShoe(SETTINGS.decks);
    setMessage("Shoe reshuffled");
  }
}

function drawCard() {
  // Never deal from an empty shoe, whatever the penetration settings are
  if (state.shoe.length === 0) state.shoe = buildShoe(SETTINGS.decks);
  const card = state.shoe.pop();
  card.id = nextCardId();
  return card;
}

/* ---------- Rendering ---------- */

function renderCard(card, faceDown = false) {
  const div = document.createElement("div");
  div.dataset.cardId = card.id;
  if (faceDown) {
    div.className = "card back";
    return div;
  }
  const red = card.suit === "♥" || card.suit === "♦";
  div.className = "card" + (red ? " red" : "");
  div.innerHTML = `
    <div class="corner">
      <span class="rank">${card.rank}</span>
      <span class="suit-small">${card.suit}</span>
    </div>
    <div class="pip">${card.suit}</div>`;
  return div;
}

function scoreText(cards) {
  const { total, soft } = handTotals(cards);
  if (isBlackjack(cards)) return "BJ";
  return soft && total !== 21 ? `${total - 10} / ${total}` : String(total);
}

/* Animate cards that appeared in this render: fly in from the shoe */
function animateNewCards() {
  const speed = state.settings.dealSpeed;
  const stagger = Math.round(160 / speed);
  const duration = 0.5 / speed;

  const shoeRect = el.shoe.getBoundingClientRect();
  const cardEls = Array.from(document.querySelectorAll(".table .card[data-card-id]"))
    .filter(c => !state.animatedCards.has(Number(c.dataset.cardId)))
    .sort((a, b) => Number(a.dataset.cardId) - Number(b.dataset.cardId));

  cardEls.forEach((cardEl, i) => {
    const id = Number(cardEl.dataset.cardId);
    state.animatedCards.add(id);
    const rect = cardEl.getBoundingClientRect();
    cardEl.style.setProperty("--dx", `${shoeRect.left - rect.left}px`);
    cardEl.style.setProperty("--dy", `${shoeRect.top - rect.top}px`);
    cardEl.style.animationDelay = `${i * stagger}ms`;
    cardEl.style.animationDuration = `${duration}s`;
    cardEl.classList.add("dealt");
    playDealSound(i * stagger);
  });
}

function render() {
  el.balance.textContent = state.balance;
  el.shoeCount.textContent = state.shoe.length;
  // Practice modes build their hands directly, so the count would be misleading
  el.shoeStat.hidden = state.settings.practiceMode !== "random";

  const showTotals = state.settings.showTotals;

  // Dealer
  el.dealerCards.innerHTML = "";
  state.dealerHand.forEach((card, i) => {
    const hidden = state.dealerHoleHidden && i === 1;
    const cardEl = renderCard(card, hidden);
    // Flip animation the moment the hole card is revealed
    if (i === 1 && !state.dealerHoleHidden && !state.holeFlipDone) {
      cardEl.classList.add("flipped");
      state.animatedCards.add(card.id); // don't fly it in from the shoe again
      playDealSound();
    }
    el.dealerCards.appendChild(cardEl);
  });
  if (!state.dealerHoleHidden && state.dealerHand.length > 0) state.holeFlipDone = true;

  if (state.dealerHand.length > 0 && showTotals) {
    el.dealerScore.hidden = false;
    el.dealerScore.textContent = state.dealerHoleHidden
      ? (cardValue(state.dealerHand[0]) === 11 ? "A" : String(cardValue(state.dealerHand[0])))
      : scoreText(state.dealerHand);
  } else {
    el.dealerScore.hidden = true;
  }

  // Player hands
  el.playerHands.innerHTML = "";
  state.hands.forEach((hand, i) => {
    const handDiv = document.createElement("div");
    handDiv.className = "hand";
    if (state.phase === "playing" && i === state.activeHand) handDiv.classList.add("active");
    if (hand.done && state.phase === "playing") handDiv.classList.add("done");

    const cardsDiv = document.createElement("div");
    cardsDiv.className = "cards";
    hand.cards.forEach(c => cardsDiv.appendChild(renderCard(c)));
    handDiv.appendChild(cardsDiv);

    const info = document.createElement("div");
    info.className = "hand-info";

    if (showTotals) {
      const score = document.createElement("span");
      score.className = "score-badge";
      score.textContent = scoreText(hand.cards);
      info.appendChild(score);
    }

    const betSpan = document.createElement("span");
    betSpan.className = "hand-bet";
    betSpan.textContent = `$${hand.bet}`;
    info.appendChild(betSpan);

    if (hand.result) {
      const res = document.createElement("span");
      res.className = `hand-result ${hand.result.cls}`;
      res.textContent = hand.result.text;
      info.appendChild(res);
    }

    handDiv.appendChild(info);

    // Live win/push/lose probabilities
    if (state.phase === "playing" || state.phase === "dealer") {
      const odds = handOdds(hand.cards, state.dealerHand, state.dealerHoleHidden, {
        done: hand.done,
        canDouble: hand.cards.length === 2 && !hand.splitAces && state.balance >= hand.bet,
      });
      const oddsDiv = document.createElement("div");
      oddsDiv.className = "hand-odds";
      oddsDiv.innerHTML =
        `<span class="o-you">You ${Math.round(odds.win * 100)}%</span>` +
        `<span class="o-tie">Tie ${Math.round(odds.push * 100)}%</span>` +
        `<span class="o-dealer">Dealer ${Math.round(odds.lose * 100)}%</span>`;
      handDiv.appendChild(oddsDiv);
    }

    el.playerHands.appendChild(handDiv);
  });

  animateNewCards();

  updateChartHighlight(
    state.phase === "playing" ? chartCellForHand(currentHand()) : null
  );

  // Panels
  el.dealPanel.hidden = !(state.phase === "betting" || state.phase === "ended");
  el.actionPanel.hidden = state.phase !== "playing";

  if (state.phase === "playing") {
    const hand = currentHand();
    const canAfford = state.balance >= hand.bet;
    const twoCards = hand.cards.length === 2;
    el.btnDouble.disabled = !(twoCards && canAfford && !hand.splitAces);
    el.btnSplit.disabled = !canSplit(hand);
  }
}

function setMessage(text, cls = "") {
  el.message.textContent = text;
  el.message.className = "message" + (cls ? " " + cls : "");
}

/* ---------- Practice-mode dealing ---------- */

const PRACTICE_UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/* Pick the chart cell the next hand should be built from (or null = random deal) */
function pickPracticeCell() {
  const mode = state.settings.practiceMode;
  if (mode === "random") return null;

  if (mode === "custom") {
    const cells = getDrillCells();
    if (!cells.length) return null; // nothing marked in the chart — fall back to random
    return cells[Math.floor(Math.random() * cells.length)];
  }

  const up = PRACTICE_UPS[Math.floor(Math.random() * PRACTICE_UPS.length)];
  if (mode === "soft") {
    return { section: "soft", row: 13 + Math.floor(Math.random() * 8), up }; // A,2 .. A,9
  }
  if (mode === "hard") {
    return { section: "hard", row: 8 + Math.floor(Math.random() * 10), up }; // 8 .. 17
  }
  const pairValues = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  return { section: "pairs", row: pairValues[Math.floor(Math.random() * pairValues.length)], up };
}

/* Build the four starting cards for a chart cell (order: p1, d1, p2, d2) */
function riggedCards(cell) {
  let v1, v2;
  if (cell.section === "soft") {
    v1 = 11;
    v2 = clamp(cell.row, 12, 20) - 11;
  } else if (cell.section === "pairs") {
    v1 = v2 = cell.row;
  } else {
    // hard rows: two non-ace, non-pair cards adding up to the total
    const t = clamp(cell.row, 8, 17);
    const lo = Math.max(2, t - 10);
    const hi = Math.min(10, t - 2);
    do {
      v1 = lo + Math.floor(Math.random() * (hi - lo + 1));
      v2 = t - v1;
    } while (v1 === v2);
  }

  const p1 = makeCardOfValue(v1);
  const d1 = makeCardOfValue(cell.up);
  const p2 = makeCardOfValue(v2);

  // Hole card: anything that doesn't give the dealer blackjack
  let holeValue;
  do {
    holeValue = PRACTICE_UPS[Math.floor(Math.random() * PRACTICE_UPS.length)];
  } while ((cell.up === 11 && holeValue === 10) || (cell.up === 10 && holeValue === 11));
  const d2 = makeCardOfValue(holeValue);

  return { p1, d1, p2, d2 };
}

/* ---------- Game flow ---------- */

function deal() {
  if (state.phase !== "betting" && state.phase !== "ended") return;
  ensureShoe();

  const bet = SETTINGS.fixedBet;
  state.balance -= bet;
  state.animatedCards.clear();
  state.holeFlipDone = false;

  // Deal order like at a real table: player, dealer, player, dealer
  let p1, d1, p2, d2;
  const practiceCell = pickPracticeCell();
  if (practiceCell) {
    ({ p1, d1, p2, d2 } = riggedCards(practiceCell));
  } else {
    p1 = drawCard();
    d1 = drawCard();
    p2 = drawCard();
    d2 = drawCard();
  }

  state.dealerHand = [d1, d2];
  state.dealerHoleHidden = true;
  state.hands = [{
    cards: [p1, p2],
    bet,
    done: false,
    doubled: false,
    fromSplit: false,
    splitAces: false,
    result: null,
  }];
  state.activeHand = 0;
  state.phase = "playing";
  setMessage("");
  el.strategyFeedback.hidden = true;

  // Dealer peeks under an A or a 10-value upcard
  if (isBlackjack(state.hands[0].cards) || isBlackjack(state.dealerHand)) {
    state.hands[0].done = true;
    state.phase = "dealer"; // no input while the cards are still landing
    render();
    setTimeout(finishRound, Math.round(SETTINGS.revealDelay / state.settings.dealSpeed));
    return;
  }

  render();
}

function currentHand() {
  return state.hands[state.activeHand];
}

function dealerUpCard() {
  return state.dealerHand[0];
}

function canSplit(hand) {
  return (
    hand.cards.length === 2 &&
    cardValue(hand.cards[0]) === cardValue(hand.cards[1]) &&
    state.hands.length < SETTINGS.maxHands &&
    state.balance >= hand.bet &&
    !hand.splitAces
  );
}

function hit() {
  if (state.phase !== "playing") return;
  const hand = currentHand();
  onPlayerAction("hit", hand, dealerUpCard());
  hand.cards.push(drawCard());
  if (isBust(hand.cards) || handTotals(hand.cards).total === 21) {
    hand.done = true;
    nextHandOrDealer();
  }
  render();
}

function stand() {
  if (state.phase !== "playing") return;
  const hand = currentHand();
  onPlayerAction("stand", hand, dealerUpCard());
  hand.done = true;
  nextHandOrDealer();
  render();
}

function doubleDown() {
  if (state.phase !== "playing" || el.btnDouble.disabled) return;
  const hand = currentHand();
  onPlayerAction("double", hand, dealerUpCard());
  state.balance -= hand.bet;
  hand.bet *= 2;
  hand.doubled = true;
  hand.cards.push(drawCard());
  hand.done = true;
  nextHandOrDealer();
  render();
}

function split() {
  if (state.phase !== "playing") return;
  const hand = currentHand();
  if (!canSplit(hand)) return;
  onPlayerAction("split", hand, dealerUpCard());

  const isAces = hand.cards[0].rank === "A";
  state.balance -= hand.bet;

  const newHand = {
    cards: [hand.cards.pop()],
    bet: hand.bet,
    done: false,
    doubled: false,
    fromSplit: true,
    splitAces: isAces,
    result: null,
  };
  hand.fromSplit = true;
  hand.splitAces = isAces;
  state.hands.splice(state.activeHand + 1, 0, newHand);

  hand.cards.push(drawCard());
  newHand.cards.push(drawCard());

  // Split aces receive one card each
  if (isAces) {
    hand.done = true;
    newHand.done = true;
    nextHandOrDealer();
  } else if (handTotals(hand.cards).total === 21) {
    hand.done = true;
    nextHandOrDealer();
  }
  render();
}

function nextHandOrDealer() {
  const next = state.hands.findIndex(h => !h.done);
  if (next !== -1) {
    state.activeHand = next;
    return;
  }
  playDealer();
}

function playDealer() {
  state.phase = "dealer";
  state.dealerHoleHidden = false;
  render();

  const someoneAlive = state.hands.some(h => !isBust(h.cards));
  const stepDelay = Math.round(SETTINGS.dealerStepDelay / state.settings.dealSpeed);

  const step = () => {
    const { total } = handTotals(state.dealerHand);
    if (someoneAlive && total < 17) {
      state.dealerHand.push(drawCard());
      render();
      setTimeout(step, stepDelay);
    } else {
      finishRound();
    }
  };
  setTimeout(step, stepDelay);
}

function finishRound() {
  state.phase = "ended";
  state.dealerHoleHidden = false;

  const dealerBJ = isBlackjack(state.dealerHand);
  const dealerTotal = handTotals(state.dealerHand).total;
  const dealerBust = dealerTotal > 21;

  let net = 0; // net result for the round message

  for (const hand of state.hands) {
    const playerBJ = isBlackjack(hand.cards) && !hand.fromSplit;
    const playerTotal = handTotals(hand.cards).total;

    if (isBust(hand.cards)) {
      hand.result = { text: "Bust", cls: "lose" };
      net -= hand.bet;
    } else if (playerBJ && dealerBJ) {
      hand.result = { text: "Push", cls: "push" };
      state.balance += hand.bet;
    } else if (playerBJ) {
      hand.result = { text: "Blackjack!", cls: "win" };
      state.balance += hand.bet * 2.5;
      net += hand.bet * 1.5;
    } else if (dealerBJ) {
      hand.result = { text: "Lose", cls: "lose" };
      net -= hand.bet;
    } else if (dealerBust || playerTotal > dealerTotal) {
      hand.result = { text: "Win", cls: "win" };
      state.balance += hand.bet * 2;
      net += hand.bet;
    } else if (playerTotal === dealerTotal) {
      hand.result = { text: "Push", cls: "push" };
      state.balance += hand.bet;
    } else {
      hand.result = { text: "Lose", cls: "lose" };
      net -= hand.bet;
    }
  }

  if (net > 0) {
    setMessage(`You won +$${net}`, "win");
    playWinSound();
  } else if (net < 0) {
    setMessage(`You lost $${Math.abs(net)}`, "lose");
  } else {
    setMessage("Push", "push");
  }

  if (state.balance < SETTINGS.fixedBet) {
    setMessage(`Out of money — restarting with $${SETTINGS.startBalance}`, "lose");
    state.balance = SETTINGS.startBalance;
  }

  api.saveBalance(state.balance);
  render();
}

/* ---------- Settings panel ---------- */

function openSettings() {
  el.settingsBackdrop.hidden = false;
}

function closeSettings() {
  el.settingsBackdrop.hidden = true;
  disarmHistoryReset();
}

function isSettingsOpen() {
  return !el.settingsBackdrop.hidden;
}

let historyResetArmed = false;
let historyResetTimer = null;

function disarmHistoryReset() {
  historyResetArmed = false;
  clearTimeout(historyResetTimer);
  el.btnResetHistory.textContent = "Reset history";
  el.btnResetHistory.classList.remove("armed");
}

async function onResetHistory() {
  if (!historyResetArmed) {
    historyResetArmed = true;
    el.btnResetHistory.textContent = "Click again to confirm";
    el.btnResetHistory.classList.add("armed");
    historyResetTimer = setTimeout(disarmHistoryReset, 4000);
    return;
  }
  disarmHistoryReset();
  el.btnResetHistory.disabled = true;
  try {
    await api.resetHistory();
    state.allTime.correct = 0;
    state.allTime.total = 0;
    state.stats.correct = 0;
    state.stats.total = 0;
    state.stats.streak = 0;
    state.comboStats.clear();
    clearMistakes();
    renderStats();
    updateChartSummary();
    refreshAccOverlay();
    setMessage("All-time history cleared");
  } catch {
    el.btnResetHistory.textContent = "Failed — server offline";
    setTimeout(disarmHistoryReset, 2500);
  } finally {
    el.btnResetHistory.disabled = false;
  }
}

/* ---------- Events ---------- */

function initEvents() {
  el.btnSettings.addEventListener("click", openSettings);
  el.btnCloseSettings.addEventListener("click", closeSettings);
  el.settingsBackdrop.addEventListener("click", (e) => {
    if (e.target === el.settingsBackdrop) closeSettings();
  });
  el.btnResetHistory.addEventListener("click", onResetHistory);

  el.toggleTotals.addEventListener("change", () => {
    state.settings.showTotals = el.toggleTotals.checked;
    saveSettings();
    render();
  });

  el.toggleFeedback.addEventListener("change", () => {
    state.settings.feedback = el.toggleFeedback.checked;
    if (!state.settings.feedback) el.strategyFeedback.hidden = true;
    saveSettings();
  });

  el.selectMode.addEventListener("change", () => {
    state.settings.practiceMode = el.selectMode.value;
    saveSettings();
    render();
  });

  el.rangeSpeed.addEventListener("input", () => {
    state.settings.dealSpeed = Number(el.rangeSpeed.value);
    el.speedValue.textContent = `${state.settings.dealSpeed}x`;
    saveSettings();
  });

  el.rangeVolume.addEventListener("input", () => {
    state.settings.volume = Number(el.rangeVolume.value) / 100;
    el.volumeValue.textContent = `${el.rangeVolume.value}%`;
    saveSettings();
  });

  // Preview the volume level when the slider is released
  el.rangeVolume.addEventListener("change", () => playDealSound());

  el.btnDeal.addEventListener("click", deal);
  el.btnHit.addEventListener("click", hit);
  el.btnStand.addEventListener("click", stand);
  el.btnDouble.addEventListener("click", doubleDown);
  el.btnSplit.addEventListener("click", split);

  el.balanceStat.addEventListener("click", () => {
    // Only between rounds, so an in-progress bet isn't wiped out
    if (state.phase !== "betting" && state.phase !== "ended") return;
    state.balance = SETTINGS.startBalance;
    setMessage(`Balance reset to $${SETTINGS.startBalance}`);
    api.saveBalance(state.balance);
    render();
  });

  el.accuracyStat.addEventListener("click", () => {
    // Resets only the running session counter — database history is untouched
    state.stats.correct = 0;
    state.stats.total = 0;
    renderStats();
  });

  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("pointerdown", unlockAudio);
  document.addEventListener("keydown", unlockAudio);
}

function onKeyDown(e) {
  if (e.key === "Escape") {
    if (isMistakesOpen()) closeMistakes();
    else if (isSettingsOpen()) closeSettings();
    else closeChart();
    return;
  }

  if (isTypingTarget(e.target)) return;

  // A modal takes over the keyboard completely
  if (isSettingsOpen() || isMistakesOpen()) return;

  const key = e.key.toLowerCase();
  if (key === "c") {
    toggleChart();
    return;
  }

  // The chart covers the whole table — no blind play behind it
  if (isChartOpen()) return;

  if (key === "m") {
    openMistakes();
    return;
  }

  // Arrows and Space scroll the page by default — block that
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
    e.preventDefault();
  }

  if (state.phase === "playing") {
    switch (e.key) {
      case "ArrowUp": hit(); break;
      case "ArrowLeft": stand(); break;
      case "ArrowDown": split(); break;
      case "ArrowRight": doubleDown(); break;
    }
  } else if (
    (state.phase === "betting" || state.phase === "ended") &&
    [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
  ) {
    deal();
  }
}

/* ---------- Start ---------- */

loadSettings();
initChart();
initMistakes();
initEvents();
initAudio();
state.shoe = buildShoe(SETTINGS.decks);
render();
renderStats();
updateChartSummary();
setMessage("Press Space to deal");
loadServerState();
loadMistakes();
