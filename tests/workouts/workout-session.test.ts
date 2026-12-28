import { describe, it, expect } from "vitest";
import type { ExerciseLog, SetLog, WorkoutSession } from "@/types";
import { DEFAULT_REST_SECONDS, clockText, finishedMinutes, parseRestSeconds, restLeft, startAfterFirstTick } from "@/lib/workouts/timers";
import { activeSet, isExerciseDone, stepAmount, stepSizes, workoutProgress } from "@/lib/workouts/activeWorkout";
import { goalFor } from "@/lib/workouts/progress";
import { lastTimeText } from "@/lib/workouts/sets";
import { buildExercise, isBodyweightExercise, mainMuscle, suggestExercises, EXERCISE_NAMES } from "@/lib/workouts/exerciseSearch";
import { homeWorkout } from "@/lib/workouts/homeWorkout";
import { normalizeTemplateToExercises } from "@/lib/workouts/normalization";
import { parseWorkoutDraft } from "@/lib/workouts/draft";
import { WORKOUT_PRESETS } from "@/lib/workoutPresets";

const MIN = 60_000;
let n = 0;
const set = (over: Partial<SetLog> = {}): SetLog => ({ id: `s${n++}`, reps: 0, weight: 0, unit: "kg", completed: false, ...over });
const ex = (name: string, sets: SetLog[], over: Partial<ExerciseLog> = {}): ExerciseLog => ({ id: name, name, sets, ...over });

describe("workout clock", () => {
  it("reads as minutes and seconds, then hours", () => {
    expect(clockText(0)).toBe("0:00");
    expect(clockText(65_400)).toBe("1:05");
    expect(clockText(61 * MIN + 5000)).toBe("1:01:05");
    expect(clockText(-500)).toBe("0:00");
  });
  it("saves the time really spent", () => {
    expect(finishedMinutes({ startedAt: 0, lastTickAt: 41 * MIN, now: 43 * MIN })).toBe(43);
  });
  it("ends at the last set when Finish was forgotten", () => {
    expect(finishedMinutes({ startedAt: 0, lastTickAt: 50 * MIN, now: 200 * MIN })).toBe(50);
  });
  it("has no answer when nothing was timed or it was only typed in afterwards", () => {
    expect(finishedMinutes({ startedAt: null, lastTickAt: null, now: 40 * MIN })).toBeNull();
    expect(finishedMinutes({ startedAt: 0, lastTickAt: 2 * MIN, now: 3 * MIN })).toBeNull();
    expect(finishedMinutes({ startedAt: 0, lastTickAt: null, now: 300 * MIN })).toBeNull();
    expect(finishedMinutes({ startedAt: 0, lastTickAt: 7 * MIN, now: 7 * MIN, sets: 18 })).toBeNull();
    expect(finishedMinutes({ startedAt: 0, lastTickAt: 7 * MIN, now: 7 * MIN, sets: 6 })).toBe(7);
  });
  it("a workout opened long before the first set starts at that set", () => {
    expect(startAfterFirstTick(0, 10 * MIN)).toBe(0);
    expect(startAfterFirstTick(0, 120 * MIN)).toBe(120 * MIN);
    expect(startAfterFirstTick(null, 5)).toBe(5);
  });
});

describe("rest timer", () => {
  it("counts down from the clock, so a locked phone does not slow it", () => {
    expect(restLeft(90_000, 0)).toBe(90);
    expect(restLeft(90_000, 89_100)).toBe(1);
    expect(restLeft(90_000, 95_000)).toBe(0);
  });
  it("remembers the chosen length, or uses 90 seconds", () => {
    expect(parseRestSeconds(null)).toBe(DEFAULT_REST_SECONDS);
    expect(parseRestSeconds("0")).toBe(0);
    expect(parseRestSeconds("120")).toBe(120);
    expect(parseRestSeconds("junk")).toBe(DEFAULT_REST_SECONDS);
    expect(parseRestSeconds("99999")).toBe(DEFAULT_REST_SECONDS);
  });
});

