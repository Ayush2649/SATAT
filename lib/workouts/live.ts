import type { ExerciseLog, SetLog } from "@/types";
import { activeSet, isExerciseDone } from "@/lib/workouts/activeWorkout";
import { isTimedExercise, setSeconds } from "@/lib/workouts/sets";

/** What the live workout says when something is finished. */

/** "+12 reps", "+40 sec": what one set just added. */
export function rewardText(set: SetLog, ex: ExerciseLog): string {
  if (isTimedExercise(ex)) return `+${setSeconds(set)} sec`;
  const reps = Number(set.reps) || 0;
  return reps > 0 ? `+${reps} ${reps === 1 ? "rep" : "reps"}` : "Done";
}

export interface Cheer { title: string; text: string; done: number; total: number }

/** Orbit's cheer once an exercise is finished and there is another to do. `exercises` already has the new tick. */
export function cheerFor(exercises: ExerciseLog[], exerciseId: string): Cheer | null {
  const ex = exercises.find((e) => e.id === exerciseId);
  const next = activeSet(exercises, exerciseId);
  if (!ex || !isExerciseDone(ex) || !next) return null;
  const timed = isTimedExercise(ex);
  const amount = ex.sets.reduce((n, s) => n + (timed ? setSeconds(s) : Number(s.reps) || 0), 0);
  return {
    title: `${ex.name} done`,
    text: [amount > 0 && `${amount} ${timed ? "seconds" : amount === 1 ? "rep" : "reps"}.`, `${next.exerciseName} is next.`].filter(Boolean).join(" "),
    done: exercises.filter(isExerciseDone).length,
    total: exercises.length,
  };
}
