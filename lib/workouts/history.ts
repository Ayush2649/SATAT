import type { SetLog, WorkoutSession } from "@/types";

/** Exercise names are matched case- and space-insensitively. */
export function exerciseKey(name: string): string {
  return (name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * The sets the user actually logged the last time they did each exercise.
 * Sessions may arrive in any order; the newest date (then createdAt) wins.
 * Only real history counts: in-progress sessions and empty sets are ignored.
 */
export function buildLastSetsByExercise(
  sessions: WorkoutSession[],
  excludeDate?: string,
): Map<string, SetLog[]> {
  const sorted = [...sessions]
    .filter((s) => s && s.status !== "in-progress" && (!excludeDate || s.date !== excludeDate))
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));

  const last = new Map<string, SetLog[]>();
  for (const session of sorted) {
    for (const ex of session.exercises ?? []) {
      const key = exerciseKey(ex.name);
      if (!key || last.has(key)) continue;
      const sets = (ex.sets ?? []).filter((s) => (s.reps || 0) > 0 || (s.weight || 0) > 0);
      if (sets.length > 0) last.set(key, sets);
    }
  }
  return last;
}

/** The set to compare against: same position last time, or the last set logged. */
export function previousSetFor(lastSets: SetLog[] | undefined, setIndex: number): SetLog | undefined {
  if (!lastSets || lastSets.length === 0) return undefined;
  return lastSets[setIndex] ?? lastSets[lastSets.length - 1];
}

export function formatPreviousSet(set: SetLog | undefined): string {
  if (!set) return "—";
  if (set.unit === "bodyweight" || !(set.weight && set.weight > 0)) return `BW × ${set.reps || 0}`;
  const unit = set.unit === "lbs" ? "lb" : "kg";
  return `${set.weight}${unit} × ${set.reps || 0}`;
}