describe("progress and the set to do now", () => {
  const list = [
    ex("Bench Press", [set({ id: "a1", reps: 8, completed: true }), set({ id: "a2", reps: 8 })]),
    ex("Plank", [set({ id: "b1", reps: 30, unit: "bodyweight", completed: true })]),
    ex("Squats", [set({ id: "c1", reps: 5 })]),
  ];
  it("counts ticked sets and knows a finished exercise", () => {
    expect(workoutProgress(list)).toEqual({ done: 2, total: 4 });
    expect(isExerciseDone(list[1])).toBe(true);
    expect(isExerciseDone(list[0])).toBe(false);
    expect(isExerciseDone(ex("Empty", []))).toBe(false);
  });
  it("is the first unticked set, or the next one in the exercise just used", () => {
    expect(activeSet(list, null)?.setId).toBe("a2");
    expect(activeSet(list, "Squats")?.setId).toBe("c1");
    expect(activeSet(list, "Plank")?.setId).toBe("a2");
    expect(activeSet([list[1]], null)).toBeNull();
  });
});

describe("the − and + buttons", () => {
  it("weight moves by 2.5 kg, reps by 1, holds by 5 seconds", () => {
    expect(stepSizes(ex("Bench Press", [set()]))).toEqual({ weight: 2.5, amount: 1 });
    expect(stepSizes(ex("Plank", [set({ unit: "bodyweight" })]))).toEqual({ weight: 0, amount: 5 });
  });
  it("never goes below zero or over the limit", () => {
    expect(stepAmount(60, 2.5, 1000)).toBe(62.5);
    expect(stepAmount(1, -2.5, 1000)).toBe(0);
    expect(stepAmount(1000, 2.5, 1000)).toBe(1000);
    expect(stepAmount(0.1, 0.2, 1000)).toBe(0.3);
  });
});

describe("last time and today's target", () => {
  const last = [set({ reps: 9, weight: 60, completed: true }), set({ reps: 9, weight: 60, completed: true }), set({ reps: 8, weight: 60, completed: true })];
  it("puts last time on one line", () => {
    expect(lastTimeText({ name: "Bench Press", sets: last })).toBe("60kg × 9, 9, 8");
    expect(lastTimeText({ name: "Squats", sets: [set({ reps: 8, weight: 60 }), set({ reps: 6, weight: 70 })] })).toBe("60kg × 8 · 70kg × 6");
    expect(lastTimeText({ name: "Pull-ups", sets: [set({ reps: 8, unit: "bodyweight" }), set({ reps: 7, unit: "bodyweight" })] })).toBe("8, 7 reps");
    expect(lastTimeText({ name: "Plank", sets: [set({ reps: 30, unit: "bodyweight" }), set({ reps: 25, unit: "bodyweight" })] })).toBe("30, 25 sec");
    expect(lastTimeText({ name: "Bench Press", sets: [] })).toBe("");
  });
  it("matches the target the summary gave", () => {
    expect(goalFor({ name: "Bench Press", sets: last })).toBe("60 kg × 10 reps");
    expect(goalFor({ name: "Bench Press", sets: [set({ completed: true, reps: 12, weight: 60 })] })).toBe("62.5 kg × 8–10 reps");
    expect(goalFor({ name: "Pull-ups", sets: [set({ completed: true, reps: 8, unit: "bodyweight" })] })).toBe("9 reps");
    expect(goalFor({ name: "Plank", sets: [set({ completed: true, reps: 30, unit: "bodyweight" })] })).toBe("35 seconds");
    expect(goalFor({ name: "Bench Press", sets: [] })).toBeNull();
  });
});

describe("loading a plan fills in last time's numbers", () => {
  const push = WORKOUT_PRESETS[0];
  const last = new Map([["bench press", [set({ reps: 9, weight: 62.5 }), set({ reps: 7, weight: 62.5 })]]]);
  it("weight and reps, set by set", () => {
    const bench = normalizeTemplateToExercises(push, undefined, last)[0];
    expect(bench.sets.map((s) => [s.weight, s.reps])).toEqual([[62.5, 9], [62.5, 7], [62.5, 7], [62.5, 7]]);
  });
  it("without history keeps the plan's reps and leaves the weight empty", () => {
    const bench = normalizeTemplateToExercises(push)[0];
    expect(bench.sets[0]).toMatchObject({ weight: 0, reps: 8 });
  });
  it("holds take last time's seconds", () => {
    const core = { ...push, exercises: [{ id: "p", name: "Plank", defaultSets: 2, defaultReps: 30, defaultUnit: "bodyweight" as const }] };
    const plank = normalizeTemplateToExercises(core, undefined, new Map([["plank", [set({ reps: 45, durationSeconds: 45, unit: "bodyweight" })]]]))[0];
    expect(plank.sets.map((s) => s.durationSeconds)).toEqual([45, 45]);
  });
});

