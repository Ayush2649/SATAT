import { chimeOn } from "@/lib/focus/alert";
import { displayNotification } from "@/lib/notifications/display";

/**
 * The sound, buzz and note when a rest ends. iPhones only allow sound that a
 * tap has unlocked, so the sound is made ready by the tick that starts the rest.
 */
let audio: AudioContext | null = null;

export function readyRestSound(): void {
  try {
    const Ctx: typeof AudioContext | undefined = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!Ctx) return;
    if (!audio || audio.state === "closed") audio = new Ctx();
    if (audio.state !== "running") void audio.resume().catch(() => {});
  } catch { /* sound unavailable; the bar still shows the rest is over */ }
}

export function closeRestSound(): void {
  const ctx = audio;
  audio = null;
  if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
}

/** One soft note for a set, two rising ones when an exercise is finished. */
export function chimeSet(big: boolean): void {
  try { if (audio?.state === "running") chimeOn(audio, big ? [587, 784] : [698], 0.11, big ? 0.1 : 0.05); } catch { /* sound blocked */ }
}

/** Three soft rising notes when a workout is finished. */
export function chimeFinish(): void {
  try { if (audio?.state === "running") chimeOn(audio, [523, 659, 784], 0.13, 0.14); } catch { /* sound blocked */ }
}

export function alertRestOver(next: string | null): void {
  try { navigator.vibrate?.([120, 80, 120]); } catch { /* not supported */ }
  try { if (audio?.state === "running") chimeOn(audio, [660, 880]); } catch { /* sound blocked */ }
  // Only when the app is not on screen; otherwise the bar already says it.
  if (document.visibilityState !== "hidden") return;
  void displayNotification({
    title: "Rest over",
    body: next ? `Next: ${next}.` : "Time for your next set.",
    url: "/dashboard/workout",
    tag: "satat-rest",
  }).catch(() => {});
}
