// lib/orbit/contextEngine.ts

import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getUserKey } from '@/lib/auth/userKey';
import type { OrbitContext } from '@/types';
import { resolveTemporalReference } from './temporalResolver';
import { isHealthSensitive } from '@/lib/health/sensitivity';
import { getUserProfile, getUserMacroGoals, getUserPreferences } from '@/lib/domain/user';
import {
  getAllMeals,
  getAllTasks,
  getWorkoutSessions,
  getBodyWeightEntries,
  getAllHabits,
} from './serverContext';
import * as serverContext from './serverContext';
import type { DaySteps } from '@/lib/health/steps';
import type { ContextRequirements } from './contextRequirement';

/** Step days for the prompt. A failed read costs Orbit the step count, never the reply. */
async function stepDaysFor(userId: string): Promise<DaySteps[]> {
  try {
    return (await serverContext.getHealthActivity(userId)) ?? [];
  } catch (err: any) {
    console.warn("[contextEngine] Failed to fetch steps:", err?.message);
    return [];
  }
}

/**
 * Steps live in healthActivity, not in habits. Each habits entry takes its day's
 * step count from there (an old habits.steps value is dropped), and a day with
 * steps but no habits entry gets one, so Orbit sees the same number as Home.
 */
export function mergeStepsIntoHabits(habits: any[], stepDays: DaySteps[]): any[] {
  const byDate = new Map(stepDays.filter((d) => d.source).map((d) => [d.date, d]));
  const seen = new Set<string>();
  const merged = habits.map((h) => {
    const { steps: _old, stepsSource: _oldSource, ...rest } = h ?? {};
    const day = byDate.get(rest.date);
    if (!day || seen.has(rest.date)) return rest;
    seen.add(rest.date);
    return { ...rest, steps: day.steps, stepsSource: day.source };
  });
  for (const day of stepDays) {
    if (!day.source || seen.has(day.date)) continue;
    seen.add(day.date);
    merged.push({ id: `steps_${day.date}`, name: "Steps", date: day.date, steps: day.steps, stepsSource: day.source });
  }
  return merged.sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")));
}

/**
 * Build a set of YYYY-MM-DD date strings for the given UTC date range.
 * Using UTC timeZone formatting prevents double timezone shifting and off-by-one errors.
 */
