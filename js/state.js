/* =========================================================
   Table rules and the mutable game state, shared by all modules.
   ========================================================= */

export const SETTINGS = {
  decks: 6,
  startBalance: 100,
  fixedBet: 10,
  maxHands: 4,
  reshufflePenetration: 0.25, // reshuffle when less than 25% of the shoe remains
  dealerStepDelay: 600,       // ms between dealer cards (divided by deal speed)
  revealDelay: 600,           // pause before a blackjack round is settled
  maxMistakes: 20,            // how many wrong decisions the log keeps
};

export const state = {
  shoe: [],
  balance: SETTINGS.startBalance,
  dealerHand: [],
  dealerHoleHidden: true,
  holeFlipDone: false,
  hands: [],          // [{ cards, bet, done, doubled, fromSplit, splitAces, result }]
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
  mistakes: [],          // newest first: { at, hand, dealer, action, optimal }
};
