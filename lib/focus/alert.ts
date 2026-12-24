import { displayNotification, type LocalNotification } from "@/lib/notifications/display";

export function focusCompleteMessage(minutes: number, taskTitle?: string | null): LocalNotification {
  const task = taskTitle?.trim();
  return {
    title: "Focus session complete",
    body: task ? `${minutes} minutes on "${task}". Time for a short break.` : `${minutes} minutes done. Time for a short break.`,
    url: "/dashboard/tasks",
    tag: "satat-focus",
  };
}

export interface FocusAlertDeps {
  notify: (n: LocalNotification) => Promise<unknown>;
  vibrate: (pattern: number[]) => void;
  chime: () => void;
}

/** Two short tones. Browsers only allow sound after the user has tapped the page, which starting a timer is. */
function playChime() {
  const Ctx: typeof AudioContext | undefined =
    typeof window === "undefined" ? undefined : window.AudioContext ?? (window as any).webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  chimeOn(ctx, [660, 880]);
  setTimeout(() => void ctx.close().catch(() => {}), 1200);
}

/** Plays the tones one after another on a sound channel that is already open. */
export function chimeOn(ctx: AudioContext, tones: number[], spacing = 0.35, volume = 0.25) {
  tones.forEach((tone, i) => {
    const at = i * spacing;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = tone;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
    gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + at);
    osc.stop(ctx.currentTime + at + 0.32);
  });
}

const browserDeps = (): FocusAlertDeps => ({
  notify: n => displayNotification(n),
  vibrate: pattern => { if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(pattern); },
  chime: playChime,
});

/**
 * Tells the user a focus session ended: a system notification (when allowed), a vibration and a chime.
 * Each one is tried on its own, so a phone that blocks one still gets the others.
 */
export async function alertFocusComplete(minutes: number, taskTitle?: string | null, deps: FocusAlertDeps = browserDeps()) {
  try { deps.vibrate([200, 100, 200]); } catch { /* not supported */ }
  try { deps.chime(); } catch { /* sound blocked */ }
  try { await deps.notify(focusCompleteMessage(minutes, taskTitle)); } catch { /* notifications unavailable */ }
}
