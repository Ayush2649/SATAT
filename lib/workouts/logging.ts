import type { ExerciseLog, SetLog } from "@/types";
import { generateId } from "@/lib/utils";
import { hasWork } from "@/lib/workouts/sets";

/**
 * Pure rules for the Train logger, kept free of React so they can be tested.
 */

export const WEIGHT_MAX_KG = 1000;
export const REPS_MAX = 999;
export const BODY_WEIGHT_MIN_KG = 20;
export const BODY_WEIGHT_MAX_KG = 400;
export const DURATION_MIN = 5;
export const DURATION_MAX = 240;
export const DEFAULT_DURATION = 45;
export const CARDIO_DURATION_MAX = 600;
/** Used for calorie estimates when the user has not logged a body weight. */
export const FALLBACK_BODY_WEIGHT_KG = 70;
export const LBS_TO_KG = 0.45359237;

/** Weight field: 0–1000, decimals allowed (to 2 places). Blank or junk is 0. */
export function clampWeight(raw: string | number): number {
  const n = typeof raw === "number" ? raw : parseFloat(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(Math.min(WEIGHT_MAX_KG, n) * 100) / 100;
}

/** Reps field: whole numbers 0–999. */
export function clampReps(raw: string | number): number {
  const n = typeof raw === "number" ? raw : parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(REPS_MAX, Math.floor(n));
}

/** Body weight in kg, or null when blank or outside 20–400. */
export function parseBodyWeightKg(raw: string): number | null {
  const n = parseFloat(raw);
  if (!Number.isFinite(n) || n < BODY_WEIGHT_MIN_KG || n > BODY_WEIGHT_MAX_KG) return null;
  return Math.round(n * 10) / 10;
}

export function clampDuration(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_DURATION;
  return Math.min(DURATION_MAX, Math.max(DURATION_MIN, Math.round(n)));
}

/**
 * A new set after `last`: copies its weight only when a real weight was
 * entered (> 0), its reps only when > 0, and the seconds of a hold. Nothing is
 * invented.
 */
export function nextSetAfter(last: SetLog | undefined, id: string = generateId()): SetLog {
  const set: SetLog = {
    id,
    reps: last && last.reps > 0 ? last.reps : 0,
    unit: last?.unit || "kg",
    completed: false,
  };
  if (set.unit !== "bodyweight") {
    set.weight = last && (last.weight ?? 0) > 0 ? last.weight : 0;
  }
  if (last && (last.durationSeconds ?? 0) > 0) set.durationSeconds = last.durationSeconds;
  return set;
}

export interface SetCounts {
  total: number;
  /** Ticked, with something in them: exactly the sets that will be saved. */
  ticked: number;
  /** Not ticked, but reps are typed in: these would be lost if only ticked sets were saved. */
  untickedWithReps: number;
}

export function countSets(exercises: ExerciseLog[]): SetCounts {
  let total = 0;
  let ticked = 0;
  let untickedWithReps = 0;
  for (const ex of exercises) {
    for (const set of ex.sets ?? []) {
      total += 1;
      if (!hasWork(set)) continue;
      if (set.completed) ticked += 1;
      else untickedWithReps += 1;
    }
  }
  return { total, ticked, untickedWithReps };
}

export type FinishMode = "ticked" | "all-with-reps";

/**
 * The sets that get saved. "ticked" keeps only ticked sets; "all-with-reps"
 * also keeps unticked sets that have reps typed (they are saved as done).
 * Exercises left with no sets are dropped.
 */
export function selectSetsToSave(exercises: ExerciseLog[], mode: FinishMode): ExerciseLog[] {
  return exercises
    .map((ex) => ({
      ...ex,
      sets: (ex.sets ?? [])
        // An empty set is never saved, even if it was ticked by mistake.
        .filter((s) => hasWork(s) && (Boolean(s.completed) || mode === "all-with-reps"))
        .map((s) => ({ ...s, completed: true })),
    }))
    .filter((ex) => ex.sets.length > 0);
}

/** "3 of 24 sets aren't ticked." / "1 of 24 sets isn't ticked." */
export function untickedMessage(counts: SetCounts): string {
  const n = counts.untickedWithReps;
  return `${n} of ${counts.total} sets ${n === 1 ? "isn't" : "aren't"} ticked.`;
}

/**
 * A copy of past exercises for a new workout: fresh ids, nothing ticked, so
 * saving it creates a new record instead of touching the old one.
 */
export function cloneExercisesAsDraft(
  exercises: ExerciseLog[],
  idGenerator: () => string = generateId,
): ExerciseLog[] {
  return (exercises ?? []).map((ex) => ({
    ...ex,
    id: idGenerator(),
    sets: (ex.sets ?? []).map((s) => ({ ...s, id: idGenerator(), completed: false })),
  }));
}

/** Weighted volume in kg, or "—" when there is none (e.g. bodyweight-only). */
export function formatVolume(volumeKg: number): string {
  return volumeKg > 0 ? Math.round(volumeKg).toLocaleString("en-IN") : "—";
}

/** Voice sets said in lbs are stored in kg (1 decimal). Others pass through. */
export function voiceSetToKg(set: { weight?: number; unit: string }): {
  weight?: number;
  unit: "kg" | "bodyweight";
  convertedFromLbs: boolean;
} {
  if (set.unit === "bodyweight") return { unit: "bodyweight", convertedFromLbs: false };
  const w = set.weight != null && Number.isFinite(Number(set.weight)) ? Number(set.weight) : undefined;
  const isLbs = /^(lb|lbs|pounds?)$/i.test(set.unit || "");
  if (isLbs) {
    return {
      weight: w != null ? Math.round(w * LBS_TO_KG * 10) / 10 : undefined,
      unit: "kg",
      convertedFromLbs: w != null,
    };
  }
  return { weight: w, unit: "kg", convertedFromLbs: false };
}

/**
 * The session date the user picked, kept sane: blank input is ignored (null)
 * and future days snap back to today. Dates are local YYYY-MM-DD strings, so a
 * string compare is a date compare.
 */
export function sanitizeSessionDate(value: string, today: string): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value > today ? today : value;
}

/**
 * A background refresh may only replace the logger when the user has nothing
 * unsaved in it.
 */
export function canApplyRefreshToLogger(state: { hasUnsavedWork: boolean }): boolean {
  return !state.hasUnsavedWork;
}
