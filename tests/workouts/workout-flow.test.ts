import { describe, it, expect } from "vitest";
import fs from "node:fs";
import type { ExerciseLog, SetLog, WorkoutSession, WorkoutTemplate } from "@/types";
import { formatSet, isTimedExercise, setColumns, setSeconds, toSavedExercises, topSetOf, workSignature } from "@/lib/workouts/sets";
import { reviewPreview, reviewSections } from "@/lib/workouts/review";
import { nextAssignedTemplate } from "@/lib/workouts/nextWorkout";
import { countSets, nextSetAfter, selectSetsToSave } from "@/lib/workouts/logging";
import { normalizeTemplateToExercises, normalizeExercisesToTemplateExercises } from "@/lib/workouts/normalization";
import { compareWithLastTime, trendPercent } from "@/lib/workouts/progress";
import { WORKOUT_PRESETS } from "@/lib/workoutPresets";

const read = (p: string) => fs.readFileSync(p, "utf8");
const set = (over: Partial<SetLog> = {}): SetLog => ({ id: "s", reps: 0, weight: 0, unit: "kg", completed: false, ...over });
const ex = (name: string, sets: SetLog[], over: Partial<ExerciseLog> = {}): ExerciseLog => ({ id: name, name, sets, ...over });

describe("holds are timed, not counted", () => {
  it("knows which exercises are held for time", () => {
    for (const n of ["Plank", "Side Plank", "Planks", "Wall Sit", "Dead Hang", "L-Sit", "Hollow Body Hold"]) {
      expect(isTimedExercise({ name: n }), n).toBe(true);
    }
    for (const n of ["Plank Shoulder Taps", "Plank Jacks", "Plank to Push-up", "Side Plank Hip Dips", "Pike Push-up Holds", "Bench Press", "Hanging Leg Raise", "Sit-ups", "Kettlebell Swing"]) {
      expect(isTimedExercise({ name: n }), n).toBe(false);
    }
  });
  it("trusts what was logged over the name", () => {
    expect(isTimedExercise({ name: "Horse stance", type: "isometric" })).toBe(true);
    expect(isTimedExercise({ name: "Horse stance", sets: [{ durationSeconds: 40 }] })).toBe(true);
  });
  it("reads old planks, whose seconds were saved as reps", () => {
    expect(setSeconds({ reps: 30 })).toBe(30);
    expect(setSeconds({ reps: 1, durationSeconds: 45 })).toBe(45);
  });
});

describe("a set reads the same everywhere", () => {
  it("weight, bodyweight, timed, distance and no-weight sets", () => {
    expect(formatSet(set({ reps: 8, weight: 60 }), { name: "Bench Press" })).toBe("60kg × 8");
    expect(formatSet(set({ reps: 5, weight: 100, unit: "lbs" }), { name: "Bench Press" })).toBe("100lb × 5");
    expect(formatSet(set({ reps: 8, unit: "bodyweight" }), { name: "Pull-ups" })).toBe("BW × 8");
    expect(formatSet(set({ reps: 30, unit: "bodyweight" }), { name: "Plank" })).toBe("30 sec");
    expect(formatSet(set({ reps: 1, unit: "bodyweight", durationSeconds: 90 }), { name: "Plank" })).toBe("90 sec");
    expect(formatSet(set({ reps: 1, distance: 5, distanceUnit: "km" }), { name: "Run" })).toBe("5 km");
    expect(formatSet(set({ reps: 1 }), { name: "Run", type: "cardio", distance: 3 })).toBe("3 km");
    expect(formatSet(set({ reps: 12 }), { name: "Tricep Pushdown" })).toBe("12 reps");
    expect(formatSet(set({ reps: 1 }), { name: "Tricep Pushdown" })).toBe("1 rep");
  });
  it("top set: heaviest, then most reps; longest hold for timed work", () => {
    expect(topSetOf(ex("Bench Press", [set({ weight: 60, reps: 8 }), set({ weight: 60, reps: 10 })]))?.reps).toBe(10);
    expect(topSetOf(ex("Pull-ups", [set({ unit: "bodyweight", reps: 7 }), set({ unit: "bodyweight", reps: 9 })]))?.reps).toBe(9);
    expect(topSetOf(ex("Plank", [set({ reps: 1, durationSeconds: 30 }), set({ reps: 1, durationSeconds: 50 })]))?.durationSeconds).toBe(50);
    expect(topSetOf(ex("Plank", []))).toBeUndefined();
  });
});

