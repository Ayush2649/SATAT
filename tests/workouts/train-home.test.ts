import { describe, expect, it } from "vitest";
import type { WorkoutSession, WorkoutTemplate } from "@/types";
import { finishSummary } from "@/lib/workouts/finish";
import { buildPlanDay } from "@/lib/workouts/planBuilder";
import { lastWorkout, musclesText, namesText, shortWorkout, workoutMinutes } from "@/lib/workouts/trainHome";
import { shortWorkoutName, weekSteps } from "@/lib/workouts/week";

const TODAY = "2026-12-31"; // a Thursday
const tpl = (id: string, name: string, moves: [string, number, number][] = []): WorkoutTemplate => ({
  id, userId: "u", name, createdAt: 0,
  exercises: moves.map(([n, defaultSets, defaultReps], i) => ({ id: `${id}${i}`, name: n, defaultSets, defaultReps, defaultUnit: "bodyweight" })),
});
const done = (id: string, date: string, name: string, over = {}): WorkoutSession => ({
  id, userId: "u", date, name, durationMinutes: 40, createdAt: Number(date.replace(/-/g, "")), status: "completed",
  exercises: [{ id: "e", name: "Push-ups", sets: [{ id: "s", reps: 10, unit: "bodyweight", completed: true }] }], ...over,
} as WorkoutSession);
const PLAN = [tpl("a", "Compound Upper A"), tpl("b", "Compound Lower A"), tpl("c", "Compound Upper B"), tpl("d", "Compound Lower B")];
const steps = (sessions: WorkoutSession[], nextId: string, daysPerWeek: number | null = 4) => weekSteps({ sessions, plan: PLAN, nextId, daysPerWeek, today: TODAY });

describe("short names for the week's steps", () => {
  it.each([["Compound Lower A", "Lower A"], ["Lower Body B", "Lower B"], ["Full Body Compound C", "Day C"], ["Push Day", "Push"], ["Upper Body", "Upper"], ["Hotel room circuit", "Hotel room"], ["", "Workout"], [undefined, "Workout"]])("%s", (name, short) => {
    expect(shortWorkoutName(name)).toBe(short);
  });
});

describe("the week's steps", () => {
  it("ticks what was done, marks today's, and names the rest from the plan", () => {
    expect(steps([done("1", "2026-12-28", "Compound Upper A"), done("2", "2026-12-29", "Compound Lower A"), done("old", "2026-12-27", "x")], "c")).toEqual({
      done: 2, target: 4,
      steps: [{ label: "Upper A", state: "done" }, { label: "Lower A", state: "done" }, { label: "Upper B", state: "today" }, { label: "Lower B", state: "ahead" }],
    });
  });
  it("nothing more is asked for today once today is done", () => {
    expect(steps([done("1", TODAY, "Compound Upper A")], "b")!.steps.map((s) => s.state)).toEqual(["done", "ahead", "ahead", "ahead"]);
  });
  it("two workouts in one day fill one step, and extra days never break the row", () => {
    const five = ["28", "29", "30", "31"].map((d) => done(d, `2026-12-${d}`, "Compound Upper A"));
    expect(steps([five[0], done("again", "2026-12-28", "Walk")], "b")!.done).toBe(1);
    const w = steps(five, "b", 2)!;
    expect(w).toMatchObject({ done: 4, target: 2 });
    expect(w.steps.map((s) => s.state)).toEqual(["done", "done"]);
  });
  it("no chosen number of days means no steps, and an unfinished workout is not counted", () => {
    expect(steps([], "a", null)).toBeNull();
    expect(steps([done("1", TODAY, "x", { status: "in-progress" })], "a")!.done).toBe(0);
  });
  it("the finish screen shows the same steps, with the one just done ticked", () => {
    const now = done("now", TODAY, "Compound Lower A");
    const f = finishSummary({ session: now, history: [done("1", "2026-12-29", "Compound Upper A")], today: TODAY, plan: PLAN, daysPerWeek: 4 });
    expect(f.week).toMatchObject({ done: 2, target: 4 });
    expect(f.week.steps.map((s) => `${s.label} ${s.state}`)).toEqual(["Upper A done", "Lower A done", "Upper B ahead", "Lower B ahead"]);
    expect(f.reps).toBe(10);
  });
});

