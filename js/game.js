"use strict";

/* =========================================================
   Blackjack — game logic
   Rules: 6 decks, dealer stands on all 17 (S17),
   blackjack pays 3:2, double on any 2 cards,
   double after split (DAS) allowed, split up to 4 hands,
   split aces get one card each, surrender first action only.
   ========================================================= */

const SETTINGS = {
  decks: 6,
  startBalance: 100,
  fixedBet: 10,
  maxHands: 4,
  reshufflePenetration: 0.25, // reshuffle when less than 25% of the shoe remains
};

const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

/* ---------- State ---------- */

const state = {
  shoe: [],
  balance: SETTINGS.startBalance,
  dealerHand: [],
  dealerHoleHidden: true,
  holeFlipDone: false,
  hands: [],          // [{ cards, bet, done, doubled, surrendered, fromSplit, splitAces, result }]
  activeHand: 0,
  phase: "betting",   // betting | playing | dealer | ended
  animatedCards: new Set(), // card ids that already played the deal animation
  settings: {
    showTotals: true,
    dealSpeed: 1,
    volume: 1,
    feedback: true,
    practiceMode: "random", // random | soft | hard | pairs | custom
  },
  stats: {           // current session (topbar, resettable)
    correct: 0,
    total: 0,
    streak: 0,
  },
  allTime: {         // full database history (shown in the chart)
    correct: 0,
    total: 0,
  },
  comboStats: new Map(), // "section|row|up" -> { correct, total }
};

let cardSeq = 0;

/* ---------- API (SQLite via server) ---------- */

function apiPost(url, body) {
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  }).catch(() => { /* offline — stats just won't persist */ });
}

async function loadServerState() {
  try {
    const res = await fetch("/api/state");
    const data = await res.json();
    state.balance = data.balance;
    state.allTime.correct = data.stats.correct;
    state.allTime.total = data.stats.total;
    state.stats.streak = data.stats.streak; // streak carries over between sessions
    state.comboStats = new Map(
      data.combos.map(c => [`${c.section}|${c.row}|${c.up}`, { correct: c.correct, total: c.total }])
    );
    renderStats();
    updateChartSummary();
    render();
  } catch { /* server API unavailable — play without persistence */ }
}

function saveBalance() {
  apiPost("/api/balance", { balance: state.balance });
}

/* ---------- Basic strategy evaluation ---------- */

const ACTION_LABELS = {
  hit: "Hit",
  stand: "Stand",
  double: "Double",
  split: "Split",
  surrender: "Surrender",
};

function onPlayerAction(action, hand, dealerUpCard) {
  const opts = {
    canDouble: hand.cards.length === 2 && state.balance >= hand.bet && !hand.splitAces,
    canSplit: canSplit(hand),
    canSurrender: hand.cards.length === 2 && !hand.fromSplit && state.hands.length === 1,
    das: true,
  };
  const optimal = getOptimalAction(hand.cards, dealerUpCard, opts);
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

  // Record the decision against its chart cell in the database
  const cell = chartCellForHand(hand);
  const key = `${cell.section}|${cell.row}|${cell.up}`;
  const combo = state.comboStats.get(key) || { correct: 0, total: 0 };
  combo.total++;
  if (correct) combo.correct++;
  state.comboStats.set(key, combo);
  apiPost("/api/decision", { ...cell, action, optimal, correct });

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

/* Which chart cell this hand belongs to — the way you'd read a real chart:
   a pair always goes to the pairs section (Y or N cell), then surrender,
   then soft/hard totals. */
function chartCellForHand(hand) {
  const up = cardValue(dealerUpCard());
  const cards = hand.cards;
  const { total, soft } = handTotals(cards);
  const isPair = cards.length === 2 && cardValue(cards[0]) === cardValue(cards[1]);

  if (isPair && canSplit(hand)) {
    return { section: "pairs", row: cardValue(cards[0]), up };
  }
  const canSur = cards.length === 2 && !hand.fromSplit && state.hands.length === 1;
  if (canSur && !soft && shouldSurrender(total, up)) {
    return { section: "surrender", row: total, up };
  }
  if (soft) {
    return { section: "soft", row: Math.min(Math.max(total, 13), 20), up };
  }
  return { section: "hard", row: Math.min(Math.max(total, 8), 17), up };
}

/* ---------- Sound ---------- */

let audioCtx = null;
let dealSoundBuffer = null;
let winSoundBuffer = null;

async function loadSound(url) {
  const res = await fetch(url);
  const data = await res.arrayBuffer();
  return audioCtx.decodeAudioData(data);
}

async function initAudio() {
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    [dealSoundBuffer, winSoundBuffer] = await Promise.all([
      loadSound("assets/sounds/card-deal.mp3"),
      loadSound("assets/sounds/win.mp3"),
    ]);
  } catch {
    dealSoundBuffer = winSoundBuffer = null; // no sound — the game still works
  }
}

/* Browsers keep the audio context suspended until a user gesture */
function unlockAudio() {
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
}