describe("saving keeps holds and distances", () => {
  it("keeps seconds, distance, type and notes, with no undefined values", () => {
    const saved = toSavedExercises([
      ex("Plank", [set({ reps: 1, unit: "bodyweight", durationSeconds: 45, completed: true })], { type: "isometric", duration: 30, durationUnit: "seconds" }),
      ex("Run", [set({ reps: 1, unit: "km", distance: 5, distanceUnit: "km" })], { type: "cardio", notes: "easy" }),
      ex("Bench Press", [set({ reps: 8, weight: 60 })]),
    ]);
    expect(saved[0]).toMatchObject({ type: "isometric", duration: 45, durationUnit: "seconds" });
    expect(saved[0].sets[0]).toMatchObject({ durationSeconds: 45, reps: 45, weight: 0, completed: true });
    expect(saved[1]).toMatchObject({ type: "cardio", notes: "easy" });
    expect(saved[1].sets[0]).toMatchObject({ distance: 5, distanceUnit: "km" });
    expect(saved[2].sets[0]).toEqual({ id: "s", reps: 8, weight: 60, unit: "kg", completed: true });
    expect(JSON.stringify(saved)).toBe(JSON.stringify(saved, (_k, v) => v));
    for (const e of saved) for (const o of [e, ...e.sets]) expect(Object.values(o)).not.toContain(undefined);
  });
  it("an unchanged plank does not look like changed work", () => {
    const orbit = { exercises: [ex("Plank", [set({ reps: 1, unit: "bodyweight", durationSeconds: 45 })], { type: "isometric" })] };
    expect(workSignature({ exercises: toSavedExercises(orbit.exercises) })).toBe(workSignature(orbit));
    expect(workSignature({ exercises: [ex("Plank", [set({ reps: 1, unit: "bodyweight", durationSeconds: 60 })])] })).not.toBe(workSignature(orbit));
  });
  it("a hold or a distance with no reps still counts and is saved", () => {
    const list = [ex("Plank", [set({ durationSeconds: 40, completed: true })]), ex("Run", [set({ distance: 2, completed: true })], { type: "cardio" })];
    expect(selectSetsToSave(list, "ticked")).toHaveLength(2);
  });
  it("the next hold copies the last one's seconds", () => {
    expect(nextSetAfter(set({ reps: 40, durationSeconds: 40, unit: "bodyweight" }), "n")).toMatchObject({ reps: 40, durationSeconds: 40, completed: false });
    expect(nextSetAfter(set({ reps: 8, weight: 60 }), "n")).not.toHaveProperty("durationSeconds");
  });
  it("plans load holds as seconds, and templates keep them", () => {
    const tpl = { id: "t", userId: "", name: "Core", createdAt: 0, exercises: [{ id: "p", name: "Plank", defaultSets: 2, defaultReps: 30, defaultUnit: "bodyweight" }] } as WorkoutTemplate;
    const loaded = normalizeTemplateToExercises(tpl);
    expect(loaded[0].sets[0]).toMatchObject({ reps: 30, durationSeconds: 30 });
    expect(normalizeExercisesToTemplateExercises([ex("Plank", [set({ reps: 1, durationSeconds: 50, unit: "bodyweight" })])])[0].defaultReps).toBe(50);
  });
  it("the starter Full Body plank is a real hold, not 1 second", () => {
    const plank = WORKOUT_PRESETS.flatMap((p) => p.exercises).find((e) => e.name === "Plank");
    expect(plank?.defaultReps).toBe(30);
  });
});

