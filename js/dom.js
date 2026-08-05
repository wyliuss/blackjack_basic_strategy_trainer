/* Every element the app touches, looked up once. */

const id = (name) => document.getElementById(name);

export const el = {
  // Top bar
  balance: id("balance"),
  balanceStat: id("balance-stat"),
  accuracy: id("accuracy"),
  accuracyStat: id("accuracy-stat"),
  streak: id("streak"),
  shoeCount: id("shoe-count"),
  shoeStat: id("shoe-stat"),
  btnMistakes: id("btn-mistakes"),
  btnChart: id("btn-chart"),
  btnSettings: id("btn-settings"),

  // Table
  shoe: id("shoe"),
  dealerCards: id("dealer-cards"),
  dealerScore: id("dealer-score"),
  playerHands: id("player-hands"),
  message: id("message"),
  strategyFeedback: id("strategy-feedback"),

  // Controls
  dealPanel: id("deal-panel"),
  actionPanel: id("action-panel"),
  btnDeal: id("btn-deal"),
  btnHit: id("btn-hit"),
  btnStand: id("btn-stand"),
  btnDouble: id("btn-double"),
  btnSplit: id("btn-split"),

  // Chart drawer
  chartDrawer: id("chart-drawer"),
  chartContent: id("chart-content"),
  chartAllTime: id("chart-alltime"),
  chartHint: id("chart-hint"),
  btnCloseChart: id("btn-close-chart"),
  btnAccOverlay: id("btn-acc-overlay"),
  btnClearDrill: id("btn-clear-drill"),
  btnSelectWeak: id("btn-select-weak"),
  weakThreshold: id("weak-threshold"),

  // Mistake log
  mistakesBackdrop: id("mistakes-backdrop"),
  btnCloseMistakes: id("btn-close-mistakes"),
  mistakeList: id("mistake-list"),

  // Settings
  settingsBackdrop: id("settings-backdrop"),
  btnCloseSettings: id("btn-close-settings"),
  toggleTotals: id("toggle-totals"),
  toggleFeedback: id("toggle-feedback"),
  selectMode: id("select-mode"),
  rangeSpeed: id("range-speed"),
  speedValue: id("speed-value"),
  rangeVolume: id("range-volume"),
  volumeValue: id("volume-value"),
  btnResetHistory: id("btn-reset-history"),
};

/** True while the user is typing in a form control */
export function isTypingTarget(target) {
  return target instanceof HTMLElement && target.matches("input, select, textarea");
}
