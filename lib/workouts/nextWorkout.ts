import type { WorkoutSession, WorkoutTemplate } from "@/types";
import { exerciseKey as nameKey } from "@/lib/workouts/history";

/**
 * The plan workout to do next: the one after the plan workout finished most
 * recently, going round. Workouts outside the plan, and ones still in
 * progress, do not move it on. With nothing done yet it is the first.
 */
export function nextAssignedTemplate(
  plan: WorkoutTemplate[],
  sessions: WorkoutSession[],
): WorkoutTemplate | null {
  if (plan.length === 0) return null;
  const position = new Map(plan.map((t, i) => [nameKey(t.name), i] as const));

  let latest: WorkoutSession | null = null;
  let latestIndex = -1;
  for (const s of sessions) {
    if (!s || s.status === "in-progress") continue;
    const index = position.get(nameKey(s.name || ""));
    if (index === undefined) continue;
    const newer =
      !latest ||
      (s.date || "") > (latest.date || "") ||
      (s.date === latest.date && (s.createdAt || 0) > (latest.createdAt || 0));
    if (newer) {
      latest = s;
      latestIndex = index;
    }
  }
  return plan[(latestIndex + 1) % plan.length];
}
