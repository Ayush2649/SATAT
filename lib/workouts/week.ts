import type { WorkoutSession, WorkoutTemplate } from "@/types";

/** This week's training: how many days are done, and the plan's steps for the week. */

const DAY = 86_400_000;
const dayOf = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};

/** The finished workouts of today's week, Monday to Sunday: the last one of each day, oldest first. */
function finishedThisWeek(sessions: WorkoutSession[], today: string): WorkoutSession[] {
  const now = dayOf(today);
  const monday = now - ((new Date(now * DAY).getUTCDay() + 6) % 7);
  const byDay = new Map<number, WorkoutSession>();
  for (const s of sessions) {
    if (!s?.date || s.status === "in-progress") continue;
    const day = dayOf(s.date);
    if (day < monday || day > now) continue;
    const other = byDay.get(day);
    if (!other || (s.createdAt || 0) >= (other.createdAt || 0)) byDay.set(day, s);
  }
  return Array.from(byDay).sort(([a], [b]) => a - b).map(([, s]) => s);
}

/** Days with a finished workout in today's week, Monday to Sunday. */
export function workoutDaysThisWeek(sessions: WorkoutSession[], today: string): number {
  return finishedThisWeek(sessions, today).length;
}

/** A workout's name in a word or two: "Compound Lower A" is "Lower A", "Push Day" is "Push". */
export function shortWorkoutName(name: string | undefined): string {
  const clean = (name ?? "").trim().replace(/\s+/g, " ");
  const half = clean.match(/\b(upper|lower)\b(?:\s+body)?(?:\s+([a-z0-9]))?$/i);
  if (half) return `${half[1][0].toUpperCase()}${half[1].slice(1).toLowerCase()}${half[2] ? ` ${half[2].toUpperCase()}` : ""}`;
  const letter = clean.match(/\s([A-Z])$/);
  if (letter) return `Day ${letter[1]}`;
  return clean.replace(/\s+(day|workout)$/i, "").split(" ").slice(0, 2).join(" ") || "Workout";
}

export interface WeekStep { label: string; state: "done" | "today" | "ahead" }
export interface WeekSteps { done: number; target: number; steps: WeekStep[] }

/** One step for each workout planned this week. Null when no number of days was chosen. */
export function weekSteps(p: {
  sessions: WorkoutSession[];
  plan: WorkoutTemplate[];
  /** The plan workout that comes next. */
  nextId?: string | null;
  daysPerWeek?: number | null;
  today: string;
}): WeekSteps | null {
  if (!p.daysPerWeek || p.daysPerWeek < 1) return null;
  const target = Math.min(7, Math.round(p.daysPerWeek));
  const finished = finishedThisWeek(p.sessions, p.today);
  const trainedToday = finished.some((s) => s.date === p.today);
  const steps: WeekStep[] = finished.slice(-target).map((s) => ({ label: shortWorkoutName(s.name), state: "done" }));
  const from = Math.max(0, p.plan.findIndex((t) => t.id === p.nextId));
  for (let i = 0; steps.length < target; i++) {
    const tpl = p.plan.length ? p.plan[(from + i) % p.plan.length] : null;
    steps.push({ label: tpl ? shortWorkoutName(tpl.name) : "", state: i === 0 && !trainedToday ? "today" : "ahead" });
  }
  return { done: finished.length, target, steps };
}
