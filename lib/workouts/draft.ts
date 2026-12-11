import type { CardioLog, ExerciseLog } from "@/types";

/**
 * An unsaved workout kept on this device, so leaving Train (or the app being
 * killed by the phone) never loses sets the user has typed or ticked.
 */
export interface WorkoutDraft {
  v: 1;
  userId: string;
  /** Local day the draft belongs to (YYYY-MM-DD). Drafts from other days are dropped. */
  day: string;
  savedAt: number;
  exercises: ExerciseLog[];
  cardioLogs: CardioLog[];
  duration: number;
  title: string;
  isEditingSession: boolean;
}

export const WORKOUT_DRAFT_MAX_AGE_MS = 18 * 60 * 60 * 1000;

export function workoutDraftKey(userId: string): string {
  return `satat:workout-draft:v1:${userId}`;
}

export function hasDraftContent(draft: Pick<WorkoutDraft, "exercises" | "cardioLogs">): boolean {
  return (draft.exercises?.length ?? 0) > 0 || (draft.cardioLogs?.length ?? 0) > 0;
}

/** Returns a usable draft, or null if missing, malformed, someone else's, stale or empty. */
export function parseWorkoutDraft(
  raw: string | null,
  ctx: { userId: string; today: string; now: number },
): WorkoutDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const d = data as Partial<WorkoutDraft>;
  if (!d || d.v !== 1 || d.userId !== ctx.userId || d.day !== ctx.today) return null;
  if (typeof d.savedAt !== "number" || ctx.now - d.savedAt > WORKOUT_DRAFT_MAX_AGE_MS) return null;
  if (!Array.isArray(d.exercises) || !Array.isArray(d.cardioLogs ?? [])) return null;
  const draft: WorkoutDraft = {
    v: 1,
    userId: d.userId,
    day: d.day,
    savedAt: d.savedAt,
    exercises: d.exercises.filter((e) => e && typeof e.name === "string" && Array.isArray(e.sets)),
    cardioLogs: (d.cardioLogs ?? []).filter((c) => c && typeof c === "object"),
    duration: typeof d.duration === "number" && d.duration > 0 ? d.duration : 45,
    title: typeof d.title === "string" ? d.title : "",
    isEditingSession: Boolean(d.isEditingSession),
  };
  return hasDraftContent(draft) ? draft : null;
}
