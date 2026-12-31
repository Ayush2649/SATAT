import { slotForHour, slotOfMeal, type MealSlot } from "@/lib/nutrition/fuel-ui";
import { plural } from "@/lib/plural";
import { localDateString } from "@/lib/utils";
import type { MealEntry, Task, WorkoutSession } from "@/types";

/** Small, React-free rules behind the phone Today screen, kept here so they can be unit-tested. */

export type MainMeal = Exclude<MealSlot, "snack">;
export const MAIN_MEALS: MainMeal[] = ["breakfast", "lunch", "dinner"];

export const mealsBySlot = (meals: MealEntry[]) => {
  const by: Record<MealSlot, MealEntry[]> = { breakfast: [], lunch: [], snack: [], dinner: [] };
  meals.forEach((m) => by[slotOfMeal(m)].push(m));
  return by;
};

export interface DayState {
  /** Main meals logged, 0 to 3. */
  meals: number;
  /** 0 to 1. A workout left open counts for the part that is done. */
  move: number;
  tasksDone: number;
  tasksTotal: number;
}

export const ringParts = (d: DayState) => ({
  eat: Math.min(1, d.meals / MAIN_MEALS.length),
  move: Math.min(1, Math.max(0, d.move)),
  do: d.tasksTotal > 0 ? d.tasksDone / d.tasksTotal : 0,
});

/** All three rings closed. A day with nothing planned has an open Do ring, so it never counts. */
export function isFullDay(d: DayState): boolean {
  const p = ringParts(d);
  return p.eat >= 1 && p.move >= 1 && p.do >= 1;
}

export type NextStep =
  | { kind: "workout" }
  | { kind: "meal"; slot: MainMeal }
  | { kind: "task"; task: Task }
  | null;

/** The one thing to do now: an open workout, the meal for this hour, the workout, then the tasks. */
export function nextStep(p: {
  hour: number; logged: Record<MealSlot, unknown[]>; moved: boolean; workoutOpen: boolean; pending: Task[];
}): NextStep {
  if (p.workoutOpen && !p.moved) return { kind: "workout" };
  const now = p.hour < 5 ? null : slotForHour(p.hour);
  if (now && now !== "snack" && p.logged[now].length === 0) return { kind: "meal", slot: now };
  if (!p.moved && p.hour >= 5) return { kind: "workout" };
  const task = sortTasks(p.pending)[0];
  return task ? { kind: "task", task } : null;
}

const RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };
/** Open tasks first, the important ones on top; finished ones at the end. */
export function sortTasks(tasks: Task[]): Task[] {
  const done = (t: Task) => (t.status === "completed" ? 1 : 0);
  const rank = (t: Task) => RANK[t.priority ?? ""] ?? 3;
  return [...tasks].sort((a, b) => done(a) - done(b) || rank(a) - rank(b) || a.createdAt - b.createdAt);
}

