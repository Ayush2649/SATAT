import type { ReelSoundKind } from "./demoReel";

/** Remembers on this device whether the demo reel plays sound ("0" = muted). */
export const REEL_SOUND_KEY = "satat_reel_sound_v1";

export function reelSoundOn(): boolean {
  try { return localStorage.getItem(REEL_SOUND_KEY) !== "0"; } catch { return true; }
}
export function saveReelSoundOn(on: boolean) {
  try { localStorage.setItem(REEL_SOUND_KEY, on ? "1" : "0"); } catch { /* ignore */ }
}

export interface ReelSound {
  /** Start audio from inside a tap or key press (iPhone only allows it then). */
  unlock(): void;
  play(kind: ReelSoundKind): void;
  close(): void;
}

type Ctx = AudioContext;

/**
 * Small UI sounds made on the fly with Web Audio: nothing to download, nothing to license.
 * Quiet by design (the loudest peak is about a third of full volume), and silent until the
 * browser lets audio start. Sounds that would have played while audio was locked are dropped,
 * never queued, so nothing plays late.
 */
export function createReelSound(): ReelSound {
  let ctx: Ctx | null = null;
  let out: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;

  const ensure = (): Ctx | null => {
    if (ctx) return ctx;
    if (typeof window === "undefined") return null;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = 0.55;
      out.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    } catch { ctx = null; }
    return ctx;
  };

  /** A note that starts at `at` seconds from now, optionally gliding to `to` Hz. */
  const tone = (c: Ctx, freq: number, at: number, dur: number, gain: number, type: OscillatorType = "sine", to?: number) => {
    const t = c.currentTime + at;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur * 0.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(out!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  };

  /** Filtered noise: swooshes, the shutter, a pen stroke. The filter can sweep from `f0` to `f1`. */
  const hiss = (c: Ctx, at: number, dur: number, gain: number, type: BiquadFilterType, f0: number, f1 = f0, q = 1, attack = 0.005) => {
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  };

  const SOUNDS: Record<ReelSoundKind, (c: Ctx) => void> = {
    // A page sliding past.
    swoosh: c => hiss(c, 0, 0.32, 0.16, "bandpass", 450, 2400, 0.9, 0.1),
    // A task ticked off: a bright, rounded pop.
    tick: c => { tone(c, 880, 0, 0.12, 0.28, "sine", 1320); tone(c, 1760, 0.01, 0.06, 0.06); },
    // A pen striking through the task.
    strike: c => hiss(c, 0, 0.2, 0.12, "bandpass", 1600, 3600, 2.2, 0.03),
    // Camera shutter: two quick mechanical clicks and a soft body thump.
    shutter: c => {
      hiss(c, 0, 0.04, 0.42, "highpass", 2600);
      tone(c, 150, 0, 0.06, 0.18, "sine", 90);
      hiss(c, 0.075, 0.055, 0.3, "highpass", 2200);
    },
    // A dish found on the plate.
    blip: c => tone(c, 1320, 0, 0.07, 0.12),
    // Logged: a two-note bell.
    ding: c => { tone(c, 1318.5, 0, 0.75, 0.13); tone(c, 1975.5, 0.06, 0.6, 0.06); },
    // A set saved: a firm button press.
    tap: c => { tone(c, 320, 0, 0.07, 0.2, "triangle", 190); hiss(c, 0, 0.02, 0.05, "highpass", 3000); },
    // A personal best: a rising arpeggio.
    chime: c => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, f, i * 0.085, 0.55, 0.11, "triangle")),
    // A message going out.
    send: c => { hiss(c, 0, 0.18, 0.08, "highpass", 900, 3200); tone(c, 620, 0, 0.09, 0.07, "sine", 940); },
    // A message or notification coming in.
    receive: c => { tone(c, 660, 0, 0.14, 0.16, "sine", 990); tone(c, 1320, 0.07, 0.12, 0.05); },
    // The finale.
    celebrate: c => {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(c, f, i * 0.07, 0.8, 0.09, "triangle"));
      hiss(c, 0.3, 0.6, 0.04, "highpass", 6000, 9000);
    },
  };

  return {
    unlock() {
      const c = ensure();
      if (c && c.state === "suspended") void c.resume().catch(() => {});
    },
    play(kind) {
      const c = ensure();
      if (!c || !out) return;
      if (c.state !== "running") { void c.resume().catch(() => {}); return; }
      try { SOUNDS[kind](c); } catch { /* a missing audio feature never breaks the reel */ }
    },
    close() {
      void ctx?.close().catch(() => {});
      ctx = null; out = null; noiseBuf = null;
    },
  };
}