function playSound(buffer, { delayMs = 0, volume = 0.6, pitchVariation = 0 } = {}) {
  if (!audioCtx || !buffer) return;
  // currentTime is frozen while suspended, so scheduled sounds stay in sync after resume
  if (audioCtx.state === "suspended") audioCtx.resume();
  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = 1 - pitchVariation + Math.random() * pitchVariation * 2;
  const gain = audioCtx.createGain();
  gain.gain.value = volume * state.settings.volume;
  src.connect(gain).connect(audioCtx.destination);
  src.start(audioCtx.currentTime + delayMs / 1000);
}

function playDealSound(delayMs = 0) {
  // Subtle pitch variation so consecutive cards don't sound robotic
  playSound(dealSoundBuffer, { delayMs, volume: 0.6, pitchVariation: 0.08 });
}

function playWinSound() {
  playSound(winSoundBuffer, { volume: 0.5 });
}

/* ---------- Cards & shoe ---------- */

function buildShoe() {
  const shoe = [];
  for (let d = 0; d < SETTINGS.decks; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        shoe.push({ rank, suit });
      }
    }
  }
  // Fisher–Yates shuffle
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

function drawCard() {
  const card = state.shoe.pop();
  card.id = ++cardSeq;
  return card;
}

function cardValue(card) {
  if (card.rank === "A") return 11;
  if (["10", "J", "Q", "K"].includes(card.rank)) return 10;
  return parseInt(card.rank, 10);
}

function handTotals(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += cardValue(c);
    if (c.rank === "A") aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  const soft = aces > 0 && total <= 21;
  return { total, soft };
}

function isBlackjack(cards) {
  return cards.length === 2 && handTotals(cards).total === 21;
}

function isBust(cards) {
  return handTotals(cards).total > 21;
}

/* ---------- DOM ---------- */

const el = {
  balance: document.getElementById("balance"),
  balanceStat: document.getElementById("balance-stat"),
  accuracy: document.getElementById("accuracy"),
  accuracyStat: document.getElementById("accuracy-stat"),
  streak: document.getElementById("streak"),
  strategyFeedback: document.getElementById("strategy-feedback"),
  shoeCount: document.getElementById("shoe-count"),
  shoe: document.getElementById("shoe"),
  dealerCards: document.getElementById("dealer-cards"),
  dealerScore: document.getElementById("dealer-score"),
  playerHands: document.getElementById("player-hands"),
  message: document.getElementById("message"),
  dealPanel: document.getElementById("deal-panel"),
  actionPanel: document.getElementById("action-panel"),
  btnDeal: document.getElementById("btn-deal"),
  btnHit: document.getElementById("btn-hit"),
  btnStand: document.getElementById("btn-stand"),
  btnDouble: document.getElementById("btn-double"),
  btnSplit: document.getElementById("btn-split"),
  btnSurrender: document.getElementById("btn-surrender"),
  btnSettings: document.getElementById("btn-settings"),
  settingsBackdrop: document.getElementById("settings-backdrop"),
  btnCloseSettings: document.getElementById("btn-close-settings"),
  toggleTotals: document.getElementById("toggle-totals"),
  toggleFeedback: document.getElementById("toggle-feedback"),
  selectMode: document.getElementById("select-mode"),
  rangeSpeed: document.getElementById("range-speed"),
  speedValue: document.getElementById("speed-value"),
  rangeVolume: document.getElementById("range-volume"),
  volumeValue: document.getElementById("volume-value"),
};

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
      score.textContent = hand.surrendered ? "—" : scoreText(hand.cards);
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
    if ((state.phase === "playing" || state.phase === "dealer") && !hand.surrendered) {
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
    const hand = state.hands[state.activeHand];
    const canAfford = state.balance >= hand.bet;
    const twoCards = hand.cards.length === 2;
    el.btnDouble.disabled = !(twoCards && canAfford && !hand.splitAces);
    el.btnSplit.disabled = !canSplit(hand);
    el.btnSurrender.disabled = !(twoCards && !hand.fromSplit && state.hands.length === 1);
  }
}

function setMessage(text, cls = "") {
  el.message.textContent = text;
  el.message.className = "message" + (cls ? " " + cls : "");
}

/* ---------- Game flow ---------- */

function ensureShoe() {
  const minCards = SETTINGS.decks * 52 * SETTINGS.reshufflePenetration;
  if (state.shoe.length < minCards) {
    state.shoe = buildShoe();
    setMessage("Shoe reshuffled");
  }
}

/* ---------- Practice-mode dealing ---------- */

