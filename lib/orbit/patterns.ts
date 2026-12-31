import { mealsBySlot, MAIN_MEALS, type MainMeal } from "@/components/dashboard/today/dayPlan";
import type { MacroGoals, MealEntry, Task, WorkoutSession } from "@/types";

/** Something Orbit noticed in the person's own log, with what they might say back. */
export interface Noticed { key: string; line: string; /** The training day this is about. */ day?: string; replies: { label: string; prompt: string }[] }
export interface PatternLog { meals?: MealEntry[]; sessions?: WorkoutSession[]; tasks?: Task[]; goals?: MacroGoals | null }

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const word = (n: number) => WORDS[n] ?? String(n);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const DAY_MS = 86_400_000;
export const daysBefore = (date: string, by: number) => new Date(Date.parse(`${date}T00:00:00Z`) - by * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Days with a workout. One left open does not count. */
export const trainedDays = (sessions: WorkoutSession[]) => new Set(sessions.filter((s) => s.status !== "in-progress").map((s) => s.date));
const countBetween = (days: Set<string>, today: string, from: number, to: number) => {
  let n = 0;
  for (let i = from; i <= to; i++) if (days.has(daysBefore(today, i))) n++;
  return n;
};

/** More workouts in the last seven days than in any of the three weeks before. */
function bestWeek(days: Set<string>, today: string): Noticed | null {
  const now = countBetween(days, today, 0, 6);
  const before = [7, 14, 21].map((from) => countBetween(days, today, from, from + 6));
  if (now < 3 || !before.some((n) => n > 0) || before.some((n) => n >= now)) return null;
  return {
    key: "best-week", line: `${capital(word(now))} workouts in seven days. That’s your best week in a month.`,
    replies: [{ label: "Plan the next one", prompt: "What should I train next?" }],
  };
}

/** A person who trains regularly has gone quiet for much longer than usual. */
function longGap(days: Set<string>, today: string): Noticed | null {
  const last = Array.from(days).filter((d) => d <= today).sort().pop();
  if (!last) return null;
  const gap = daysBetween(last, today);
  const inFourWeeks = countBetween(days, last, 0, 27);
  if (inFourWeeks < 6 || gap > 30 || gap < Math.max(5, Math.ceil((28 / inFourWeeks) * 2))) return null;
  const weekly = Math.round(inFourWeeks / 4);
  return {
    key: "gap", line: `It’s been ${word(gap)} days since your last workout, and you usually train ${weekly === 2 ? "twice" : `${word(weekly)} times`} a week. Start small today?`,
    replies: [
      { label: "Give me 20 minutes", prompt: "Give me a 20-minute workout to get back into it" },
      { label: "I need a break", prompt: "I need a break from training. How long is sensible?" },
    ],
  };
}

/** A weekday that used to be a training day and has been missed two, three or four times running. */
function missedWeekday(days: Set<string>, today: string): Noticed | null {
  // Someone who has stopped altogether is not missing one weekday.
  if (countBetween(days, today, 1, 14) < 2) return null;
  const often = (w: number, from = 0) => {
    const first = (weekdayOf(today) - w + 7) % 7 || 7;
    return Array.from({ length: 8 - from }, (_, i) => days.has(daysBefore(today, first + (i + from) * 7)));
  };
  let found: { w: number; missed: number } | null = null;
  for (let w = 0; w < 7; w++) {
    const weeks = often(w);
    const missed = weeks.indexOf(true);
    if (missed < 2 || missed > 4 || weeks.slice(missed, missed + 4).filter(Boolean).length < 3) continue;
    const first = (weekdayOf(today) - w + 7) % 7 || 7;
    // Trained the day before or after instead: they have already moved it themselves.
    const moved = Array.from({ length: missed }, (_, i) => first + i * 7).filter((ago) => [ago - 1, ago + 1].some((a) => {
      const near = daysBefore(today, a);
      return a >= 0 && days.has(near) && often(weekdayOf(near), missed).filter(Boolean).length <= 1;
    })).length;
    if (moved * 2 >= missed) continue;
    if (!found || missed > found.missed) found = { w, missed };
  }
  if (!found) return null;
  const { w, missed } = found;
  const day = DAYS[w];
  const free = [1, 2, 6].map((by) => (w + by) % 7).find((d) => often(d).slice(0, 4).filter(Boolean).length <= 1);
  const keep = { label: `Keep ${day}`, prompt: `Keep ${day}. What would help me show up?` };
  const start = `You’ve missed training ${word(missed)} ${day}s in a row.`;
  if (free === undefined) return { key: `weekday-${w}`, day, line: `${start} What’s getting in the way?`, replies: [keep] };
  const to = DAYS[free];
  return {
    key: `weekday-${w}`, day, line: `${start} Shall we move it to ${to}?`,
    replies: [{ label: `Move to ${to}`, prompt: `I’ll train on ${to}s instead of ${day}s. What should ${to} look like?` }, keep],
  };
}

/** The last seven days with at least two meals logged, from the past two weeks. Today is not over, so it is left out. */
function loggedDays(meals: MealEntry[], today: string): MealEntry[][] {
  const by = new Map<string, MealEntry[]>();
  for (const m of meals) if (m.date < today && m.date >= daysBefore(today, 14)) by.set(m.date, [...(by.get(m.date) ?? []), m]);
  return Array.from(by.entries()).filter(([, list]) => list.length >= 2).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7).map(([, list]) => list);
}
const proteinOf = (list: MealEntry[]) => list.reduce((sum, m) => sum + (Number(m.macros?.proteinG) || 0), 0);

