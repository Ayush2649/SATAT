import type { OrbitMood } from "@/components/orbit/OrbitHalo";

/** Set once someone has watched (or skipped) the reel. New name, so people who saw the old tour still get the reel once. */
export const REEL_SEEN_KEY = "satat_reel_v1";

export interface ReelScene {
  id: "today" | "fuel" | "train" | "orbit";
  label: string;
  durationMs: number;
  /** Big headline: a plain lead and a highlighted ending. */
  title: readonly [string, string];
  /** What Orbit says while the scene plays. */
  line: string;
  mood: OrbitMood;
}

export const REEL_SCENES: readonly ReelScene[] = [
  { id: "today", label: "Today", durationMs: 7000, mood: "happy", title: ["Your whole day,", "in one glance."], line: "Hi, I'm Orbit! Your plan, meals and workouts live right here." },
  { id: "fuel", label: "Fuel", durationMs: 7000, mood: "thinking", title: ["Snap your plate.", "Know it instantly."], line: "Point your camera at any meal. I'll name every dish and count it for you." },
  { id: "train", label: "Train", durationMs: 7000, mood: "insight", title: ["Every rep counts.", "Every PR, noticed."], line: "Log your sets as you lift. I'll spot your progress week to week." },
  { id: "orbit", label: "Orbit", durationMs: 7000, mood: "listening", title: ["Ask me anything.", "I know your week."], line: "My answers come from your own meals, workouts and sleep." },
];

export const REEL_TOTAL_MS = REEL_SCENES.reduce((sum, s) => sum + s.durationMs, 0);

/**
 * Scenes were first timed for 5 seconds; they now run 7, so every moment inside them
 * (a card landing, a tick, a pin) plays 1.4x later, giving people time to read each one.
 */
export const REEL_PACE = 1.4;

export type ReelSoundKind = "swoosh" | "tick" | "strike" | "shutter" | "blip" | "ding" | "tap" | "chime" | "send" | "receive" | "celebrate";

/**
 * When each sound plays: [scene, the on-screen moment's delay (as written in the scene, before pacing),
 * seconds into that moment's animation, sound]. Kept next to the scene timings in ProductTour.tsx.
 */
const CUE_SHEET: readonly [ReelScene["id"], number, number, ReelSoundKind][] = [
  ["today", 0.04, 0, "swoosh"],
  ["today", 1.2, 0.08, "tick"], ["today", 1.32, 0.05, "strike"],
  ["today", 1.75, 0.08, "tick"], ["today", 1.87, 0.05, "strike"],
  ["today", 2.3, 0.08, "tick"], ["today", 2.42, 0.05, "strike"],
  ["today", 2.95, 0.15, "receive"],
  ["fuel", 0.04, 0, "swoosh"],
  ["fuel", 0.2, 0.5, "shutter"],
  ["fuel", 1.75, 0.05, "blip"], ["fuel", 1.9, 0.05, "blip"], ["fuel", 2.05, 0.05, "blip"], ["fuel", 2.2, 0.05, "blip"],
  ["fuel", 3.6, 0.1, "ding"],
  ["train", 0.04, 0, "swoosh"],
  ["train", 0.9, 0, "tap"], ["train", 1.4, 0, "tap"], ["train", 1.9, 0, "tap"],
  ["train", 2.35, 0.1, "chime"],
  ["orbit", 0.04, 0, "swoosh"],
  ["orbit", 0.3, 0.05, "send"],
  ["orbit", 1.9, 0.1, "receive"],
];

export interface ReelCue { atMs: number; kind: ReelSoundKind }

/** Every sound, on the reel's own clock, in order. */
export const REEL_CUES: readonly ReelCue[] = CUE_SHEET.map(([id, delay, offset, kind]) => ({
  atMs: sceneStartMs(REEL_SCENES.findIndex(s => s.id === id)) + Math.round((delay * REEL_PACE + offset) * 1000),
  kind,
})).sort((a, b) => a.atMs - b.atMs);

/** Sounds whose moment falls after `fromMs` and on or before `toMs`: what the clock just passed. */
export function reelCuesBetween(fromMs: number, toMs: number): ReelCue[] {
  return REEL_CUES.filter(c => c.atMs > fromMs && c.atMs <= toMs);
}

export function sceneStartMs(index: number): number {
  return REEL_SCENES.slice(0, Math.max(0, index)).reduce((sum, s) => sum + s.durationMs, 0);
}

/** Which scene is playing after `elapsedMs`, and how far through it (0–1). */
export function reelPosition(elapsedMs: number): { index: number; progress: number; done: boolean } {
  const last = REEL_SCENES.length - 1;
  if (elapsedMs >= REEL_TOTAL_MS) return { index: last, progress: 1, done: true };
  let t = Math.max(0, elapsedMs);
  for (let i = 0; i < REEL_SCENES.length; i++) {
    const d = REEL_SCENES[i].durationMs;
    if (t < d) return { index: i, progress: t / d, done: false };
    t -= d;
  }
  return { index: last, progress: 1, done: true };
}