describe("progress talks about seconds for holds", () => {
  it("compares seconds, never reps or bodyweight", () => {
    const past = { id: "a", date: "2026-12-14", createdAt: 1, exercises: [ex("Plank", [set({ reps: 30, unit: "bodyweight", completed: true })])] };
    const now = { id: "b", date: "2026-12-16", createdAt: 2, exercises: [ex("Plank", [set({ reps: 45, durationSeconds: 45, unit: "bodyweight", completed: true })])] };
    const [p] = compareWithLastTime(now, [past, now], "2026-12-16");
    expect(p.line).toContain("Last Monday you did 30 seconds; today 45 seconds.");
    expect(p.line).toContain("That's 15 more seconds, up 50%");
    expect(p.next).toBe("Next target: 50 seconds.");
    expect(p.volumePct).toBeNull();
    expect(p.trend).toBe("up");
  });
});

describe("the trend badge", () => {
  it("shows the volume change when only volume moved, never '▼ 0%'", () => {
    const four = Array.from({ length: 4 }, () => set({ reps: 6, weight: 80, completed: true }));
    const past = { id: "a", date: "2026-12-14", createdAt: 1, exercises: [ex("Squats", four)] };
    const now = { id: "b", date: "2026-12-16", createdAt: 2, exercises: [ex("Squats", four.slice(0, 1))] };
    const [p] = compareWithLastTime(now, [past, now], "2026-12-16");
    expect(p.trend).toBe("down");
    expect(trendPercent(p)).toBe(75);
  });
});

describe("the next workout moves through the plan", () => {
  const tpl = (id: string, name: string) => ({ id, name, userId: "u", exercises: [], createdAt: 0 }) as WorkoutTemplate;
  const plan = [tpl("1", "Push Day"), tpl("2", "Pull Day"), tpl("3", "Leg Day")];
  const done = (date: string, name: string, over: Partial<WorkoutSession> = {}) =>
    ({ id: date + name, userId: "u", date, name, exercises: [], durationMinutes: 45, status: "completed", createdAt: 1, ...over }) as WorkoutSession;

  it("starts at the first workout and goes to the one after the last done", () => {
    expect(nextAssignedTemplate(plan, [])?.name).toBe("Push Day");
    expect(nextAssignedTemplate(plan, [done("2026-12-20", "Push Day")])?.name).toBe("Pull Day");
    expect(nextAssignedTemplate(plan, [done("2026-12-20", "Push Day"), done("2026-12-22", "pull  day")])?.name).toBe("Leg Day");
  });
  it("wraps round after the last one", () => {
    expect(nextAssignedTemplate(plan, [done("2026-12-22", "Leg Day")])?.name).toBe("Push Day");
  });
  it("ignores workouts outside the plan and ones still in progress", () => {
    const s = [done("2026-12-20", "Push Day"), done("2026-12-21", "Beach arms"), done("2026-12-22", "Leg Day", { status: "in-progress" })];
    expect(nextAssignedTemplate(plan, s)?.name).toBe("Pull Day");
  });
  it("two on one day: the later one counts; order in the list does not matter", () => {
    const s = [done("2026-12-20", "Push Day", { createdAt: 5 }), done("2026-12-20", "Pull Day", { createdAt: 9 })];
    expect(nextAssignedTemplate(plan, s)?.name).toBe("Leg Day");
    expect(nextAssignedTemplate(plan, [...s].reverse())?.name).toBe("Leg Day");
  });
  it("no plan, no suggestion", () => {
    expect(nextAssignedTemplate([], [done("2026-12-20", "Push Day")])).toBeNull();
  });
});

describe("finishing never saves work you did not tick by default", () => {
  const page = read("components/workout/WorkoutPage.tsx");
  it("ticks without reps are not counted as ticked", () => {
    expect(countSets([ex("Bench", [set({ completed: true, reps: 0 }), set({ completed: true, reps: 8 })])])).toEqual({ total: 2, ticked: 1, untickedWithReps: 0 });
  });
  it("the main button saves only ticked sets; saving everything is the quieter choice", () => {
    const sheet = page.slice(page.indexOf("FINISH CONFIRM"), page.indexOf("REPLACE CONFIRM"));
    expect(sheet.indexOf('saveWorkout("ticked")')).toBeGreaterThan(-1);
    expect(sheet.indexOf('saveWorkout("ticked")')).toBeLessThan(sheet.indexOf('saveWorkout("all-with-reps")'));
    expect(sheet).toContain("I did them all");
    expect(sheet).not.toContain("Save all sets with reps");
  });
});

