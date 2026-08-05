/* Card and win sound effects. Missing files simply mean no sound. */

import { state } from "./state.js";

let audioCtx = null;
let dealSoundBuffer = null;
let winSoundBuffer = null;

async function loadSound(url) {
  const res = await fetch(url);
  const data = await res.arrayBuffer();
  return audioCtx.decodeAudioData(data);
}

export async function initAudio() {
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
export function unlockAudio() {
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

export function playDealSound(delayMs = 0) {
  // Subtle pitch variation so consecutive cards don't sound robotic
  playSound(dealSoundBuffer, { delayMs, volume: 0.6, pitchVariation: 0.08 });
}

export function playWinSound() {
  playSound(winSoundBuffer, { volume: 0.5 });
}
