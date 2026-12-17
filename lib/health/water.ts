/** Water logged per day. Pure helpers shared by the route, Orbit and the Today card. */

export const WATER_GOAL_ML = 3000;
/** One glass. */
export const WATER_STEP_ML = 250;
/** Most a single request may add or remove, and the most one day can hold. */
export const WATER_MAX_CHANGE_ML = 2000;
export const WATER_MAX_DAY_ML = 10_000;

export const WATER_INPUT_MESSAGE = "Enter a whole number of millilitres, up to 2,000 at a time.";

/** A whole, non-zero change in ml within limits, or null. Negative removes (undo a glass). */
export function parseWaterChange(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^-?\d+$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n === 0 || Math.abs(n) > WATER_MAX_CHANGE_ML) return null;
  return n;
}

/** The day's new total after a change: never below zero, never above the daily cap. */
export function applyWaterChange(currentMl: number, changeMl: number): number {
  const current = Number.isFinite(currentMl) && currentMl > 0 ? Math.round(currentMl) : 0;
  return Math.min(WATER_MAX_DAY_ML, Math.max(0, current + changeMl));
}

export function waterProgress(ml: number, goal: number = WATER_GOAL_ML): number {
  if (!(goal > 0) || !(ml > 0)) return 0;
  return Math.min(100, Math.round((ml / goal) * 100));
}

/** 750 → "750 ml"; 1500 → "1.5 L"; 3000 → "3 L". */
export function formatWater(ml: number): string {
  if (ml < 1000) return `${Math.round(ml)} ml`;
  const litres = Math.round(ml / 10) / 100;
  return `${litres.toLocaleString("en-IN", { maximumFractionDigits: 2 })} L`;
}
