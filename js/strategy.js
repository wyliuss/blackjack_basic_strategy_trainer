"use strict";

/* =========================================================
   Perfect Basic Strategy — multi-deck, dealer stands on 17,
   double after split (DAS) allowed, late surrender available.
   Matches the standard chart:

   Hard:  17+ S | 13-16 S vs 2-6 else H | 12 S vs 4-6 else H
          11 D | 10 D vs 2-9 else H | 9 D vs 3-6 else H | 8- H
   Soft:  A9 S | A8 Ds vs 6 else S | A7 Ds vs 2-6, S vs 7-8, H vs 9-A
          A6 D vs 3-6 else H | A4-A5 D vs 4-6 else H | A2-A3 D vs 5-6 else H
   Pairs: AA always | TT never | 99 vs 2-6,8,9 | 88 always | 77 vs 2-7
          66 vs 2(DAS)-6 | 55 never | 44 vs 5-6 (DAS) | 22,33 vs 2(DAS)-7
   Surrender: hard 16 vs 9,10,A | hard 15 vs 10
   ========================================================= */

function bsCardValue(card) {
  if (card.rank === "A") return 11;
  if (["10", "J", "Q", "K"].includes(card.rank)) return 10;
  return parseInt(card.rank, 10);
}

function bsHandTotals(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += bsCardValue(c);
    if (c.rank === "A") aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 && total <= 21 };
}

/* Chart codes: "H" hit, "S" stand, "D" double else hit, "Ds" double else stand */

function hardAction(total, up) {
  if (total >= 17) return "S";
  if (total >= 13) return up <= 6 ? "S" : "H";
  if (total === 12) return up >= 4 && up <= 6 ? "S" : "H";
  if (total === 11) return "D";
  if (total === 10) return up <= 9 ? "D" : "H";
  if (total === 9) return up >= 3 && up <= 6 ? "D" : "H";
  return "H";
}

function softAction(total, up) {
  if (total >= 20) return "S";                       // A,9
  if (total === 19) return up === 6 ? "Ds" : "S";    // A,8
  if (total === 18) {                                // A,7
    if (up <= 6) return "Ds";
    if (up <= 8) return "S";
    return "H";
  }
  if (total === 17) return up >= 3 && up <= 6 ? "D" : "H";  // A,6
  if (total >= 15) return up >= 4 && up <= 6 ? "D" : "H";   // A,4 A,5
  if (total >= 13) return up >= 5 && up <= 6 ? "D" : "H";   // A,2 A,3
  return "H";                                        // soft 12 (unsplittable A,A)
}

function shouldSplit(pairValue, up, das) {
  switch (pairValue) {
    case 11: return true;                                   // A,A
    case 10: return false;                                  // T,T
    case 9:  return up <= 6 || up === 8 || up === 9;        // 9,9
    case 8:  return true;                                   // 8,8
    case 7:  return up <= 7;                                // 7,7
    case 6:  return up === 2 ? das : up <= 6;               // 6,6
    case 5:  return false;                                  // 5,5 — play as 10
    case 4:  return das && (up === 5 || up === 6);          // 4,4
    case 3:
    case 2:  return (up === 2 || up === 3) ? das : up <= 7; // 2,2 3,3
    default: return false;
  }
}

function shouldSurrender(total, up) {
  if (total === 16 && up >= 9) return true; // vs 9, 10, A
  if (total === 15 && up === 10) return true;
  return false;
}

/**
 * The single entry point: returns the optimal action for the current hand.
 *
 * @param {Array} cards - player's cards [{rank, suit}]
 * @param {Object} dealerUp - dealer's upcard {rank, suit}
 * @param {Object} opts - { canDouble, canSplit, canSurrender, das }
 * @returns {"hit"|"stand"|"double"|"split"|"surrender"}
 */
function getOptimalAction(cards, dealerUp, opts) {
  const up = bsCardValue(dealerUp);
  const { total, soft } = bsHandTotals(cards);
  const isPair = cards.length === 2 && bsCardValue(cards[0]) === bsCardValue(cards[1]);
  const das = opts.das !== false;

  // Pairs first — 8,8 vs 10 is a split, not a surrender
  if (isPair && opts.canSplit && shouldSplit(bsCardValue(cards[0]), up, das)) {
    return "split";
  }

  if (opts.canSurrender && !soft && shouldSurrender(total, up)) {
    return "surrender";
  }

  const code = soft ? softAction(total, up) : hardAction(total, up);
  if (code === "S") return "stand";
  if (code === "D") return opts.canDouble ? "double" : "hit";
  if (code === "Ds") return opts.canDouble ? "double" : "stand";
  return "hit";
}
