import type { WorkoutSession, WorkoutTemplate } from "@/types";
import { nextPlanWorkout } from "@/lib/workouts/adaptWorkout";
import { compareWithLastTime, isBestYet, trendPercent, type ExerciseProgress } from "@/lib/workouts/progress";

export interface FinishSummary {
  title: string;
  /** Null when the length is only the default, not a real time. */
  minutes: number | null;
  sets: number;
  liftedKg: number;
  week: { done: number; target: number | null };
  /** The best thing that happened, if anything beat last time. */
  win: { exercise: string; text: string; best: boolean } | null;
  /** Said instead when there was nothing to compare with yet. */
  note: string | null;
  /** The plan's next workout. */
  next: string | null;
}

const DAY = 86_400_000;
const dayOf = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};

/** Days with a finished workout in today's week, Monday to Sunday. */
export function workoutDaysThisWeek(sessions: WorkoutSession[], today: string): number {
  const now = dayOf(today);
  const monday = now - ((new Date(now * DAY).getUTCDay() + 6) % 7);
  const days = new Set<number>();
  for (const s of sessions) {
    if (!s?.date || s.status === "in-progress") continue;
    const day = dayOf(s.date);
    if (day >= monday && day <= now) days.add(day);
  }
  return days.size;
}

const trim = (n: number) => String(Math.round(n * 100) / 100);

function winText(p: ExerciseProgress): string {
  const now = p.current.top;
  const before = p.previous!.top;
  const more = now.reps - before.reps;
  if (now.weight === before.weight && now.unit === before.unit && more > 0) {
    if (now.timed) return `${more} ${more === 1 ? "second" : "seconds"} longer than last time`;
    const reps = `${more} more ${more === 1 ? "rep" : "reps"}`;
    return now.weight > 0 ? `${reps} at ${trim(now.weight)} ${now.unit}` : `${reps} than last time`;
  }
  if (now.unit === before.unit && now.weight > before.weight && before.weight > 0) {
    return `${trim(now.weight - before.weight)} ${now.unit} heavier than last time`;
  }
  return `Up ${trim(trendPercent(p))}% on last time`;
}

/** What the finish screen says about a workout that was just saved. */
export function finishSummary(p: {
  session: WorkoutSession;
  /** Every saved workout; may include this one. */
  history: WorkoutSession[];
  today: string;
  plan: WorkoutTemplate[];
  daysPerWeek?: number | null;
}): FinishSummary {
  const { session, history, today } = p;
  const all = history.some((s) => s.id === session.id) ? history : [session, ...history];
  const exercises = session.exercises ?? [];
  const progress = compareWithLastTime(session, all, today);
  const wins = progress
    .filter((x) => x.trend === "up" && x.previous)
    .map((x) => ({ x, best: isBestYet(x.name, session, all) }))
    .sort((a, b) => Number(b.best) - Number(a.best) || trendPercent(b.x) - trendPercent(a.x));
  const top = wins[0];
  return {
    title: session.name || "Workout",
    minutes: (session as any).durationIsDefault || !session.durationMinutes ? null : session.durationMinutes,
    sets: exercises.reduce((n, ex) => n + (ex.sets?.length ?? 0), 0),
    liftedKg: progress.reduce((kg, x) => kg + x.current.volumeKg, 0),
    week: { done: workoutDaysThisWeek(all, today), target: p.daysPerWeek && p.daysPerWeek > 0 ? Math.min(7, p.daysPerWeek) : null },
    win: top ? { exercise: top.x.name, text: winText(top.x), best: top.best } : null,
    note: progress.length > 0 && progress.every((x) => x.trend === "new") ? "Next time, you'll see how you compare with today." : null,
    next: p.plan.length > 1 ? nextPlanWorkout(p.plan, all, today)?.template.name ?? null : null,
  };
}