describe("set rows", () => {
  const page = read("components/workout/WorkoutPage.tsx");
  const controls = read("components/workout/SetControls.tsx");
  const css = read("styles/workout.css");
  it("both layouts use the round tick, and it has no text", () => {
    // One card, drawn by both layouts.
    expect(page.match(/exercises\.map\(renderExercise\)/g)).toHaveLength(2);
    expect(read("components/workout/ExerciseCard.tsx").match(/<DoneTick\b/g)).toHaveLength(1);
    expect(controls).toContain("aria-pressed={done}");
    expect(controls).toContain("aria-label={label}");
    expect(controls).not.toMatch(/>\s*Done\s*</);
  });
  it("numbers look smaller but stay 16px, so iPhones do not zoom in", () => {
    expect(css).toMatch(/\(max-width: 767px\), \(pointer: coarse\)[\s\S]*font-size: 16px;[\s\S]*scale\(0\.875\)/);
  });
  it("the tick respects reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
  });
  it("removing a set can be undone", () => {
    expect(page).toMatch(/const removeSet = [\s\S]{0,900}runUndoable\(/);
  });
});

describe("History", () => {
  const page = read("components/workout/WorkoutPage.tsx");
  it("opens the full review and never cuts it at 90 characters", () => {
    expect(page).toContain("<SessionReview");
    expect(page).not.toContain(".slice(0, 90)");
  });
  it("shows no dark grey text on the dark card, and no 0kg bodyweight sets", () => {
    expect(page).not.toContain("text-stone-700");
    expect(page).not.toMatch(/weight \|\| 0\}kg ×/);
  });
});

describe("the review is laid out whole", () => {
  const report = "Great session.\n1. **Overall Performance** – Bench went 60 kg × 9 to 60 kg × 12.\n2. **What You Did Well**\n• Volume **up** 33%\n- Steady rows\n**Next Session Tip:** 62.5 kg × 8";
  it("keeps every line, without the markdown signs", () => {
    const s = reviewSections(report);
    expect(s.map((x) => x.title)).toEqual(["", "Overall Performance", "What You Did Well", "Next Session Tip"]);
    expect(s[2].lines).toEqual([{ text: "Volume up 33%", bullet: true }, { text: "Steady rows", bullet: true }]);
    expect(s[3].lines[0].text).toBe("62.5 kg × 8");
    expect(JSON.stringify(s)).not.toContain("**");
  });
  it("previews the first real sentence, and handles no review", () => {
    expect(reviewPreview("1. **What You Did Well**\n• Rows went up")).toBe("Rows went up");
    expect(reviewPreview(undefined)).toBe("");
    expect(reviewSections("")).toEqual([]);
  });
});

describe("a row only asks for what the exercise needs", () => {
  it("kg and reps, reps alone, seconds alone, or a distance", () => {
    expect(setColumns(ex("Bench Press", [set()]))).toEqual({ weight: true, amount: "reps" });
    expect(setColumns(ex("Pull-ups", [set({ unit: "bodyweight" })]))).toEqual({ weight: false, amount: "reps" });
    expect(setColumns(ex("Plank", [set({ unit: "bodyweight" })]))).toEqual({ weight: false, amount: "seconds" });
    expect(setColumns(ex("Run", [set({ distance: 5 })]))).toEqual({ weight: false, amount: "distance" });
  });
  it("a hold stays in seconds while its number is cleared to retype it", () => {
    expect(setColumns(ex("Horse stance", [set({ unit: "bodyweight", reps: 0, durationSeconds: 0 })])).amount).toBe("seconds");
  });
});
