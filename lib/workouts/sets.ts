import type { ExerciseLog, SetLog } from "@/types";
import { generateId } from "@/lib/utils";

/**
 * How one set is read, written and compared. Every screen (and the AI review)
 * goes through here, so a plank is always seconds and a pull-up is never "0kg".
 */

type SetFacts = {
  reps?: number | string | null;
  weight?: number | string | null;
  unit?: string | null;
  durationSeconds?: number | null;
  distance?: number | null;
  distanceUnit?: string | null;
};
type ExerciseFacts = {
  name?: string;
  type?: string | null;
  distance?: number | null;
  distanceUnit?: string | null;
  sets?: SetFacts[];
};

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// Whole names only: "Plank Shoulder Taps" and "Side Plank Hip Dips" are counted, not held.
const HOLD_NAME =
  /^(?:(?:weighted|forearm|elbow|high|low|side|left|right|front|reverse|copenhagen|rkc|knee|kneeling|star)\s+)*planks?(?:\s+holds?)?$|^wall\s*sits?(?:\s+holds?)?$|\b(?:dead|active|passive|flexed[\s-]arm)\s+hangs?$|^l[\s-]?sits?(?:\s+holds?)?$|^hollow(?:\s+body)?(?:\s+holds?)?$|^superman\s+holds?$|\bstretch(?:es)?$|^child.?s\s+pose$|^cobra(?:\s+pose)?$|^downward(?:\s+facing)?\s+dog$/i;

export const DEFAULT_HOLD_SECONDS = 30;
/** Below this, a number saved without seconds on an old hold counted the holds, not the seconds. */
const MIN_LEGACY_SECONDS = 5;