function shortProtein(days: MealEntry[][], goals: MacroGoals | null | undefined): Noticed | null {
  const goal = Number(goals?.proteinG) || 0;
  // A meal with unknown numbers would make a day look short when it was not.
  const known = days.filter((d) => d.every((m) => !m.hasIncompleteNutrition && m.nutritionStatus !== "unresolved"));
  const short = known.filter((d) => proteinOf(d) < goal * 0.75).length;
  if (goal <= 0 || known.length < 5 || short < 4 || short / known.length < 0.6) return null;
  const weak = MAIN_MEALS.map((slot) => {
    const with_ = known.map((d) => mealsBySlot(d)[slot]).filter((list) => list.length > 0);
    return { slot, seen: with_.length, avg: with_.length ? with_.reduce((s, l) => s + proteinOf(l), 0) / with_.length : Infinity };
  }).filter((s) => s.seen >= 3 && s.avg < goal * 0.2).sort((a, b) => a.avg - b.avg)[0] as { slot: MainMeal; avg: number } | undefined;
  const line = `Protein fell short on ${short} of your last ${known.length} logged days.`;
  return weak
    ? {
      key: "protein", line: `${line} ${capital(weak.slot)} is the weak spot, at about ${Math.round(weak.avg)} g.`,
      replies: [{ label: `Fix my ${weak.slot}`, prompt: `My protein keeps falling short. What should I change about my ${weak.slot}?` }],
    }
    : { key: "protein", line: `${line} One small change could fix it.`, replies: [{ label: "What should I change?", prompt: "My protein keeps falling short. What one change would help most?" }] };
}

function missingBreakfast(days: MealEntry[][]): Noticed | null {
  const without = days.filter((d) => mealsBySlot(d).breakfast.length === 0).length;
  if (days.length < 5 || without < 4 || without / days.length < 0.7) return null;
  return {
    key: "breakfast", line: `No breakfast on ${without} of your last ${days.length} logged days. Do you skip it, or just not log it?`,
    replies: [
      { label: "I skip it", prompt: "I skip breakfast. Is that a problem?" },
      { label: "I forget to log it", prompt: "I do have breakfast. How can I make logging it easier?" },
    ],
  };
}

function oldTask(tasks: Task[], today: string): Noticed | null {
  const task = tasks
    .filter((t) => t.status !== "completed" && t.dueDate && daysBetween(t.dueDate, today) >= 5 && daysBetween(t.dueDate, today) <= 60)
    .sort((a, b) => Number(b.priority === "high") - Number(a.priority === "high") || a.dueDate!.localeCompare(b.dueDate!))[0];
  if (!task) return null;
  const title = task.title.trim().length > 40 ? `${task.title.trim().slice(0, 38).trimEnd()}…` : task.title.trim();
  return {
    key: `task-${task.id}`, line: `“${title}” has been waiting ${daysBetween(task.dueDate!, today)} days. What’s stopping it?`,
    replies: [{ label: "Help me start", prompt: `Help me start “${title}”. What’s the first small step?` }],
  };
}

/**
 * What stands out in the log, most useful first and good news before bad.
 * `gentle` is for people whose setup asks for extra care: no food numbers and no push to train.
 */
export function noticePatterns(log: PatternLog, today: string, gentle: boolean): Noticed[] {
  const days = log.sessions && trainedDays(log.sessions);
  const meals = log.meals && !gentle ? loggedDays(log.meals, today) : [];
  return [
    days && !gentle ? longGap(days, today) : null,
    days ? bestWeek(days, today) : null,
    days && !gentle ? missedWeekday(days, today) : null,
    shortProtein(meals, log.goals),
    missingBreakfast(meals),
    log.tasks ? oldTask(log.tasks, today) : null,
  ].filter((n): n is Noticed => n !== null);
}
