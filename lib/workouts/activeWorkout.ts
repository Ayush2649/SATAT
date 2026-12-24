import type { ExerciseLog } from "@/types";
import { countSets } from "@/lib/workouts/logging";
import { setColumns } from "@/lib/workouts/sets";

/** Where the user is in the workout they are doing now. */

export function workoutProgress(exercises: ExerciseLog[]): { done: number; total: number } {
  const { ticked, total } = countSets(exercises);
  return { done: ticked, total };
}

export function isExerciseDone(ex: ExerciseLog): boolean {
  return ex.sets.length > 0 && ex.sets.every((s) => s.completed);
}

/**
 * The set to do now: the next unticked one in the exercise used last, else the
 * first unticked one in the workout. Null when everything is ticked.
 */
export function activeSet(
  exercises: ExerciseLog[],
  lastUsedExerciseId: string | null,
): { exerciseId: string; exerciseName: string; setId: string; number: number } | null {
  const used = exercises.find((e) => e.id === lastUsedExerciseId);
  for (const ex of used ? [used, ...exercises] : exercises) {
    const index = ex.sets.findIndex((s) => !s.completed);
    if (index >= 0) return { exerciseId: ex.id, exerciseName: ex.name, setId: ex.sets[index].id, number: index + 1 };
  }
  return null;
}

/** How far − and + move each number. */
export function stepSizes(ex: ExerciseLog): { weight: number; amount: number } {
  const { weight, amount } = setColumns(ex);
  return { weight: weight ? 2.5 : 0, amount: amount === "seconds" ? 5 : amount === "reps" ? 1 : 0 };
}

export function stepAmount(value: number, step: number, max: number): number {
  return Math.round(Math.min(max, Math.max(0, (value || 0) + step)) * 100) / 100;
}
