import type { WorkoutSession, WorkoutTemplate } from "@/types";
import { exerciseKey as nameKey } from "@/lib/workouts/history";

/** Newest day first, and the latest saved first within a day. */
export function newestFirst(sessions: WorkoutSession[]): WorkoutSession[] {
  return [...sessions].sort(
    (a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0),
  );
}

/**
 * What changes in a saved workout when it is edited. When it was first saved
 * and the body weight that day stay as they were, and cardio that was taken
 * out is really taken out.
 */
export function editedWorkout<T extends Partial<WorkoutSession>>(before: WorkoutSession, edited: T): T {
  return {
    ...edited,
    createdAt: before.createdAt ?? edited.createdAt,
    cardioLogs: edited.cardioLogs ?? [],
    ...(before.bodyWeightKg ? { bodyWeightKg: before.bodyWeightKg } : {}),
  };
}

/** Ready-made workouts worth offering: not the ones already in the user's plan. */
export function starterChoices(plan: WorkoutTemplate[], starters: WorkoutTemplate[]): WorkoutTemplate[] {
  const planned = new Set(plan.map((t) => nameKey(t.name)));
  return starters.filter((t) => !planned.has(nameKey(t.name)));
}