export function isTimedExercise(ex: ExerciseFacts): boolean {
  if (ex.type === "cardio" || num(ex.distance) > 0) return false;
  if (ex.type === "isometric") return true;
  // Even 0 counts: it is a hold whose seconds were just cleared.
  if ((ex.sets ?? []).some((s) => s?.durationSeconds != null)) return true;
  return HOLD_NAME.test((ex.name ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim());
}

/** Seconds held. Holds logged before seconds existed kept them in the reps field. */
export function setSeconds(set: SetFacts): number {
  const seconds = Math.round(num(set.durationSeconds));
  if (seconds > 0) return seconds;
  const reps = Math.round(num(set.reps));
  return reps >= MIN_LEGACY_SECONDS ? reps : 0;
}

/** Something was really done in this set. */
export function hasWork(set: SetFacts): boolean {
  return num(set.reps) > 0 || num(set.durationSeconds) > 0 || num(set.distance) > 0;
}

/** "60kg × 8", "BW × 8", "30 sec", "5 km", "12 reps". */
export function formatSet(set: SetFacts, ex: ExerciseFacts): string {
  if (ex.type === "cardio" || num(set.distance) > 0) {
    const distance = num(set.distance) || num(ex.distance);
    if (distance > 0) return `${distance} ${set.distanceUnit ?? ex.distanceUnit ?? "km"}`;
    const seconds = num(set.durationSeconds);
    return seconds > 0 ? `${seconds} sec` : "Done";
  }
  const weight = set.unit === "bodyweight" ? 0 : num(set.weight);
  const load = weight > 0 ? `${weight}${/^lb/i.test(set.unit ?? "") ? "lb" : "kg"}` : "";
  const reps = num(set.reps);
  if (isTimedExercise({ ...ex, sets: ex.sets ?? [set] })) {
    const seconds = setSeconds(set);
    const held = seconds > 0 ? `${seconds} sec` : `${reps || 1} ${reps > 1 ? "holds" : "hold"}`;
    return load ? `${load} × ${held}` : held;
  }
  if (load) return `${load} × ${reps}`;
  return set.unit === "bodyweight" ? `BW × ${reps}` : `${reps} ${reps === 1 ? "rep" : "reps"}`;
}

/** All of an exercise's sets on one line: "60kg × 9, 9, 8", "8, 7 reps", "30, 25 sec". */
export function lastTimeText(ex: ExerciseFacts): string {
  const sets = (ex.sets ?? []).filter(hasWork);
  if (setColumns(ex).amount === "distance") return sets.map((s) => formatSet(s, ex)).join(" · ");
  const timed = isTimedExercise(ex);
  const runs: { load: string; amounts: number[] }[] = [];
  for (const s of sets) {
    const amount = timed ? setSeconds(s) : num(s.reps);
    if (amount <= 0) continue;
    const weight = s.unit === "bodyweight" ? 0 : num(s.weight);
    const load = weight > 0 ? `${weight}${/^lb/i.test(s.unit ?? "") ? "lb" : "kg"}` : "";
    const run = runs[runs.length - 1];
    if (run && run.load === load) run.amounts.push(amount);
    else runs.push({ load, amounts: [amount] });
  }
  return runs
    .map(({ load, amounts }) => {
      const list = amounts.join(", ");
      const unit = timed ? " sec" : load ? "" : amounts.length === 1 && amounts[0] === 1 ? " rep" : " reps";
      return load ? `${load} × ${list}${unit}` : `${list}${unit}`;
    })
    .join(" · ");
}

/** Which boxes a set row needs: no kg box for bodyweight work, seconds for holds. */
export function setColumns(ex: ExerciseFacts): { weight: boolean; amount: "reps" | "seconds" | "distance" } {
  const sets = ex.sets ?? [];
  if (ex.type === "cardio" || sets.some((s) => num(s.distance) > 0)) return { weight: false, amount: "distance" };
  return {
    weight: sets.some((s) => s.unit !== "bodyweight"),
    amount: isTimedExercise(ex) ? "seconds" : "reps",
  };
}

/** The set to show for an exercise: the heaviest, then the most reps (or the longest hold). */
export function topSetOf(ex: ExerciseLog): SetLog | undefined {
  const timed = isTimedExercise(ex);
  const load = (s: SetLog) => (s.unit === "bodyweight" ? 0 : num(s.weight));
  const amount = (s: SetLog) => (timed ? setSeconds(s) : num(s.distance) || num(s.reps));
  return (ex.sets ?? []).reduce<SetLog | undefined>(
    (best, s) => (!best || load(s) > load(best) || (load(s) === load(best) && amount(s) > amount(best)) ? s : best),
    undefined,
  );
}

/**
 * The clean record of finished sets. Keeps seconds, distances, type and notes,
 * and never contains an undefined value (Firestore refuses those).
 */
export function toSavedExercises(exercises: ExerciseLog[]): ExerciseLog[] {
  return exercises.map((ex) => {
    const timed = isTimedExercise(ex);
    const sets = ex.sets.map((s): SetLog => {
      const seconds = timed ? setSeconds(s) : Math.round(num(s.durationSeconds));
      const distance = num(s.distance);
      return {
        id: s.id || generateId(),
        reps: timed && seconds > 0 ? seconds : Number(s.reps) || 0,
        weight: s.unit === "bodyweight" ? 0 : Number(s.weight) || 0,
        unit: s.unit || "kg",
        completed: true,
        ...(seconds > 0 ? { durationSeconds: seconds } : {}),
        ...(distance > 0 ? { distance, distanceUnit: s.distanceUnit || ex.distanceUnit || "km" } : {}),
      };
    });
    const type = ex.type || (timed ? "isometric" : "");
    const held = timed ? sets[0]?.durationSeconds ?? 0 : num(ex.duration);
    const distance = num(ex.distance);
    return {
      id: ex.id || generateId(),
      name: ex.name,
      sets,
      ...(type ? { type } : {}),
      ...(held > 0 ? { duration: held, durationUnit: timed ? "seconds" : ex.durationUnit || "seconds" } : {}),
      ...(distance > 0 ? { distance, distanceUnit: ex.distanceUnit || "km" } : {}),
      ...(ex.notes ? { notes: ex.notes } : {}),
    };
  });
}

/** What was actually done, as text, to tell whether an edit changed it. */
export function workSignature(s: {
  exercises?: ExerciseLog[];
  cardioLogs?: { activity: string; durationMinutes: number; distanceKm?: number }[];
}): string {
  return JSON.stringify([
    (s.exercises ?? []).map((e) => {
      const timed = isTimedExercise(e);
      return [
        e.name,
        (e.sets ?? []).map((x) => [
          (timed && setSeconds(x)) || Number(x.reps) || 0,
          x.unit === "bodyweight" ? 0 : Number(x.weight) || 0,
          x.unit,
          num(x.distance),
        ]),
      ];
    }),
    (s.cardioLogs ?? []).map((c) => [c.activity, c.durationMinutes, c.distanceKm ?? 0]),
  ]);
}