describe("adding an exercise", () => {
  it("suggests by the start of a word, best match first", () => {
    expect(suggestExercises("push", [])[0].name).toBe("Push-ups");
    expect(suggestExercises("push up", []).map((s) => s.name)).toContain("Push-ups");
    expect(suggestExercises("ohp", [])[0].name).toBe("Overhead Press");
    expect(suggestExercises("bench", [])[0].name).toBe("Bench Press");
    expect(suggestExercises("zzzz", [])).toEqual([]);
  });
  it("puts the user's own exercises first and lists nothing twice", () => {
    const names = suggestExercises("", ["Zercher Squat", "bench press"]).map((s) => s.name);
    expect(names.slice(0, 2)).toEqual(["Zercher Squat", "bench press"]);
    expect(names.filter((x) => /^bench press$/i.test(x))).toHaveLength(1);
    expect(new Set(EXERCISE_NAMES).size).toBe(EXERCISE_NAMES.length);
  });
  it("knows bodyweight moves, unless the name says otherwise", () => {
    for (const name of ["Push up", "Pull-ups", "Sit-ups", "Bodyweight Squats", "Plank"]) expect(isBodyweightExercise(name), name).toBe(true);
    for (const name of ["Bench Press", "Weighted Pull-ups", "Squats", "My own move"]) expect(isBodyweightExercise(name), name).toBe(false);
  });
  it("names the muscle in plain words, and nothing when it is unknown", () => {
    expect(mainMuscle("Push-ups")).toBe("Chest");
    expect(mainMuscle("Leg Curls")).toBe("Hamstrings");
    expect(mainMuscle("My own move")).toBe("");
  });
  it("starts from last time, else from one clean set", () => {
    const again = buildExercise("Bench Press", [set({ reps: 9, weight: 60, completed: true }), set({ reps: 8, weight: 60, completed: true })]);
    expect(again.sets.map((s) => [s.weight, s.reps, s.completed])).toEqual([[60, 9, false], [60, 8, false]]);
    const fresh = buildExercise("Push up", undefined);
    expect(fresh.sets).toHaveLength(1);
    expect(fresh.sets[0]).toMatchObject({ unit: "bodyweight", reps: 0, completed: false });
    expect(fresh.sets[0]).not.toHaveProperty("weight");
    expect(buildExercise("Cable Row", undefined).sets[0]).toMatchObject({ unit: "kg", weight: 0 });
  });
});

describe("Home knows the plan", () => {
  const plan = WORKOUT_PRESETS.slice(0, 3);
  const done = (name: string, date: string) => ({ id: name, name, date, status: "completed", createdAt: 1, exercises: [] }) as unknown as WorkoutSession;
  const draft = { exercises: [ex("Squats", [set({ reps: 5, completed: true }), set({ reps: 5 })])], cardioLogs: [], title: "Leg Day" };
  it("names the next workout in the plan", () => {
    const card = homeWorkout({ today: "2026-12-28", plan, sessions: [done("Push Day", "2026-12-20")], draft: null });
    expect(card).toMatchObject({ kind: "next", title: "Pull Day", cta: "Start workout", href: "/dashboard/workout?start=preset-pull" });
    expect(card?.subtitle).toContain("6 exercises");
  });
  it("offers to continue an unfinished workout first", () => {
    expect(homeWorkout({ today: "2026-12-28", plan, sessions: [], draft })).toMatchObject({
      kind: "continue", title: "Leg Day", subtitle: "1 of 2 sets done", cta: "Continue workout", href: "/dashboard/workout",
    });
  });
  it("says nothing it does not know", () => {
    expect(homeWorkout({ today: "2026-12-28", plan: [], sessions: [], draft: null })).toBeNull();
  });
});

describe("leaving Train keeps the clock and the rest", () => {
  const ctx = { userId: "u", today: "2026-12-24", now: 1_000_000 };
  const raw = (over = {}) => JSON.stringify({ v: 1, userId: "u", day: "2026-12-24", savedAt: 999_000, exercises: [ex("Squats", [set()])], cardioLogs: [], duration: 45, title: "", isEditingSession: true, ...over });
  it("restores real times and ignores bad ones", () => {
    expect(parseWorkoutDraft(raw({ startedAt: 900_000, lastTickAt: 950_000, restEndsAt: 1_050_000 }), ctx)).toMatchObject({ startedAt: 900_000, lastTickAt: 950_000, restEndsAt: 1_050_000 });
    expect(parseWorkoutDraft(raw({ startedAt: "x", lastTickAt: 5_000_000 }), ctx)).toMatchObject({ startedAt: null, lastTickAt: null, restEndsAt: null });
  });
});