function makeCardOfValue(v) {
  let rank;
  if (v === 11) rank = "A";
  else if (v === 10) rank = ["10", "J", "Q", "K"][Math.floor(Math.random() * 4)];
  else rank = String(v);
  return { rank, suit: SUITS[Math.floor(Math.random() * 4)], id: ++cardSeq };
}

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
    v2 = cell.row - 11;
  } else if (cell.section === "pairs") {
    v1 = v2 = cell.row;
  } else {
    // hard & surrender rows: two non-ace, non-pair cards adding up to the total
    const t = cell.row;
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
    surrendered: false,
    fromSplit: false,
    splitAces: false,
    result: null,
  }];
  state.activeHand = 0;
  state.phase = "playing";
  setMessage("");
  el.strategyFeedback.hidden = true;

  const playerBJ = isBlackjack(state.hands[0].cards);
  const dealerBJ = isBlackjack(state.dealerHand);

  // Dealer peeks under an A or a 10-value upcard
  if (dealerBJ || playerBJ) {
    state.hands[0].done = true;
    finishRound();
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
  const hand = currentHand();
  onPlayerAction("stand", hand, dealerUpCard());
  hand.done = true;
  nextHandOrDealer();
  render();
}

function doubleDown() {
  const hand = currentHand();
  if (el.btnDouble.disabled) return;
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
    surrendered: false,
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

function surrender() {
  const hand = currentHand();
  if (el.btnSurrender.disabled) return;
  onPlayerAction("surrender", hand, dealerUpCard());
  hand.surrendered = true;
  hand.done = true;
  state.balance += hand.bet / 2;
  finishRound();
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

  const someoneAlive = state.hands.some(h => !isBust(h.cards) && !h.surrendered);
  const stepDelay = Math.round(600 / state.settings.dealSpeed);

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
    if (hand.surrendered) {
      hand.result = { text: "Surrendered", cls: "lose" };
      net -= hand.bet / 2;
      continue;
    }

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

  saveBalance();
  render();
}

/* ---------- Settings ---------- */

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("bj-settings"));
    if (saved) {
      if (typeof saved.showTotals === "boolean") state.settings.showTotals = saved.showTotals;
      if (typeof saved.dealSpeed === "number") state.settings.dealSpeed = saved.dealSpeed;
      if (typeof saved.volume === "number") state.settings.volume = saved.volume;
      if (typeof saved.feedback === "boolean") state.settings.feedback = saved.feedback;
      if (typeof saved.practiceMode === "string") state.settings.practiceMode = saved.practiceMode;
    }
  } catch { /* ignore corrupted storage */ }
  el.toggleTotals.checked = state.settings.showTotals;
  el.toggleFeedback.checked = state.settings.feedback;
  el.selectMode.value = state.settings.practiceMode;
  el.rangeSpeed.value = state.settings.dealSpeed;
  el.speedValue.textContent = `${state.settings.dealSpeed}x`;
  el.rangeVolume.value = Math.round(state.settings.volume * 100);
  el.volumeValue.textContent = `${Math.round(state.settings.volume * 100)}%`;
}

function saveSettings() {
  localStorage.setItem("bj-settings", JSON.stringify(state.settings));
}

function openSettings() {
  el.settingsBackdrop.hidden = false;
}

function closeSettings() {
  el.settingsBackdrop.hidden = true;
}

el.btnSettings.addEventListener("click", openSettings);
el.btnCloseSettings.addEventListener("click", closeSettings);
el.settingsBackdrop.addEventListener("click", (e) => {
  if (e.target === el.settingsBackdrop) closeSettings();
});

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

/* ---------- Events ---------- */

el.btnDeal.addEventListener("click", deal);
el.balanceStat.addEventListener("click", () => {
  // Only between rounds, so an in-progress bet isn't wiped out
  if (state.phase !== "betting" && state.phase !== "ended") return;
  state.balance = SETTINGS.startBalance;
  setMessage(`Balance reset to $${SETTINGS.startBalance}`);
  saveBalance();
  render();
});
el.accuracyStat.addEventListener("click", () => {
  // Resets only the running session counter — database history is untouched
  state.stats.correct = 0;
  state.stats.total = 0;
  renderStats();
});
el.btnHit.addEventListener("click", hit);
el.btnStand.addEventListener("click", stand);
el.btnDouble.addEventListener("click", doubleDown);
el.btnSplit.addEventListener("click", split);
el.btnSurrender.addEventListener("click", surrender);

document.addEventListener("keydown", (e) => {
  if (!el.settingsBackdrop.hidden) {
    if (e.key === "Escape") closeSettings();
    return;
  }

  // Arrows and Space scroll the page by default — block that
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
    e.preventDefault();
  }

  if (e.key === "c" || e.key === "C") {
    toggleChart();
    return;
  }

  if (state.phase === "playing") {
    switch (e.key) {
      case "ArrowUp": hit(); break;
      case "ArrowLeft": stand(); break;
      case "ArrowDown": split(); break;
      case "ArrowRight": doubleDown(); break;
      case "r": case "R": surrender(); break;
    }
  } else if (
    (state.phase === "betting" || state.phase === "ended") &&
    [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
  ) {
    deal();
  }
});

/* ---------- Start ---------- */

document.addEventListener("pointerdown", unlockAudio);
document.addEventListener("keydown", unlockAudio);

loadSettings();
initAudio();
loadServerState();
state.shoe = buildShoe();
render();
updateChartSummary();
setMessage("Press Space to deal");
