import { describe, it, expect } from "vitest";
import { dateInTz, hourInTz, mealLogged, pendingTaskCount, decideReminder, effectivePrefs } from "@/lib/push/reminderRules";

const at = (iso: string) => new Date(iso).getTime();

describe("dateInTz", () => {
  it("gives the user's calendar day, not the server's", () => {
    const now = new Date("2026-12-16T20:00:00Z"); // 01:30 on the 17th in India
    expect(dateInTz(now, "Asia/Kolkata")).toBe("2026-12-17");
    expect(dateInTz(now, "America/Los_Angeles")).toBe("2026-12-16");
  });
  it("falls back to India time for an unknown timezone", () => {
    expect(dateInTz(new Date("2026-12-16T20:00:00Z"), "Not/AZone")).toBe("2026-12-17");
    expect(hourInTz(at("2026-12-16T03:00:00Z"), "Asia/Kolkata")).toBe(8);
  });
});

describe("mealLogged", () => {
  const tz = "Asia/Kolkata";
  it("matches the stored slot, any letter case", () => {
    expect(mealLogged([{ mealType: "Breakfast" }], "breakfast", tz)).toBe(true);
    expect(mealLogged([{ mealType: "lunch" }], "breakfast", tz)).toBe(false);
  });
  it("uses a legacy name prefix, then the time it was logged in the user's timezone", () => {
    expect(mealLogged([{ name: "Dinner: dal rice" }], "dinner", tz)).toBe(true);
    // 03:00 UTC is 08:30 in India: a breakfast
    expect(mealLogged([{ name: "poha", createdAt: at("2026-12-16T03:00:00Z") }], "breakfast", tz)).toBe(true);
    expect(mealLogged([{ name: "poha", createdAt: at("2026-12-16T03:00:00Z") }], "dinner", tz)).toBe(false);
  });
  it("a snack never counts as a main meal, and no meals means not logged", () => {
    expect(mealLogged([{ mealType: "snack" }], "lunch", tz)).toBe(false);
    expect(mealLogged([], "lunch", tz)).toBe(false);
  });
});

describe("pendingTaskCount", () => {
  it("counts pending tasks with no due date or due today or earlier", () => {
    const tasks = [
      { status: "pending" }, { status: "pending", dueDate: "2026-12-16" }, { status: "pending", dueDate: "2026-12-10" },
      { status: "pending", dueDate: "2026-12-17" }, { status: "completed", dueDate: "2026-12-16" },
    ];
    expect(pendingTaskCount(tasks, "2026-12-16")).toBe(3);
  });
});

describe("decideReminder", () => {
  const base = { meals: [], workouts: [], tasks: [], today: "2026-12-16", tz: "Asia/Kolkata" };
  it("skips a meal reminder when that meal is logged, sends otherwise", () => {
    expect(decideReminder("lunch", { ...base, meals: [{ mealType: "lunch" }] }).send).toBe(false);
    expect(decideReminder("lunch", { ...base, meals: [{ mealType: "breakfast" }] }).send).toBe(true);
  });
  it("skips the workout reminder when a session exists today, even one in progress", () => {
    expect(decideReminder("workout", { ...base, workouts: [{ status: "in-progress" }] }).send).toBe(false);
    expect(decideReminder("workout", base).send).toBe(true);
  });
  it("skips the task reminder with nothing pending, and says how many otherwise", () => {
    expect(decideReminder("tasks", base).send).toBe(false);
    expect(decideReminder("tasks", { ...base, tasks: [{ status: "pending" }] }))
      .toEqual({ send: true, body: "You have 1 task pending. Knock it out before bed." });
    expect(decideReminder("tasks", { ...base, tasks: [{ status: "pending" }, { status: "pending" }, { status: "pending" }] }).body)
      .toBe("You have 3 tasks pending. Knock them out before bed.");
  });
  it("sends when the day's data could not be read", () => {
    expect(decideReminder("dinner", null).send).toBe(true);
    expect(decideReminder("tasks", null)).toEqual({ send: true });
  });
});

describe("effectivePrefs", () => {
  it("uses default times in India time when nothing is saved", () => {
    const p = effectivePrefs(undefined);
    expect(p.breakfastTime).toBe("08:00");
    expect(p.timezone).toBe("Asia/Kolkata");
  });
  it("keeps saved times and timezone, and ignores saved off switches", () => {
    const p = effectivePrefs({ lunchTime: "14:15", timezone: "Europe/London", mealReminders: false, workoutReminders: false, taskReminders: false } as any);
    expect(p.lunchTime).toBe("14:15");
    expect(p.timezone).toBe("Europe/London");
    expect(p.mealReminders && p.workoutReminders && p.taskReminders).toBe(true);
  });
  it("replaces a malformed time with the default", () => {
    expect(effectivePrefs({ dinnerTime: "7pm" } as any).dinnerTime).toBe("19:30");
  });
});
