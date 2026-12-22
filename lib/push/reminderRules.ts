// lib/push/reminderRules.ts
// Pure rules for reminders: whose day it is, and whether a reminder is still needed.
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from "@/types";
import { isMealSlot, slotForHour } from "@/lib/nutrition/fuel-ui";

export const FALLBACK_TZ = "Asia/Kolkata";
export type ReminderKey = "breakfast" | "lunch" | "dinner" | "workout" | "tasks";

type MealLike = { mealType?: string; name?: string; createdAt?: number };
type TaskLike = { status?: string; dueDate?: string };
export interface DayData {
  meals: MealLike[];
  workouts: unknown[];
  tasks: TaskLike[];
  today: string;
  tz: string;
}

function safeTz(tz: string | undefined): string {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz || FALLBACK_TZ });
    return tz || FALLBACK_TZ;
  } catch {
    return FALLBACK_TZ;
  }
}

/** The calendar day (YYYY-MM-DD) in the user's timezone. */
export function dateInTz(now: Date, tz: string | undefined): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: safeTz(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Hour of the day (0-23) of a timestamp in the user's timezone. */
export function hourInTz(ms: number, tz: string | undefined): number {
  const h = new Intl.DateTimeFormat("en-GB", { timeZone: safeTz(tz), hour: "2-digit", hour12: false }).format(new Date(ms));
  return Number(h) % 24;
}

/** Is a meal in this slot among today's meals? Stored slot, then legacy name prefix, then logged time. */
export function mealLogged(meals: MealLike[], slot: "breakfast" | "lunch" | "dinner", tz: string | undefined): boolean {
  return meals.some((m) => {
    if (isMealSlot(m.mealType)) return m.mealType!.toLowerCase() === slot;
    const prefix = /^(breakfast|lunch|dinner|snack):/i.exec(m.name || "")?.[1];
    if (prefix) return prefix.toLowerCase() === slot;
    if (typeof m.createdAt !== "number" || !Number.isFinite(m.createdAt)) return false;
    return slotForHour(hourInTz(m.createdAt, tz)) === slot;
  });
}

/** Pending tasks that are due: no due date, or due today or earlier. */
export function pendingTaskCount(tasks: TaskLike[], today: string): number {
  return tasks.filter((t) => t.status === "pending" && (!t.dueDate || t.dueDate <= today)).length;
}

/**
 * Should this reminder go out? `data` is null when the day's data could not be read;
 * then the reminder is sent, because a reminder is better than silence.
 */
export function decideReminder(key: ReminderKey, data: DayData | null): { send: boolean; body?: string } {
  if (!data) return { send: true };
  if (key === "workout") return { send: data.workouts.length === 0 };
  if (key === "tasks") {
    const n = pendingTaskCount(data.tasks, data.today);
    if (n === 0) return { send: false };
    return { send: true, body: `You have ${n} task${n === 1 ? "" : "s"} pending. Knock ${n === 1 ? "it" : "them"} out before bed.` };
  }
  return { send: !mealLogged(data.meals, key, data.tz) };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_KEYS = ["breakfastTime", "lunchTime", "dinnerTime", "workoutTime", "taskReminderTime"] as const;

/** Saved settings with defaults filled in. Every kind of reminder is always on. */
export function effectivePrefs(stored: Partial<NotificationPrefs> | undefined | null): NotificationPrefs & { timezone: string } {
  const out: any = { ...DEFAULT_NOTIFICATION_PREFS, ...(stored ?? {}) };
  for (const k of TIME_KEYS) if (typeof out[k] !== "string" || !TIME.test(out[k])) out[k] = DEFAULT_NOTIFICATION_PREFS[k];
  out.mealReminders = out.workoutReminders = out.taskReminders = true;
  out.timezone = safeTz(typeof out.timezone === "string" ? out.timezone : undefined);
  return out;
}

const PRAISE: Record<ReminderKey, { title: string; line: string }> = {
  breakfast: { title: "🍳 Breakfast logged, nice!", line: "Great start to the day." },
  lunch: { title: "🥗 Lunch logged, well done!", line: "Keep it up." },
  dinner: { title: "🍽️ Dinner logged!", line: "That's all your meals logged today." },
  workout: { title: "💪 Workout done!", line: "Strong work." },
  tasks: { title: "✅ Tasks all clear!", line: "Nothing pending." },
};

/** "a", "a and b", "a, b and c". */
function listOf(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Sent at a reminder's time when the thing is already done: a well-done note, then what is
 * still left today. Meals only count as left if their reminder time is still ahead, so a
 * missed breakfast is never brought up at dinner.
 */
export function praiseReminder(
  key: ReminderKey,
  data: DayData,
  nowTime: string,
  mealTimes: Record<"breakfast" | "lunch" | "dinner", string>
): { title: string; body: string } {
  const left: string[] = [];
  const n = pendingTaskCount(data.tasks, data.today);
  if (key !== "tasks" && n > 0) left.push(`${n} task${n === 1 ? "" : "s"}`);
  if (key !== "workout" && data.workouts.length === 0) left.push("your workout");
  for (const slot of ["breakfast", "lunch", "dinner"] as const) {
    if (slot !== key && mealTimes[slot] > nowTime && !mealLogged(data.meals, slot, data.tz)) left.push(slot);
  }
  const { title, line } = PRAISE[key];
  return { title, body: left.length ? `${line} Still left today: ${listOf(left)}.` : `${line} You've done everything for today 🙌` };
}
