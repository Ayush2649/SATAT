import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  settleTodayLoad, todayUnknowns, shownNumber, dailyNote, computeStreak,
  bucketTrendDays, describeBucket, weekDatesFor, formatDayLong, UNKNOWN,
  type TrendDay,
} from "@/components/dashboard/todayData";
import { localDateString } from "@/lib/utils";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const home = read("components/dashboard/HomeView.tsx");
const chart = read("components/dashboard/ProgressTrendChart.tsx");
const heatmap = read("components/dashboard/ConsistencyHeatmap.tsx");

const ok = <T,>(value: T): PromiseFulfilledResult<T> => ({ status: "fulfilled", value });
const bad: PromiseRejectedResult = { status: "rejected", reason: new Error("offline") };

describe("H1: one failed read doesn't blank Today or fake zeros", () => {
  it("keeps the reads that succeeded and lists the ones that failed", () => {
    const meal = { id: "m1", name: "Poha", date: "2026-12-11" } as any;
    const load = settleTodayLoad([ok([meal]), ok(null), bad, ok([]), ok([]), bad, ok(null)]);
    expect(load.meals).toEqual([meal]);
    expect(load.failed).toEqual(["tasks", "allMeals"]);
  });

  it("marks numbers unknown only where their data failed", () => {
    // allMeals failed but today's own meal read worked: today's meals are still known
    expect(todayUnknowns(["allMeals"], true).meals).toBe(false);
    // ...but a past day's meals are not
    expect(todayUnknowns(["allMeals"], false).meals).toBe(true);
    expect(todayUnknowns(["allMeals", "meals"], true).meals).toBe(true);
    expect(todayUnknowns(["tasks"], true).history).toBe(true);
    expect(todayUnknowns(["profile"], true)).toMatchObject({ meals: false, history: false, any: true });
    expect(todayUnknowns([], true).any).toBe(false);
  });

  it("shows a dash, never 0, for numbers that failed to load", () => {
    expect(shownNumber(0, true)).toBe(UNKNOWN);
    expect(shownNumber(1234, false)).toBe("1,234");
  });

  it("HomeView uses allSettled and shows a Retry card", () => {
    expect(home).toContain("Promise.allSettled(");
    expect(home).not.toMatch(/Promise\.all\(\[/);
    expect(home).toContain("Couldn&apos;t load all of today");
    expect(home).toContain("Retry");
    expect(home).toContain("unavailable={unknown.history}");
    expect(chart).toContain("unavailable");
    expect(heatmap).toContain("unavailable");
  });
});

describe("H3: task toggle", () => {
  it("names the task, guards double taps and tells the user when an update fails", () => {
    expect(home).not.toContain('aria-label="Toggle task completion"');
    expect(home).toContain("taskToggleLabel(item.title, item.status)");
    expect(home).toContain("togglingRef.current.has(taskId)");
    expect(home).toMatch(/Couldn't update "\$\{previous\?\.title \?\? "task"\}"/);
  });
});

describe("H5/H6: honest chart numbers", () => {
  it("uses the single default calorie goal and no invented strength figure", () => {
    expect(chart).not.toContain("2200");
    expect(chart).toContain("DEFAULT_MACRO_GOALS.calories");
    expect(chart).not.toContain("4.2");
    expect(chart).toContain('plural(totalWorkouts, "session")');
    expect(home).toContain("goalIsDefault");
  });
});

describe("H7: chart ranges are honest", () => {
  const days = (n: number): TrendDay[] =>
    Array.from({ length: n }, (_, i) => {
      const d = new Date(2026, 11, 11);
      d.setDate(d.getDate() - (n - 1 - i));
      return {
        dateStr: localDateString(d),
        score: i % 2 === 0 ? 100 : 0,
        mealsCount: 1,
        calories: 500,
        workoutName: i % 2 === 0 ? "Push" : undefined,
        tasksCount: 1,
        isToday: i === n - 1,
      };
    });

  it("7D plots each day", () => {
    const b = bucketTrendDays(days(7), "7D");
    expect(b).toHaveLength(7);
    expect(b[6].isToday).toBe(true);
    expect(b[6].label).toBe("F"); // Fri 11 Dec 2026
  });

  it("30D and 90D plot every day as weekly averages with date labels", () => {
    const b30 = bucketTrendDays(days(30), "30D");
    expect(b30).toHaveLength(5);
    expect(b30.reduce((a, b) => a + b.days, 0)).toBe(30);
    expect(b30[4].label).toBe("Dec 5");
    expect(b30[4].longLabel).toBe("Dec 5 – Dec 11");
    expect(b30[4].isToday).toBe(true);
    const b90 = bucketTrendDays(days(90), "90D");
    expect(b90).toHaveLength(13);
    expect(b90.reduce((a, b) => a + b.days, 0)).toBe(90);
    expect(chart).not.toContain("Weekly Momentum");
    expect(chart).toContain("RANGE_TITLE[range]");
  });

  it("H12: tooltips pluralise", () => {
    const [one] = bucketTrendDays([{ ...days(1)[0], calories: 0, workoutName: undefined, tasksCount: 1 }], "7D");
    expect(describeBucket(one)).toContain("1 task");
    expect(describeBucket(one)).not.toContain("1 tasks");
  });
});

describe("H8/H10/H11/G24: no invented copy", () => {
  it("never shows a made-up 45 min duration", () => {
    expect(home).not.toContain("|| 45");
    expect(heatmap).not.toContain("|| 45");
  });

  it("daily note only says things computed from the log", () => {
    const base = { targetProtein: 150, goalIsDefault: false, isToday: true, mealsUnknown: false, goalsUnknown: false };
    expect(dailyNote({ ...base, loggedProtein: 0 })).toBeNull();
    expect(dailyNote({ ...base, loggedProtein: 80 })).toBe("You've logged 80g protein so far. 70g to reach your 150g goal.");
    expect(dailyNote({ ...base, loggedProtein: 80, goalIsDefault: true })).toContain("150g default goal");
    expect(dailyNote({ ...base, loggedProtein: 80, isToday: false })).not.toContain("so far");
    expect(dailyNote({ ...base, loggedProtein: 80, mealsUnknown: true })).toBeNull();
    expect(home).not.toMatch(/MINDFUL WHISPER|Based on your log|Fresh slate today|Great session in the books/);
    expect(home).toContain("DAILY NOTE");
  });

  it("drops jargon and the hard-coded name", () => {
    expect(home).not.toMatch(/CIRCADIAN ALIGNMENT|TARGET PROTEIN SYNTHESIS|execution cadence/);
    expect(home).not.toContain('"Ayush"');
  });
});

describe("H13: today rolls over", () => {
  it("recomputes today on visibility/focus and builds the week from it", () => {
    expect(home).toContain('addEventListener("visibilitychange"');
    expect(home).toContain('addEventListener("focus"');
    const week = weekDatesFor(new Date(2026, 11, 11));
    expect(week[0].dateStr).toBe("2026-12-07");
    expect(week[4]).toMatchObject({ dateStr: "2026-12-11", isToday: true, fullLabel: "Friday, December 11" });
    expect(formatDayLong("2026-12-08")).toBe("Tuesday, Dec 8");
  });

  it("streak counts back from today, or from yesterday if today is empty", () => {
    const now = new Date(2026, 11, 11, 9);
    expect(computeStreak(new Set(["2026-12-11", "2026-12-10", "2026-12-08"]), now)).toBe(2);
    expect(computeStreak(new Set(["2026-12-10", "2026-12-09"]), now)).toBe(2);
    expect(computeStreak(new Set(["2026-12-09"]), now)).toBe(0);
  });
});

describe("H2/H15/H17/H18/H20/G25: accessibility and cleanup", () => {
  it("labels week days, chips, heatmap cells; hides emoji; allows copying", () => {
    expect(home).toContain("aria-pressed={isSelected}");
    expect(home).toContain("day.fullLabel");
    expect(home).not.toContain("select-none");
    expect(home).toContain('<span aria-hidden="true">🔥</span>');
    expect(chart).toContain("aria-pressed={range === r}");
    expect(chart).not.toContain('role="button"');
    expect(heatmap).toContain("of 3 habits`}");
    expect(heatmap).toContain('<span aria-hidden="true">🔥</span>');
  });

  it("dead dashboard components are gone", () => {
    expect(fs.existsSync(path.join(root, "components/dashboard/ActivityHeatmap.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(root, "components/dashboard/DayMomentumProgress.tsx"))).toBe(false);
  });
});
