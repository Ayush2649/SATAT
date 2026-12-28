import { findExerciseGuide } from "@/lib/workouts/exerciseGuides";
import { getTemplateCoverPhoto, inferWorkoutSplitMeta } from "@/lib/workouts/workoutMeta";

interface Movement { name: string; sets?: { weight?: number; reps?: number; completed?: boolean }[]; defaultSets?: number }

/**
 * The picture that stands for a workout: its main exercise, the one with the most
 * sets that we have a photo of. Without one, a photo of that kind of training.
 */
export function workoutPhoto(w: { name?: string; exercises?: Movement[]; cardioLogs?: any[] } | null | undefined): { src: string; exercise: string | null } {
  let best: { src: string; exercise: string; score: number } | null = null;
  for (const ex of w?.exercises ?? []) {
    const src = findExerciseGuide(ex?.name ?? "")?.photos[0];
    if (!src) continue;
    const score = ex.sets ? ex.sets.filter((s) => s.completed !== false).length : ex.defaultSets ?? 0;
    // The first of equals: a workout opens with its biggest move.
    if (!best || score > best.score) best = { src, exercise: ex.name, score };
  }
  if (best) return { src: best.src, exercise: best.exercise };
  const meta = inferWorkoutSplitMeta(w as any);
  if (!w?.exercises?.length && w?.cardioLogs?.length) return { src: "/photos/goal-energy.webp", exercise: null };
  return { src: getTemplateCoverPhoto(w?.name || meta.title, meta.category), exercise: null };
}
