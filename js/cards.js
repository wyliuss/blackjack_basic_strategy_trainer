/* =========================================================
   Cards, hand math and the shoe — the single source of truth
   used by the game, the strategy engine and the odds engine.
   ========================================================= */

export const SUITS = ["♠", "♥", "♦", "♣"];
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

const TEN_RANKS = ["10", "J", "Q", "K"];

let cardSeq = 0;

export function nextCardId() {
  return ++cardSeq;
}

export function cardValue(card) {
  if (card.rank === "A") return 11;
  if (TEN_RANKS.includes(card.rank)) return 10;
  return parseInt(card.rank, 10);
}

/** Best total for the hand, plus whether an ace is still counted as 11 */
export function handTotals(cards) {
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
  return { total, soft: aces > 0 && total <= 21 };
}

export function isBlackjack(cards) {
  return cards.length === 2 && handTotals(cards).total === 21;
}

export function isBust(cards) {
  return handTotals(cards).total > 21;
}

export function cardLabel(card) {
  return `${card.rank}${card.suit}`;
}

export function handLabel(cards) {
  return cards.map(cardLabel).join(" ");
}

export function buildShoe(decks) {
  const shoe = [];
  for (let d = 0; d < decks; d++) {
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

/** A fresh card of a given blackjack value — used by the practice modes */
export function makeCardOfValue(v) {
  let rank;
  if (v === 11) rank = "A";
  else if (v === 10) rank = TEN_RANKS[Math.floor(Math.random() * TEN_RANKS.length)];
  else rank = String(v);
  return {
    rank,
    suit: SUITS[Math.floor(Math.random() * SUITS.length)],
    id: nextCardId(),
  };
}
