import type { ExerciseLog, SetLog } from "@/types";
import { EXERCISE_LIST, exerciseWords, findExerciseGuide, normalizeExerciseName } from "@/lib/workouts/exerciseGuides";
import { DEFAULT_HOLD_SECONDS, hasWork, isTimedExercise, setSeconds } from "@/lib/workouts/sets";

export interface ExerciseSuggestion {
  name: string;
  /** The user has logged it before. */
  mine: boolean;
}

const LOADED = /\b(weighted|barbell|dumbbells?|db|kettlebells?|kb|cable|machine|smith|plate|vest)\b/i;

const spokenForm = (name: string) => exerciseWords(name).join(" ");
const GROUPS: Record<string, ExerciseFilter> = {
  chest: "Chest",
  lats: "Back", "middle back": "Back", "lower back": "Back", traps: "Back",
  shoulders: "Shoulders",
  biceps: "Arms", triceps: "Arms", forearms: "Arms",
  quadriceps: "Legs", hamstrings: "Legs", glutes: "Legs", calves: "Legs", abductors: "Legs", adductors: "Legs",
  abdominals: "Core",
};

export const EXERCISE_FILTERS = ["No equipment", "Chest", "Back", "Shoulders", "Arms", "Legs", "Core", "Cardio", "Stretches"] as const;
export type ExerciseFilter = (typeof EXERCISE_FILTERS)[number];

function filtersOf(e: (typeof EXERCISE_LIST)[number]): ExerciseFilter[] {
  const group = e.kind === "cardio" ? "Cardio" : e.kind === "stretch" ? "Stretches" : GROUPS[e.muscle];
  return [...(group ? [group] : []), ...(e.home ? ["No equipment" as const] : [])];
}

const NAMES = EXERCISE_LIST.map((e) => ({
  name: e.name,
  muscle: spokenForm(e.muscle),
  filters: filtersOf(e),
  keys: Array.from(new Set([e.name, ...e.aliases].map(normalizeExerciseName))),
  spoken: Array.from(new Set([e.name, ...e.aliases].map(spokenForm))),
}));

export const EXERCISE_NAMES: string[] = NAMES.map((e) => e.name);

const BODYWEIGHT_KEYS = new Set(
  EXERCISE_LIST.filter((e) => e.bodyweight).flatMap((e) => [e.name, ...e.aliases].map(normalizeExerciseName)),
);

/** True when the exercise is normally done with no added weight, so there is no kg to ask for. */
export function isBodyweightExercise(name: string): boolean {
  if (LOADED.test(name)) return false;
  return BODYWEIGHT_KEYS.has(normalizeExerciseName(name)) || isTimedExercise({ name });
}

/** The main muscle an exercise works ("Chest"), or "" when it is not one we know. */
export function mainMuscle(name: string): string {
  const muscle = findExerciseGuide(name)?.muscle ?? "";
  return muscle.charAt(0).toUpperCase() + muscle.slice(1);
}

/** How well a name fits what was typed: 0 is best, null is no match. */
function rank(forms: string[], query: string): number | null {
  const words = query.split(" ");
  let best: number | null = null;
  for (const form of forms) {
    const parts = form.split(" ");
    const r = form === query ? 0
      : form.startsWith(query) ? 1
      : words.every((w) => parts.some((p) => p.startsWith(w))) ? 2
      : null;
    if (r !== null && (best === null || r < best)) best = r;
  }
  return best;
}

/**
 * Exercises to offer while the user types, best match first and their own
 * before the rest. With nothing typed: their own, then the common ones. Typing
 * a muscle finds its exercises too; a filter keeps only one kind.
 */
export function suggestExercises(query: string, own: string[], limit = 8, filter?: ExerciseFilter): ExerciseSuggestion[] {
  const q = spokenForm(query);
  const seen = new Set<string>();
  const all: { name: string; mine: boolean; spoken: string[]; muscle: string; filters: ExerciseFilter[] }[] = [];
  for (const name of own) {
    const key = normalizeExerciseName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // A logged name also answers to the other names of the same exercise: "OHP" finds "Overhead Press".
    const known = NAMES.find((e) => e.keys.includes(key));
    all.push({ name, mine: true, spoken: [spokenForm(name), ...(known?.spoken ?? [])], muscle: known?.muscle ?? "", filters: known?.filters ?? [] });
  }
  for (const e of NAMES) {
    if (e.keys.some((k) => seen.has(k))) continue;
    e.keys.forEach((k) => seen.add(k));
    all.push({ ...e, mine: false });
  }
  return all
    .filter((e) => !filter || e.filters.includes(filter))
    .map((e, i) => ({ e, i, r: q ? rank(e.spoken, q) ?? (q.length > 2 && e.muscle.startsWith(q) ? 3 : null) : 0 }))
    .filter((x) => x.r !== null)
    .sort((a, b) => a.r! - b.r! || Number(b.e.mine) - Number(a.e.mine) || a.i - b.i)
    .slice(0, limit)
    .map(({ e }) => ({ name: e.name, mine: e.mine }));
}

/**
 * The same exercise under another name. Sets, numbers and ticks stay; only the
 * boxes change when the new exercise is measured another way (seconds instead
 * of reps, or kg where there was none). A name we do not know keeps its boxes.
 */
export function renameExercise(ex: ExerciseLog, typed: string): ExerciseLog {
  const name = typed.trim().replace(/\s+/g, " ");
  if (!name || name === ex.name) return ex;
  const renamed = { ...ex, name };
  if (ex.type === "cardio" || (ex.distance ?? 0) > 0) return renamed;

  const wasTimed = isTimedExercise(ex);
  const known = findExerciseGuide(name) !== null;
  const timed = isTimedExercise({ name }) || (wasTimed && !known);
  const weighted = known && !isBodyweightExercise(name);
  const noWeight = known && isBodyweightExercise(name);
  if (!timed && renamed.type === "isometric") delete renamed.type;
  renamed.sets = ex.sets.map((s) => {
    const set = { ...s };
    if (timed && !wasTimed) set.durationSeconds = set.reps;
    if (!timed && wasTimed) {
      set.reps = set.durationSeconds ?? set.reps;
      delete set.durationSeconds;
    }
    if (weighted && set.unit === "bodyweight") {
      set.unit = "kg";
      set.weight = set.weight ?? 0;
    } else if (noWeight && set.unit !== "bodyweight" && !set.weight) {
      set.unit = "bodyweight";
      delete set.weight;
    }
    return set;
  });
  return renamed;
}

/** A new exercise for the workout: last time's sets, unticked, or one empty set. */
export function buildExercise(name: string, last: SetLog[] | undefined, newId: () => string = () => crypto.randomUUID()): ExerciseLog {
  const done = (last ?? []).filter(hasWork);
  if (done.length > 0) return { id: newId(), name, sets: done.map((s) => ({ ...s, id: newId(), completed: false })) };
  const timed = isTimedExercise({ name });
  const base = { id: newId(), completed: false };
  const set: SetLog = timed
    ? { ...base, reps: DEFAULT_HOLD_SECONDS, unit: "bodyweight", durationSeconds: setSeconds({ reps: DEFAULT_HOLD_SECONDS }) }
    : isBodyweightExercise(name)
      ? { ...base, reps: 0, unit: "bodyweight" }
      : { ...base, reps: 0, weight: 0, unit: "kg" };
  return { id: newId(), name, sets: [set] };
}
