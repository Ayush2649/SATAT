import { localDateString } from "@/lib/utils";
import { plural } from "@/lib/plural";
import type {
  Task, MealEntry, MacroGoals, WorkoutSession, BodyWeightEntry, UserProfileDocument,
} from "@/types";

/* ── Loading: one failed read must not blank the whole screen ── */

export const TODAY_SOURCES = ["meals", "goals", "tasks", "sessions", "weights", "allMeals", "profile"] as const;
export type TodaySource = (typeof TODAY_SOURCES)[number];

export interface TodayLoad {
  meals: MealEntry[];
  goals: MacroGoals | null;
  tasks: Task[];
  sessions: WorkoutSession[];
  weights: BodyWeightEntry[];
  allMeals: MealEntry[];
  profile: UserProfileDocument | null;
  /** Reads that failed. Their values above are empty and must not be shown as real. */
  failed: TodaySource[];
  /** Reads that failed but had a value from before, which is still shown. */
  outdated: TodaySource[];
}

/** What is already on screen, or saved on this device, for each read. */
export type TodayBefore = Partial<Omit<TodayLoad, "failed" | "outdated">>;

/** Turns Promise.allSettled results (in TODAY_SOURCES order) into data plus a list of failed reads. */
export function settleTodayLoad(results: PromiseSettledResult<unknown>[], before: TodayBefore = {}): TodayLoad {
  const failed: TodaySource[] = [];
  const outdated: TodaySource[] = [];
  const value = <T,>(i: number, fallback: T): T => {
    const r = results[i];
    if (!r || r.status === "rejected") {
      const source = TODAY_SOURCES[i];
      if (before[source] !== undefined) {
        outdated.push(source);
        return before[source] as T;
      }
      failed.push(source);
      return fallback;
    }
    return (r.value ?? fallback) as T;
  };
  return {
    meals: value<MealEntry[]>(0, []),
    goals: value<MacroGoals | null>(1, null),
    tasks: value<Task[]>(2, []),
    sessions: value<WorkoutSession[]>(3, []),
    weights: value<BodyWeightEntry[]>(4, []),
    allMeals: value<MealEntry[]>(5, []),
    profile: value<UserProfileDocument | null>(6, null),
    failed,
    outdated,
  };
}

/** The day's meals, each with its photo: history leaves photos out, the day's own read has them. */
export function mealsWithPhotos(history: MealEntry[], day: MealEntry[]): MealEntry[] {
  const full = new Map(day.map((m) => [m.id, m]));
  return history.map((m) => full.get(m.id) ?? m);
}

export interface TodayUnknowns {
  meals: boolean;
  goals: boolean;
  tasks: boolean;
  sessions: boolean;
  /** Anything that feeds the streak, charts and activity dots. */
  history: boolean;
  any: boolean;
}

/** Which numbers on Today we can't vouch for, given the failed reads and the selected day. */
export function todayUnknowns(failed: readonly TodaySource[], isSelectedDateToday: boolean): TodayUnknowns {
  const has = (s: TodaySource) => failed.includes(s);
  // The selected day's meals come from allMeals; today's can also come from the day read.
  const meals = has("allMeals") && (!isSelectedDateToday || has("meals"));
  const history = has("allMeals") || has("tasks") || has("sessions");
  return {
    meals,
    goals: has("goals"),
    tasks: has("tasks"),
    sessions: has("sessions"),
    history,
    any: failed.length > 0,
  };
}

export const UNKNOWN = "–";

/** A number for display, or "–" when its data failed to load. Never a fake 0. */
export function shownNumber(value: number, unknown: boolean): string {
  return unknown ? UNKNOWN : Math.round(value).toLocaleString();
}

/* ── Daily note: only sentences computed from the user's data ── */

export function dailyNote(input: {
  loggedProtein: number;
  targetProtein: number;
  goalIsDefault: boolean;
  isToday: boolean;
  mealsUnknown: boolean;
  goalsUnknown: boolean;
}): string | null {
  const { loggedProtein, targetProtein, goalIsDefault, isToday, mealsUnknown, goalsUnknown } = input;
  if (mealsUnknown || goalsUnknown || loggedProtein <= 0) return null;
  const goal = `${targetProtein}g ${goalIsDefault ? "default " : ""}goal`;
  if (loggedProtein >= targetProtein) {
    return `${loggedProtein}g protein logged${isToday ? " today" : ""}, which meets your ${goal}.`;
  }
  const gap = targetProtein - loggedProtein;
  return isToday
    ? `You've logged ${loggedProtein}g protein so far. ${gap}g to reach your ${goal}.`
    : `You logged ${loggedProtein}g protein that day, ${gap}g short of your ${goal}.`;
}

