/* Player preferences, persisted in localStorage. */

import { state } from "./state.js";
import { el } from "./dom.js";

const STORAGE_KEY = "bj-settings";
const PRACTICE_MODES = ["random", "soft", "hard", "pairs", "custom"];

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved) {
      if (typeof saved.showTotals === "boolean") state.settings.showTotals = saved.showTotals;
      if (typeof saved.dealSpeed === "number") state.settings.dealSpeed = saved.dealSpeed;
      if (typeof saved.volume === "number") state.settings.volume = saved.volume;
      if (typeof saved.feedback === "boolean") state.settings.feedback = saved.feedback;
      if (PRACTICE_MODES.includes(saved.practiceMode)) state.settings.practiceMode = saved.practiceMode;
    }
  } catch { /* ignore corrupted storage */ }
  syncSettingsUI();
}

export function syncSettingsUI() {
  el.toggleTotals.checked = state.settings.showTotals;
  el.toggleFeedback.checked = state.settings.feedback;
  el.selectMode.value = state.settings.practiceMode;
  el.rangeSpeed.value = state.settings.dealSpeed;
  el.speedValue.textContent = `${state.settings.dealSpeed}x`;
  el.rangeVolume.value = Math.round(state.settings.volume * 100);
  el.volumeValue.textContent = `${Math.round(state.settings.volume * 100)}%`;
}

export function saveSettings() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
}