describe("Only 20 minutes?", () => {
  const legs = tpl("l", "Lower A", [["Bodyweight Squats", 4, 12], ["Glute Bridges", 3, 12], ["Pulse Squats", 3, 12], ["Plank", 3, 40], ["Bodyweight Calf Raises", 3, 15]]);
  it("keeps the first move for each muscle, in order, and really fits", () => {
    const short = shortWorkout(legs, 90)!;
    expect(short.exercises.map((e) => e.name)).toEqual(["Bodyweight Squats", "Glute Bridges"]);
    expect(short.exercises.every((e) => e.defaultSets <= 3)).toBe(true);
    expect(workoutMinutes(short.exercises, 90)).toBeLessThanOrEqual(20);
    expect(short).toMatchObject({ id: "l", name: "Lower A" }); // counts as the same plan workout
    expect(legs.exercises[0].defaultSets).toBe(4); // the plan is untouched
  });
  it("shorter rests leave room for more", () => {
    expect(shortWorkout(legs, 60)!.exercises.length).toBeGreaterThan(2);
  });
  it("is not offered when the workout is short already", () => {
    expect(shortWorkout(tpl("s", "x", [["Push-ups", 2, 10], ["Plank", 2, 30], ["Bodyweight Squats", 2, 10]]), 60)).toBeNull();
    expect(shortWorkout(tpl("s", "x", [["Push-ups", 9, 20], ["Plank", 9, 60]]), 180)).toBeNull();
  });
  it("fits 20 minutes for every plan the app builds, at the usual rest", () => {
    for (const equipmentAccess of ["bodyweight_only", "home_dumbbells", "commercial_gym"] as const)
      for (const day of ["upper_a", "lower_a", "a"]) {
        const prefix = { bodyweight_only: "bw", home_dumbbells: "db", commercial_gym: "gym_comp" }[equipmentAccess];
        const exercises = buildPlanDay(`${prefix}_${day}`, { equipmentAccess, trainingExperience: "intermediate", availableTrainingTimeMinutes: "45-60", focusGoal: "muscle_gain" } as any);
        expect(exercises.length).toBeGreaterThan(3);
        const short = shortWorkout({ ...legs, exercises }, 90)!;
        expect(short.exercises.length).toBeGreaterThanOrEqual(2);
        expect(workoutMinutes(short.exercises, 90), `${prefix}_${day}`).toBeLessThanOrEqual(20);
      }
  });
});

describe("Train's words", () => {
  it("names muscles plainly, most trained first", () => {
    expect(musclesText([{ name: "Bodyweight Squats", defaultSets: 4 }, { name: "Glute Bridges", defaultSets: 3 }])).toBe("Thighs and glutes");
    expect(musclesText([{ name: "Something made up" }])).toBe("");
    expect(namesText([{ name: "Squats" }, { name: "Push-ups" }, { name: "Plank" }])).toBe("Squats, Push-ups and Plank");
  });
  it("the last workout is the last one before today, with what got better", () => {
    const better = done("2", "2026-12-26", "Push Day", { exercises: [{ id: "e", name: "Push-ups", sets: [{ id: "s", reps: 13, unit: "bodyweight", completed: true }] }] });
    expect(lastWorkout([done("3", TODAY, "Legs"), done("1", "2026-12-20", "Push Day"), better], TODAY)).toMatchObject({
      id: "2", name: "Push Day", when: "Last Saturday, 40 min", win: "Push-ups: 3 more reps than last time",
    });
    expect(lastWorkout([done("3", TODAY, "Legs")], TODAY)).toBeNull();
    expect(lastWorkout([done("1", "2026-12-30", "Legs", { durationIsDefault: true })], TODAY)).toMatchObject({ when: "Yesterday", win: null });
  });
});