/* ── Streak ── */

export function computeStreak(activeDates: Set<string>, now: Date = new Date()): number {
  const curr = new Date(now);
  if (!activeDates.has(localDateString(curr))) {
    curr.setDate(curr.getDate() - 1);
    if (!activeDates.has(localDateString(curr))) return 0;
  }
  let streak = 0;
  while (activeDates.has(localDateString(curr))) {
    streak++;
    curr.setDate(curr.getDate() - 1);
  }
  return streak;
}

/* ── Week strip ── */

export function weekDatesFor(refDate: Date) {
  const dow = (refDate.getDay() + 6) % 7; // ISO Mon=0..Sun=6
  const monday = new Date(refDate);
  monday.setDate(refDate.getDate() - dow);
  const tDay = localDateString(refDate);
  const dayLabels = ["M", "T", "W", "T", "F", "S", "S"];
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const dateStr = localDateString(d);
    return {
      dateStr,
      label: dayLabels[i],
      dayNum: d.getDate(),
      fullLabel: d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
      isToday: dateStr === tDay,
      isPast: dateStr < tDay,
    };
  });
}

/** "Thursday, Dec 11" for a local YYYY-MM-DD string (no UTC shift). */
export function formatDayLong(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/* ── Trend chart: honest buckets per range ── */

export type TrendRange = "7D" | "30D" | "90D";

export interface TrendDay {
  dateStr: string;
  score: number; // 0..100 for the day
  mealsCount: number;
  calories: number;
  workoutName?: string;
  tasksCount: number;
  isToday: boolean;
}

export interface TrendBucket {
  /** Short axis label: "M" for a day, "Dec 1" for a week. */
  label: string;
  /** Full label for tooltips and screen readers. */
  longLabel: string;
  score: number;
  mealsCount: number;
  calories: number;
  workouts: number;
  workoutName?: string;
  tasksCount: number;
  isToday: boolean;
  days: number;
}

export const RANGE_DAYS: Record<TrendRange, number> = { "7D": 7, "30D": 30, "90D": 90 };
export const RANGE_TITLE: Record<TrendRange, string> = {
  "7D": "Last 7 days",
  "30D": "Last 30 days",
  "90D": "Last 90 days",
};

function parseLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}
const shortDate = (ds: string) => parseLocal(ds).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * 7D: one point per day. 30D/90D: one point per 7-day block counted back from
 * today (the oldest block may be shorter), scored as the average of its days.
 */
export function bucketTrendDays(days: TrendDay[], range: TrendRange): TrendBucket[] {
  if (range === "7D") {
    const dow = ["S", "M", "T", "W", "T", "F", "S"];
    return days.map((d) => ({
      label: dow[parseLocal(d.dateStr).getDay()],
      longLabel: parseLocal(d.dateStr).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
      score: d.score,
      mealsCount: d.mealsCount,
      calories: d.calories,
      workouts: d.workoutName ? 1 : 0,
      workoutName: d.workoutName,
      tasksCount: d.tasksCount,
      isToday: d.isToday,
      days: 1,
    }));
  }
  const chunks: TrendDay[][] = [];
  for (let end = days.length; end > 0; end -= 7) {
    chunks.unshift(days.slice(Math.max(0, end - 7), end));
  }
  return chunks.map((chunk) => {
    const first = chunk[0].dateStr;
    const last = chunk[chunk.length - 1].dateStr;
    const workouts = chunk.filter((d) => !!d.workoutName).length;
    return {
      label: shortDate(first),
      longLabel: first === last ? shortDate(first) : `${shortDate(first)} – ${shortDate(last)}`,
      score: Math.round(chunk.reduce((a, d) => a + d.score, 0) / chunk.length),
      mealsCount: chunk.reduce((a, d) => a + d.mealsCount, 0),
      calories: chunk.reduce((a, d) => a + d.calories, 0),
      workouts,
      tasksCount: chunk.reduce((a, d) => a + d.tasksCount, 0),
      isToday: chunk.some((d) => d.isToday),
      days: chunk.length,
    };
  });
}

/** Tooltip line for a point, with correct plurals. */
export function describeBucket(b: TrendBucket): string {
  if (b.days === 1) {
    const desc = b.workoutName
      ? b.workoutName
      : b.calories > 0
      ? `${Math.round(b.calories).toLocaleString()} kcal`
      : b.tasksCount > 0
      ? plural(b.tasksCount, "task")
      : "Nothing logged";
    return `${b.longLabel}: ${b.score}% · ${desc}`;
  }
  return `${b.longLabel}: ${b.score}% · ${plural(b.workouts, "workout")}, ${plural(b.tasksCount, "task")}`;
}
