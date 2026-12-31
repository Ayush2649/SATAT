import { describe, expect, it } from "vitest";
import {
  dayMarks, dayRows, foodArcs, isFullDay, mealsBySlot, monthDays, nextStep, orbitLine, ringParts, shiftMonth, sortTasks,
} from "@/components/dashboard/today/dayPlan";
import { handToOrbit, takeForOrbit } from "@/lib/orbit/handoff";
import type { MealEntry, Task, WorkoutSession } from "@/types";

const at = (h: number, m = 0, day = 31) => new Date(2026, 11, day, h, m).getTime();
const meal = (mealType: string, createdAt = at(9), over: Partial<MealEntry> = {}) =>
  ({ id: mealType + createdAt, userId: "u", date: "2026-12-31", name: "Poha", mealType, macros: { calories: 300, proteinG: 10, carbsG: 40, fatG: 8 }, createdAt, ...over }) as MealEntry;
const task = (id: string, over: Partial<Task> = {}) => ({ id, title: id, status: "pending", projectId: "p", userId: "u", createdAt: 1, frequency: "daily", ...over }) as Task;
const session = (over: Partial<WorkoutSession> = {}) => ({ id: "s", userId: "u", date: "2026-12-31", exercises: [], durationMinutes: 30, createdAt: at(18), ...over }) as WorkoutSession;
const none = mealsBySlot([]);

describe("the three rings", () => {
  it("a snack does not close part of Eat, and two breakfasts count once", () => {
    const by = mealsBySlot([meal("breakfast"), meal("breakfast", at(10)), meal("snack")]);
    expect(by.breakfast).toHaveLength(2);
    expect(by.snack).toHaveLength(1);
  });
  it("a day is full only when all three close, and never when nothing was planned", () => {
    expect(isFullDay({ meals: 3, move: 1, tasksDone: 2, tasksTotal: 2 })).toBe(true);
    expect(isFullDay({ meals: 3, move: 1, tasksDone: 1, tasksTotal: 2 })).toBe(false);
    expect(isFullDay({ meals: 3, move: 0.95, tasksDone: 2, tasksTotal: 2 })).toBe(false);
    expect(isFullDay({ meals: 3, move: 1, tasksDone: 0, tasksTotal: 0 })).toBe(false);
    expect(ringParts({ meals: 0, move: 0, tasksDone: 0, tasksTotal: 0 })).toEqual({ eat: 0, move: 0, do: 0 });
  });
});

describe("the next step", () => {
  const base = { logged: none, moved: false, workoutOpen: false, pending: [] as Task[] };
  it("offers the meal for the hour, not one that has passed", () => {
    expect(nextStep({ ...base, hour: 8 })).toEqual({ kind: "meal", slot: "breakfast" });
    expect(nextStep({ ...base, hour: 13 })).toEqual({ kind: "meal", slot: "lunch" });
    expect(nextStep({ ...base, hour: 20 })).toEqual({ kind: "meal", slot: "dinner" });
  });
  it("an open workout comes first; between meals the workout is next", () => {
    expect(nextStep({ ...base, hour: 13, workoutOpen: true })).toEqual({ kind: "workout" });
    expect(nextStep({ ...base, hour: 17 })).toEqual({ kind: "workout" });
    expect(nextStep({ ...base, hour: 9, logged: mealsBySlot([meal("breakfast")]) })).toEqual({ kind: "workout" });
  });
  it("then the most important task, then nothing", () => {
    const pending = [task("low", { priority: "low" }), task("big", { priority: "high" })];
    expect(nextStep({ ...base, hour: 17, moved: true, pending })).toMatchObject({ kind: "task", task: { id: "big" } });
    expect(nextStep({ ...base, hour: 17, moved: true })).toBeNull();
  });
  it("does not push food or a workout after midnight", () => {
    expect(nextStep({ ...base, hour: 2 })).toBeNull();
  });
  it("finished tasks go last", () => {
    expect(sortTasks([task("a", { status: "completed", priority: "high" }), task("b"), task("c", { priority: "medium" })]).map((t) => t.id)).toEqual(["c", "b", "a"]);
  });
});

