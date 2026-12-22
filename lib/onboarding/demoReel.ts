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
  { id: "today", label: "Today", durationMs: 5000, mood: "happy", title: ["Your whole day,", "in one glance."], line: "Hi, I'm Orbit! Your plan, meals and workouts live right here." },
  { id: "fuel", label: "Fuel", durationMs: 5000, mood: "thinking", title: ["Snap your plate.", "Know it instantly."], line: "Point your camera at any meal. I'll name every dish and count it for you." },
  { id: "train", label: "Train", durationMs: 5000, mood: "insight", title: ["Every rep counts.", "Every PR, noticed."], line: "Log your sets as you lift. I'll spot your progress week to week." },
  { id: "orbit", label: "Orbit", durationMs: 5000, mood: "listening", title: ["Ask me anything.", "I know your week."], line: "My answers come from your own meals, workouts and sleep." },
];

export const REEL_TOTAL_MS = REEL_SCENES.reduce((sum, s) => sum + s.durationMs, 0);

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
