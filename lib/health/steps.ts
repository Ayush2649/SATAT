// Pure step rules. No Firebase or Next imports: client components use this file.

export const STEP_GOAL = 8000;
export const MAX_STEPS = 200000;
export const WATCH_DAY_MESSAGE = "Today's steps come from your watch.";
export const STEPS_INPUT_MESSAGE = "Enter a whole number of steps from 0 to 200,000.";

export type StepSource = "watch" | "manual";

export interface DaySteps {
  date: string;
  steps: number;
  source: StepSource | null;
  updatedAt: number | null;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

/** Today's calendar date in India, as YYYY-MM-DD. */
export function todayIST(now: number = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Strict YYYY-MM-DD that is a real calendar date. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** The date part of an incoming value, or today in India when it isn't a date. */
export function cleanDate(value: unknown, now: number = Date.now()): string {
  const head = typeof value === "string" ? value.trim().slice(0, 10) : "";
  // Nothing later than tomorrow: a phone on another calendar can send year 2569.
  if (!isIsoDate(head) || head > todayIST(now + DAY_MS)) return todayIST(now);
  return head;
}

/** A whole number of steps from 0 to MAX_STEPS, or null. */
export function parseSteps(value: unknown): number | null {
  let n: number;
  if (typeof value === "number") n = value;
  else if (typeof value === "string" && /^\d{1,7}$/.test(value.trim())) n = Number(value.trim());
  else return null;
  if (!Number.isInteger(n) || n < 0 || n > MAX_STEPS) return null;
  return n;
}

/**
 * A step count sent by a watch or phone: a real number (decimals are rounded),
 * 0 to MAX_STEPS. Empty text, booleans and lists are not zero steps.
 */
export function parseWatchSteps(value: unknown): number | null {
  let n: number;
  if (typeof value === "number") n = value;
  else if (typeof value === "string" && /^\d{1,7}(\.\d+)?$/.test(value.trim())) n = Number(value.trim());
  else return null;
  if (!Number.isFinite(n)) return null;
  n = Math.round(n);
  return n >= 0 && n <= MAX_STEPS ? n : null;
}

/** Records written before `source` existed came from the sync link only. */
export function sourceOf(record: { steps?: unknown; source?: unknown } | undefined | null): StepSource | null {
  if (!record || record.steps == null) return null;
  return record.source === "manual" ? "manual" : "watch";
}

export function canEditManually(source: StepSource | null): boolean {
  return source !== "watch";
}

export function stepProgress(steps: number, goal: number = STEP_GOAL): { percent: number; reached: boolean } {
  const safe = Number.isFinite(steps) && steps > 0 ? steps : 0;
  const reached = goal > 0 && safe >= goal;
  const percent = reached ? 100 : goal > 0 ? Math.floor((safe / goal) * 100) : 0;
  return { percent, reached };
}
