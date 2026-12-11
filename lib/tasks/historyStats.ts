import type { Task } from "@/types";
import { localDateString } from "@/lib/utils";

/**
 * History numbers computed only from the user's real tasks.
 * A stat that can't be computed is null, and the UI hides it instead of
 * showing a made-up default.
 */
export interface TaskHistoryStats {
  totalCompleted: number;
  /** Share of all tasks that are done; null when there are no tasks. */
  completionRatePct: number | null;
  /** Consecutive days (ending today or yesterday) with at least one task done; null when 0. */
  streakDays: number | null;
}

function previousDay(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() - 1);
  return localDateString(d);
}

export function completionStreak(tasks: Task[], today: string): number {
  const days = new Set<string>();
  for (const t of tasks) {
    if (t.status === "completed" && t.completedAt) days.add(localDateString(new Date(t.completedAt)));
  }
  // A streak is still alive if the last completion was yesterday.
  let day = days.has(today) ? today : previousDay(today);
  let streak = 0;
  while (days.has(day)) {
    streak += 1;
    day = previousDay(day);
  }
  return streak;
}

export function taskHistoryStats(tasks: Task[], today: string): TaskHistoryStats {
  const totalCompleted = tasks.filter((t) => t.status === "completed" && t.completedAt).length;
  const streak = completionStreak(tasks, today);
  return {
    totalCompleted,
    completionRatePct: tasks.length > 0 ? Math.round((tasks.filter((t) => t.status === "completed").length / tasks.length) * 100) : null,
    streakDays: streak > 0 ? streak : null,
  };
}
