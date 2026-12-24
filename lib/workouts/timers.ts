/**
 * Workout clock and rest timer rules. Everything is worked out from clock
 * times, never by counting ticks, so a locked phone or a closed app cannot
 * make them drift.
 */

export const DEFAULT_REST_SECONDS = 90;
/** 0 is "off". */
export const REST_CHOICES = [0, 60, 90, 120, 180] as const;
export const REST_STEP_SECONDS = 15;
const REST_MAX_SECONDS = 600;

const MINUTE = 60_000;
/** Opened this long before the first set, a workout was only being looked at. */
const WARM_UP_MS = 20 * MINUTE;
/** This long after the last set, the workout was over and Finish was forgotten. */
const FORGOTTEN_MS = 20 * MINUTE;
/** Ticked faster than this, the sets were typed in afterwards, not timed. */
const MIN_MINUTES = 5;
const MIN_MINUTES_PER_SET = 0.5;

/** "1:05", or "1:01:05" from an hour. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** Whole seconds of rest left; 0 when it is over. */
export function restLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/** When the clock should count from, once the first set is ticked. */
export function startAfterFirstTick(startedAt: number | null, now: number): number {
  return startedAt === null || now - startedAt > WARM_UP_MS ? now : startedAt;
}

/** Minutes really spent, or null when the clock cannot know. */
export function finishedMinutes(t: {
  startedAt: number | null;
  lastTickAt: number | null;
  now: number;
  /** How many sets are being saved. */
  sets?: number;
}): number | null {
  if (t.startedAt === null || t.lastTickAt === null) return null;
  const end = t.now - t.lastTickAt > FORGOTTEN_MS ? t.lastTickAt : t.now;
  const minutes = Math.round((end - t.startedAt) / MINUTE);
  return minutes >= Math.max(MIN_MINUTES, (t.sets ?? 0) * MIN_MINUTES_PER_SET) ? minutes : null;
}

/** The rest length kept on this device. */
export function parseRestSeconds(raw: string | null): number {
  const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= REST_MAX_SECONDS ? n : DEFAULT_REST_SECONDS;
}