/** Newest record first, whatever order the database returned: by day, then by when it was saved. */
export function newestFirst<T extends { date?: string; dueDate?: string; createdAt?: number }>(records: T[]): T[] {
  const dayOf = (r: T) => r.date ?? r.dueDate ?? "";
  return [...records].sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

function dateSetInRange(start: Date, end: Date): Set<string> {
  const set = new Set<string>();
  const dayMs = 86400000;
  for (let d = start.getTime(); d < end.getTime(); d += dayMs) {
    const dateStr = new Date(d).toLocaleDateString('en-CA', { timeZone: 'UTC' });
    set.add(dateStr);
  }
  return set;
}

/**
 * Build a read‑only OrbitContext for the authenticated user.
 * Aggregates data from authorized server domain services without performing any writes.
 * Verifies session and guarantees per-user ownership scoping.
 * Isolates category errors so one failed category does not destroy the remaining analysis.
 */
export async function buildOrbitContext(requirements?: ContextRequirements): Promise<OrbitContext | null> {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!userId) return null;

  const req: ContextRequirements = requirements ?? {
    domains: [
      "profile",
      "goals",
      "preferences",
      "meals",
      "nutrition",
      "workouts",
      "tasks",
      "habits",
      "dailyPlan",
    ],
  };

  const results: Partial<OrbitContext> = {};
  const fetches: Promise<any>[] = [];

  // Start every list this message needs before waiting for preferences (needed only
  // for the timezone), so the reads overlap instead of queuing behind one another.
  const early = <T,>(wanted: boolean, start: () => Promise<T>): Promise<T> | null => {
    if (!wanted) return null;
    const p = start();
    p.catch(() => {}); // the real handler is attached below; this only prevents an unhandled rejection meanwhile
    return p;
  };
  const profileEarly = early(true, () => getUserProfile(userId));
  const mealsEarly = early(req.domains.includes("meals") || req.domains.includes("nutrition"), () => getAllMeals(userId));
  const workoutsEarly = early(req.domains.includes("workouts"), () => getWorkoutSessions(userId));
  const tasksEarly = early(req.domains.includes("tasks"), () => getAllTasks(userId));
  const habitsEarly = early(req.domains.includes("habits"), () => Promise.all([getAllHabits(userId), stepDaysFor(userId)]));

  const userPreferences = await getUserPreferences(userId).catch((err) => {
    console.warn("[contextEngine] Failed to fetch preferences:", err?.message);
    return null;
  });
  const userTimezone = userPreferences?.timezone || "Asia/Kolkata";
  results.preferences = userPreferences ?? undefined;

  // Profile: always read for the health-sensitive flag; passed on only when asked for.
  // If the read fails, this reply uses the careful rules.
  const wantsProfile = req.domains.includes("profile");
  fetches.push(
    profileEarly!
      .then((p) => {
        results.healthSensitive = isHealthSensitive(p);
        if (wantsProfile) results.profile = p ?? undefined;
      })
      .catch((err) => {
        console.warn("[contextEngine] Failed to fetch profile:", err?.message);
        results.healthSensitive = true;
      })
  );

  // Body weight
  if (wantsProfile) {
    fetches.push(
      getBodyWeightEntries(userId)
        .then((bw) => {
          results.bodyWeightEntries = bw ?? [];
        })
        .catch((err) => {
          console.warn("[contextEngine] Failed to fetch body weight:", err?.message);
          results.bodyWeightEntries = [];
        })
    );
  }

  // Goals
  if (req.domains.includes("goals")) {
    fetches.push(
      getUserMacroGoals(userId)
        .then((g) => {
          results.macroGoals = g ?? undefined;
        })
        .catch((err) => {
          console.warn("[contextEngine] Failed to fetch macro goals:", err?.message);
          results.macroGoals = undefined;
        })
    );
  }

  // Preferences
  if (req.domains.includes("preferences")) {
    fetches.push(
      Promise.resolve(userPreferences)
        .then((p) => {
          results.preferences = p ?? undefined;
        })
        .catch((err) => {
          console.warn("[contextEngine] Failed to fetch preferences:", err?.message);
          results.preferences = undefined;
        })
    );
  }

  // Meals (and nutrition) – apply temporal filter
  if (req.domains.includes("meals") || req.domains.includes("nutrition")) {
    fetches.push(
      mealsEarly!
        .then((all) => {
          const meals = all ?? [];
          const today = new Date().toLocaleDateString("en-CA");
          let filtered: any[] = [];
          if (req.temporalScope === "recent") {
            filtered = newestFirst(meals).slice(0, 5);
          } else if (req.temporalScope && req.temporalScope !== "none") {
            const range = resolveTemporalReference(req.temporalScope, userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = meals.filter((m) => dateSet.has(m.date));
          } else if (req.temporalScope === "none") {
            filtered = meals;
          } else {
            const range = resolveTemporalReference("today", userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = meals.filter((m) => dateSet.has(m.date) || m.date === today);
          }
          results.meals = { all: meals, today: filtered, recent: newestFirst(meals).slice(0, 5) } as any;
        })
        .catch((err) => {
          console.warn("[contextEngine] Failed to fetch meals:", err?.message);
          results.meals = { all: [], today: [], recent: [] } as any;
        })
    );
  }

  // Workouts
  if (req.domains.includes("workouts")) {
    fetches.push(
      workoutsEarly!
        .then((all) => {
          const workouts = all ?? [];
          const today = new Date().toLocaleDateString("en-CA");
          let filtered: any[] = [];
          if (req.temporalScope === "recent") {
            filtered = newestFirst(workouts).slice(0, 5);
          } else if (req.temporalScope && req.temporalScope !== "none") {
            const range = resolveTemporalReference(req.temporalScope, userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = workouts.filter((w) => dateSet.has(w.date));
          } else if (req.temporalScope === "none") {
            filtered = workouts;
          } else {
            const range = resolveTemporalReference("today", userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = workouts.filter((w) => dateSet.has(w.date) || w.date === today);
          }
          results.workouts = { all: workouts, today: filtered } as any;
        })
        .catch((err) => {
          console.warn("[contextEngine] Failed to fetch workouts:", err?.message);
          results.workouts = { all: [], today: [] } as any;
        })
    );
  }

  // Tasks
  if (req.domains.includes("tasks")) {
    fetches.push(
      tasksEarly!
        .then((all) => {
          const tasks = all ?? [];
          const today = new Date().toLocaleDateString("en-CA");
          let filtered: any[] = [];
          if (req.temporalScope === "recent") {
            filtered = newestFirst(tasks).slice(0, 5);
          } else if (req.temporalScope && req.temporalScope !== "none") {
            const range = resolveTemporalReference(req.temporalScope, userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = tasks.filter((t) => {
              // Tasks due in the temporal window
              if (t.dueDate && dateSet.has(t.dueDate)) return true;
              // Today tasks
              if (t.dueDate === today) return true;
              // Keep pending and overdue tasks even if their due date is prior to the window start
              if (t.status === "pending" && (!t.dueDate || new Date(t.dueDate) < range.start)) {
                return true;
              }
              // Tasks completed within the temporal window
              if (t.completedAt) {
                const compDate = new Date(t.completedAt).toLocaleDateString("en-CA", { timeZone: "UTC" });
                if (dateSet.has(compDate) || compDate === today) return true;
              }
              return false;
            });
          } else if (req.temporalScope === "none") {
            filtered = tasks;
          } else {
            const range = resolveTemporalReference("today", userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = tasks.filter((t) => {
              if (!t.dueDate) return true;
              if (dateSet.has(t.dueDate) || t.dueDate === today) return true;
              if (t.status === "pending" && new Date(t.dueDate) < range.start) return true;
              if (t.completedAt) {
                const compDate = new Date(t.completedAt).toLocaleDateString("en-CA", { timeZone: "UTC" });
                if (dateSet.has(compDate) || compDate === today) return true;
              }
              return false;
            });
          }
          results.tasks = { all: tasks, today: filtered } as any;
        })
        .catch((err) => {
          console.warn("[contextEngine] Failed to fetch tasks:", err?.message);
          results.tasks = { all: [], today: [] } as any;
        })
    );
  }

  // Habits
  if (req.domains.includes("habits")) {
    fetches.push(
      habitsEarly!
        .then(([all, stepDays]) => {
          const habits = mergeStepsIntoHabits(all ?? [], stepDays);
          const today = new Date().toLocaleDateString("en-CA");
          let filtered: any[] = [];
          if (req.temporalScope === "recent") {
            filtered = habits.slice(-5).reverse();
          } else if (req.temporalScope && req.temporalScope !== "none") {
            const range = resolveTemporalReference(req.temporalScope, userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = habits.filter((h) => dateSet.has(h.date));
          } else if (req.temporalScope === "none") {
            filtered = habits;
          } else {
            const range = resolveTemporalReference("today", userTimezone, new Date());
            const dateSet = dateSetInRange(range.start, range.end);
            filtered = habits.filter((h) => dateSet.has(h.date) || h.date === today);
          }
          results.habits = { all: habits, today: filtered } as any;
        })
        .catch((err) => {
          console.warn("[contextEngine] Failed to fetch habits:", err?.message);
          results.habits = { all: [], today: [] } as any;
        })
    );
  }

  await Promise.all(fetches);
  return results as OrbitContext;
}
