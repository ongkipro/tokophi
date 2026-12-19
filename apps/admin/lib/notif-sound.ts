"use client";

// The two notification sounds, synthesised with the Web Audio API: no audio files to ship or cache.
//
//  · "order": two bright rising notes, twice. Meant to be recognised across a room: money came in.
//  · "other": one short soft note. Something needs a look, nothing urgent.
//
// Browsers refuse audio before the user has interacted with the page. `armSound()` is called from the
// first pointer or key event; until then `playSound` does nothing, silently, which is the honest
// behaviour (a queued sound that fires minutes later on the first click would be worse).
import { parseSound, type SoundPrefs } from "@/lib/notif-feed";

export const SOUND_KEY = "tokophi.notif.sound";

let ctx: AudioContext | null = null;

export function armSound() {
  if (ctx || typeof window === "undefined") return;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
}

export function readSoundPrefs(): SoundPrefs {
  try {
    return parseSound(window.localStorage.getItem(SOUND_KEY));
  } catch {
    return parseSound(null);
  }
}

function note(c: AudioContext, freq: number, start: number, length: number, volume: number, type: OscillatorType) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  // A short attack and an exponential tail: a bell, not a beep.
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(c.destination);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** Plays a sound now. `force` skips the per-kind switch (the "Coba suara" buttons). */
export function playSound(kind: "order" | "other", prefs: SoundPrefs = readSoundPrefs(), force = false): boolean {
  if (!ctx) return false;
  if (!force && !prefs[kind]) return false;
  if (prefs.volume <= 0) return false;
  if (ctx.state === "suspended") void ctx.resume();
  const t = ctx.currentTime + 0.02;
  const v = prefs.volume * 0.5;
  if (kind === "order") {
    for (const offset of [0, 0.42]) {
      note(ctx, 1046.5, t + offset, 0.22, v, "triangle"); // C6
      note(ctx, 1568, t + offset + 0.12, 0.36, v, "triangle"); // G6
    }
  } else {
    note(ctx, 659.25, t, 0.3, v * 0.8, "sine"); // E5
  }
  return true;
}