/** What Orbit says at the top. Only things read from the user's own day. */
export function orbitLine(p: { day: DayState; next: NextStep; hour: number; isToday: boolean; unknown: boolean; logged: boolean }): string {
  const { day, next } = p;
  if (p.unknown) return "I couldn’t load all of this day.";
  const full = isFullDay(day);
  if (!p.isToday) return full ? "A full day. That was a good one." : p.logged ? "Here’s how that day went." : "Nothing was logged that day.";
  if (full) return "That’s the whole day. Go rest, you earned it.";
  if (!p.logged) {
    if (p.hour < 5) return "It’s late. The day can wait for you.";
    return next?.kind === "meal" ? `A fresh day. ${cap(next.slot)} is first.` : "A fresh day. Tell me when you start.";
  }
  if (next?.kind === "meal") return day.move >= 1 ? `Nice workout. ${cap(next.slot)} is next.` : `Good so far. ${cap(next.slot)} is next.`;
  if (next?.kind === "workout") {
    if (day.move > 0) return "Your workout is still open. Finish it?";
    if (day.meals === 1) return "One meal in. A good start.";
    return day.meals > 1 ? "Food is going well. Your workout is next." : "Good so far. Your workout is next.";
  }
  const left = day.tasksTotal - day.tasksDone;
  if (left > 0) return `Almost there. ${plural(left, "task")} to go.`;
  return "Nothing left to do right now.";
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* ── The month ── */

export interface DayMarks { e: 0 | 1; m: 0 | 1; d: 0 | 1 }

/** For every day with something logged: a meal, a workout, a finished task. */
export function dayMarks(meals: MealEntry[], sessions: WorkoutSession[], tasks: Task[]): Map<string, DayMarks> {
  const map = new Map<string, DayMarks>();
  const mark = (date: string | undefined, key: keyof DayMarks) => {
    if (date) map.set(date, { ...(map.get(date) ?? { e: 0, m: 0, d: 0 }), [key]: 1 });
  };
  meals.forEach((m) => mark(m.date, "e"));
  sessions.forEach((s) => mark(s.date, "m"));
  tasks.forEach((t) => { if (t.status === "completed" && t.completedAt) mark(localDateString(new Date(t.completedAt)), "d"); });
  return map;
}

/** "2026-12" and a step of -1 or 1. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return localDateString(new Date(y, m - 1 + by, 1)).slice(0, 7);
}

/** The month's dates and how many empty cells come before the 1st (weeks start on Monday). */
export function monthDays(month: string): { blanks: number; dates: string[]; name: string } {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const count = new Date(y, m, 0).getDate();
  return {
    blanks: (first.getDay() + 6) % 7,
    dates: Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
    name: first.toLocaleDateString("en-US", { month: "long" }),
  };
}

/** The food ring: how far round it goes is calories, its colours are where they came from. */
export function foodArcs(t: { p: number; c: number; f: number }, fill: number): { key: "p" | "c" | "f"; len: number; from: number }[] {
  const kcal = { p: Math.max(0, t.p) * 4, c: Math.max(0, t.c) * 4, f: Math.max(0, t.f) * 9 };
  const total = kcal.p + kcal.c + kcal.f;
  let from = 0;
  return (["p", "c", "f"] as const).map((key) => {
    const len = total > 0 ? (kcal[key] / total) * Math.min(1, Math.max(0, fill)) * 100 : 0;
    const arc = { key, len: Math.max(0, len - 0.9), from };
    from += len;
    return arc;
  });
}

/* ── "Your day" ── */

export type DayRow =
  | { kind: "meal"; slot: MealSlot; meals: MealEntry[]; minutes: number; time: number | null }
  | { kind: "workout"; minutes: number; time: number | null };

const USUAL: Record<MealSlot, number> = { breakfast: 510, lunch: 780, snack: 1020, dinner: 1200 };
const USUAL_WORKOUT = 1110;

/** Meals and the workout in the order they happened; ones not logged sit at their usual place, with no time. */
export function dayRows(p: { date: string; meals: MealEntry[]; session?: WorkoutSession; showOpen: boolean }): DayRow[] {
  // Something typed in on a later day has no honest clock time for this one.
  const timeOn = (at?: number) => (at && localDateString(new Date(at)) === p.date ? at : null);
  const minutes = (at: number) => { const d = new Date(at); return d.getHours() * 60 + d.getMinutes(); };
  const by = mealsBySlot(p.meals);
  const rows: DayRow[] = [];
  (["breakfast", "lunch", "snack", "dinner"] as MealSlot[]).forEach((slot) => {
    const list = by[slot];
    if (!list.length && (!p.showOpen || slot === "snack")) return;
    const time = timeOn(list[0]?.createdAt);
    rows.push({ kind: "meal", slot, meals: list, time, minutes: time ? minutes(time) : USUAL[slot] });
  });
  if (p.session || p.showOpen) {
    const time = timeOn(p.session?.createdAt);
    rows.push({ kind: "workout", time, minutes: time ? minutes(time) : USUAL_WORKOUT });
  }
  return rows.sort((a, b) => a.minutes - b.minutes);
}
