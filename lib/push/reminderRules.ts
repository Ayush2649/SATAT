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