describe("Orbit's line", () => {
  const day = { meals: 0, move: 0, tasksDone: 0, tasksTotal: 0 };
  const say = (over: Partial<Parameters<typeof orbitLine>[0]>) => orbitLine({ day, next: null, hour: 9, isToday: true, unknown: false, logged: false, ...over });
  it("follows the day", () => {
    expect(say({ next: { kind: "meal", slot: "breakfast" } })).toBe("A fresh day. Breakfast is first.");
    expect(say({ logged: true, day: { ...day, meals: 2 }, next: { kind: "workout" } })).toBe("Food is going well. Your workout is next.");
    expect(say({ logged: true, day: { ...day, move: 1 }, next: { kind: "meal", slot: "dinner" } })).toBe("Nice workout. Dinner is next.");
    expect(say({ logged: true, day: { meals: 3, move: 1, tasksDone: 1, tasksTotal: 2 } })).toBe("Almost there. 1 task to go.");
    expect(say({ logged: true, day: { meals: 3, move: 1, tasksDone: 2, tasksTotal: 2 } })).toContain("That’s the whole day");
  });
  it("says so when the day could not be loaded, and never calls an unread day empty", () => {
    expect(say({ unknown: true })).toBe("I couldn’t load all of this day.");
    expect(say({ unknown: true, isToday: false })).not.toContain("Nothing");
  });
  it("talks about an earlier day in the past", () => {
    expect(say({ isToday: false })).toBe("Nothing was logged that day.");
    expect(say({ isToday: false, logged: true })).toBe("Here’s how that day went.");
  });
});

describe("food ring", () => {
  it("fills to the share of the goal, split by where the calories came from", () => {
    const arcs = foodArcs({ p: 25, c: 25, f: 0 }, 0.5);
    expect(arcs.map((a) => a.from)).toEqual([0, 25, 50]);
    expect(arcs[2].len).toBe(0);
  });
  it("stops at one full turn, and stays empty without food", () => {
    const arcs = foodArcs({ p: 100, c: 0, f: 0 }, 3);
    expect(arcs[0].len).toBeLessThanOrEqual(100);
    expect(foodArcs({ p: 0, c: 0, f: 0 }, 0).every((a) => a.len === 0)).toBe(true);
  });
});

describe("your day", () => {
  it("puts things in the order they happened, open ones at their usual place without a time", () => {
    const rows = dayRows({ date: "2026-12-31", meals: [meal("breakfast", at(9))], session: session({ createdAt: at(7) }), showOpen: true });
    expect(rows.map((r) => (r.kind === "meal" ? r.slot : "workout"))).toEqual(["workout", "breakfast", "lunch", "dinner"]);
    expect(rows[2].time).toBeNull();
  });
  it("shows no clock time for something added on a later day", () => {
    const [row] = dayRows({ date: "2026-12-30", meals: [meal("lunch", at(22), { date: "2026-12-30" })], showOpen: false });
    expect(row.time).toBeNull();
  });
  it("an earlier day lists only what was logged", () => {
    expect(dayRows({ date: "2026-12-30", meals: [], showOpen: false })).toEqual([]);
  });
});

describe("the month", () => {
  it("starts on the right weekday and steps over the new year", () => {
    expect(monthDays("2026-12")).toMatchObject({ blanks: 1, name: "December" });
    expect(monthDays("2026-12").dates).toHaveLength(31);
    expect(monthDays("2028-02").dates).toHaveLength(29);
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
  it("marks a day for a meal, a workout and a finished task", () => {
    const marks = dayMarks([meal("lunch")], [session({ date: "2026-12-30" })], [task("a", { status: "completed", completedAt: at(10) }), task("b", { dueDate: "2026-12-29" })]);
    expect(marks.get("2026-12-31")).toEqual({ e: 1, m: 0, d: 1 });
    expect(marks.get("2026-12-30")).toEqual({ e: 0, m: 1, d: 0 });
    expect(marks.has("2026-12-29")).toBe(false);
  });
});

describe("a message for Orbit", () => {
  it("is handed over once", () => {
    handToOrbit("  2 eggs  ");
    expect(takeForOrbit()).toBe("2 eggs");
    expect(takeForOrbit()).toBeNull();
  });
  it("is dropped when empty or old, so it can't be sent by surprise later", () => {
    handToOrbit("   ");
    expect(takeForOrbit()).toBeNull();
    handToOrbit("2 eggs", 1_000);
    expect(takeForOrbit(1_000 + 60_000)).toBeNull();
  });
});
