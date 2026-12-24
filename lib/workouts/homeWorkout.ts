import type { CardioLog, ExerciseLog, WorkoutSession, WorkoutTemplate } from "@/types";
import { plural } from "@/lib/plural";
import { workoutProgress } from "@/lib/workouts/activeWorkout";
import { nextAssignedTemplate } from "@/lib/workouts/nextWorkout";
import { inferWorkoutSplitMeta } from "@/lib/workouts/workoutMeta";

export interface HomeWorkout {
  kind: "continue" | "next";
  title: string;
  subtitle: string;
  cta: string;
  href: string;
}

/**
 * What Home's workout card offers today: the unfinished workout first, then
 * the next one in the plan. Null when neither exists.
 */
export function homeWorkout(p: {
  plan: WorkoutTemplate[];
  sessions: WorkoutSession[];
  draft: { exercises: ExerciseLog[]; cardioLogs?: CardioLog[]; title?: string; editingSessionId?: string | null } | null;
}): HomeWorkout | null {
  if (p.draft) {
    if (p.draft.editingSessionId) {
      return {
        kind: "continue",
        title: p.draft.title || "Your workout",
        subtitle: "Changes not saved yet",
        cta: "Continue editing",
        href: "/dashboard/workout",
      };
    }
    const { done, total } = workoutProgress(p.draft.exercises);
    return {
      kind: "continue",
      title: p.draft.title || "Your workout",
      subtitle: total > 0 ? `${done} of ${plural(total, "set")} done` : `${plural(p.draft.cardioLogs?.length ?? 0, "activity", "activities")} added`,
      cta: "Continue workout",
      href: "/dashboard/workout",
    };
  }
  const next = nextAssignedTemplate(p.plan, p.sessions);
  if (!next) return null;
  const { subtitle } = inferWorkoutSplitMeta({ name: next.name, exercises: next.exercises as any });
  return {
    kind: "next",
    title: next.name,
    subtitle: [subtitle, plural(next.exercises.length, "exercise")].filter(Boolean).join(" · "),
    cta: "Start workout",
    href: `/dashboard/workout?start=${encodeURIComponent(next.id)}`,
  };
}
