"use strict";
/* Quick chart verification — run: node test_strategy.js */
const fs = require("fs");
eval(fs.readFileSync("js/strategy.js", "utf8") + "\nglobalThis.getOptimalAction = getOptimalAction;");
const getOptimalAction = globalThis.getOptimalAction;

const C = (rank) => ({ rank: String(rank), suit: "♠" });
const ALL = { canDouble: true, canSplit: true, canSurrender: true, das: true };
const NOOPT = { canDouble: false, canSplit: false, canSurrender: false, das: true };

let failed = 0;
function t(desc, cards, up, opts, expected) {
  const got = getOptimalAction(cards.map(C), C(up), opts);
  if (got !== expected) {
    failed++;
    console.log(`FAIL ${desc}: expected ${expected}, got ${got}`);
  }
}

// Hard totals
t("17 vs A stand", ["10", "7"], "A", ALL, "stand");
t("16 vs 10 surrender", ["10", "6"], "10", ALL, "surrender");
t("16 vs 9 surrender", ["9", "7"], "9", ALL, "surrender");
t("16 vs A surrender", ["10", "6"], "A", ALL, "surrender");
t("16 vs 10 no-sur hit", ["10", "6"], "10", NOOPT, "hit");
t("16 vs 6 stand", ["10", "6"], "6", ALL, "stand");
t("15 vs 10 surrender", ["10", "5"], "10", ALL, "surrender");
t("15 vs 9 hit", ["10", "5"], "9", ALL, "hit");
t("14 vs 2 stand", ["10", "4"], "2", ALL, "stand");
t("13 vs 7 hit", ["10", "3"], "7", ALL, "hit");
t("12 vs 2 hit", ["10", "2"], "2", ALL, "hit");
t("12 vs 3 hit", ["10", "2"], "3", ALL, "hit");
t("12 vs 4 stand", ["10", "2"], "4", ALL, "stand");
t("12 vs 6 stand", ["10", "2"], "6", ALL, "stand");
t("12 vs 7 hit", ["10", "2"], "7", ALL, "hit");
t("11 vs A double", ["6", "5"], "A", ALL, "double");
t("11 vs 2 double", ["6", "5"], "2", ALL, "double");
t("11 no-double hit", ["6", "5"], "5", NOOPT, "hit");
t("10 vs 9 double", ["6", "4"], "9", ALL, "double");
t("10 vs 10 hit", ["6", "4"], "10", ALL, "hit");
t("10 vs A hit", ["6", "4"], "A", ALL, "hit");
t("9 vs 2 hit", ["5", "4"], "2", ALL, "hit");
t("9 vs 3 double", ["5", "4"], "3", ALL, "double");
t("9 vs 6 double", ["5", "4"], "6", ALL, "double");
t("9 vs 7 hit", ["5", "4"], "7", ALL, "hit");
t("8 vs 6 hit", ["5", "3"], "6", ALL, "hit");
t("multi-card 16 vs 10 hit (no surrender)", ["5", "5", "6"], "10", NOOPT, "hit");

// Soft totals
t("A9 vs 6 stand", ["A", "9"], "6", ALL, "stand");
t("A8 vs 6 double", ["A", "8"], "6", ALL, "double");
t("A8 vs 6 no-double stand", ["A", "8"], "6", NOOPT, "stand");
t("A8 vs 5 stand", ["A", "8"], "5", ALL, "stand");
t("A7 vs 2 double", ["A", "7"], "2", ALL, "double");
t("A7 vs 6 double", ["A", "7"], "6", ALL, "double");
t("A7 vs 6 no-double stand", ["A", "7"], "6", NOOPT, "stand");
t("A7 vs 7 stand", ["A", "7"], "7", ALL, "stand");
t("A7 vs 9 hit", ["A", "7"], "9", ALL, "hit");
t("A6 vs 2 hit", ["A", "6"], "2", ALL, "hit");
t("A6 vs 3 double", ["A", "6"], "3", ALL, "double");
t("A5 vs 3 hit", ["A", "5"], "3", ALL, "hit");
t("A5 vs 4 double", ["A", "5"], "4", ALL, "double");
t("A4 vs 4 double", ["A", "4"], "4", ALL, "double");
t("A3 vs 4 hit", ["A", "3"], "4", ALL, "hit");
t("A3 vs 5 double", ["A", "3"], "5", ALL, "double");
t("A2 vs 5 double", ["A", "2"], "5", ALL, "double");
t("A2 vs 6 double", ["A", "2"], "6", ALL, "double");
t("A2 vs 7 hit", ["A", "2"], "7", ALL, "hit");
t("soft 18 3-card vs 6 stand (no double)", ["A", "3", "4"], "6", NOOPT, "stand");

// Pairs
t("AA vs A split", ["A", "A"], "A", ALL, "split");
t("AA vs 10 split", ["A", "A"], "10", ALL, "split");
t("TT vs 6 stand", ["10", "K"], "6", ALL, "stand");
t("99 vs 6 split", ["9", "9"], "6", ALL, "split");
t("99 vs 7 stand", ["9", "9"], "7", ALL, "stand");
t("99 vs 8 split", ["9", "9"], "8", ALL, "split");
t("99 vs 9 split", ["9", "9"], "9", ALL, "split");
t("99 vs 10 stand", ["9", "9"], "10", ALL, "stand");
t("99 vs A stand", ["9", "9"], "A", ALL, "stand");
t("88 vs 10 split (not surrender)", ["8", "8"], "10", ALL, "split");
t("88 vs A split", ["8", "8"], "A", ALL, "split");
t("88 vs 10 no-split surrender", ["8", "8"], "10", { ...ALL, canSplit: false }, "surrender");
t("77 vs 7 split", ["7", "7"], "7", ALL, "split");
t("77 vs 8 hit", ["7", "7"], "8", ALL, "hit");
t("66 vs 2 split (DAS)", ["6", "6"], "2", ALL, "split");
t("66 vs 2 no-DAS hit", ["6", "6"], "2", { ...ALL, das: false }, "hit");
t("66 vs 6 split", ["6", "6"], "6", ALL, "split");
t("66 vs 7 hit", ["6", "6"], "7", ALL, "hit");
t("55 vs 6 double (never split)", ["5", "5"], "6", ALL, "double");
t("55 vs 10 hit", ["5", "5"], "10", ALL, "hit");
t("44 vs 4 hit", ["4", "4"], "4", ALL, "hit");
t("44 vs 5 split (DAS)", ["4", "4"], "5", ALL, "split");
t("44 vs 6 split (DAS)", ["4", "4"], "6", ALL, "split");
t("33 vs 2 split (DAS)", ["3", "3"], "2", ALL, "split");
t("33 vs 7 split", ["3", "3"], "7", ALL, "split");
t("33 vs 8 hit", ["3", "3"], "8", ALL, "hit");
t("22 vs 3 split (DAS)", ["2", "2"], "3", ALL, "split");
t("22 vs 4 split", ["2", "2"], "4", ALL, "split");

console.log(failed === 0 ? "ALL TESTS PASSED" : `${failed} TESTS FAILED`);
process.exit(failed === 0 ? 0 : 1);
