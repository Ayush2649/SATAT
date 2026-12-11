import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import type { WorkoutSession, WorkoutTemplate } from "@/types";
import {
  buildLastSetsByExercise,
  formatPreviousSet,
  previousSetFor,
} from "@/lib/workouts/history";
import { normalizeTemplateToExercises } from "@/lib/workouts/normalization";
import {
  describeLoggedWork,
  extractOrComputeWorkoutCalories,
  formatEstimatedCalories,
  parseCoachReport,
} from "@/lib/workouts/workoutMeta";
import { WORKOUT_PRESETS } from "@/lib/workoutPresets";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");

const session = (over: Partial<WorkoutSession>): WorkoutSession =>
  ({ id: "s", userId: "u", date: "2026-12-01", exercises: [], durationMinutes: 45, createdAt: 1, ...over }) as WorkoutSession;

const bench = (weights: number[], reps = 8) => ({
  id: "e",
  name: "Bench Press",
  sets: weights.map((w, i) => ({ id: `s${i}`, weight: w, reps, unit: "kg" as const, completed: true })),
});

describe("PREV column uses the user's real last session", () => {
  it("takes the newest session per exercise, ignoring case and today", () => {
    const last = buildLastSetsByExercise(
      [
        session({ date: "2026-12-01", exercises: [bench([50, 50])] }),
        session({ date: "2026-12-05", exercises: [{ ...bench([62.5, 60]), name: "bench press " }] }),
        session({ date: "2026-12-11", exercises: [bench([99])] }),
      ],
      "2026-12-11",
    );
    const sets = last.get("bench press");
    expect(sets?.map((s) => s.weight)).toEqual([62.5, 60]);
  });

  it("ignores in-progress sessions", () => {
    const last = buildLastSetsByExercise([session({ status: "in-progress" as any, exercises: [bench([80])] })]);
    expect(last.size).toBe(0);
  });

  it("formats the matching set, falls back to the last set, and shows a dash with no history", () => {
    const sets = bench([60, 55]).sets;
    expect(formatPreviousSet(previousSetFor(sets, 0))).toBe("60kg × 8");
    expect(formatPreviousSet(previousSetFor(sets, 3))).toBe("55kg × 8");
    expect(formatPreviousSet(previousSetFor(undefined, 0))).toBe("—");
    expect(formatPreviousSet({ id: "b", reps: 12, unit: "bodyweight", completed: true })).toBe("BW × 12");
  });
});

describe("Loading a template never invents weights", () => {
  const push = WORKOUT_PRESETS.find((p) => p.name === "Push Day")!;

  it("built-in presets start with blank weights for a new user", () => {
    const ex = normalizeTemplateToExercises(push);
    for (const e of ex) for (const s of e.sets) if (s.unit !== "bodyweight") expect(s.weight).toBe(0);
  });

  it("prefills from what the user lifted last time", () => {
    const last = buildLastSetsByExercise([session({ exercises: [bench([70, 72.5])] })]);
    const ex = normalizeTemplateToExercises(push, undefined, last);
    const b = ex.find((e) => e.name === "Bench Press")!;
    expect(b.sets.map((s) => s.weight)).toEqual([70, 72.5, 72.5, 72.5]);
  });

  it("keeps weights the user chose in their own template", () => {
    const custom: WorkoutTemplate = {
      id: "c",
      userId: "u",
      name: "Mine",
      source: "custom",
      createdAt: 1,
      exercises: [{ id: "x", name: "Squat", defaultSets: 2, defaultReps: 5, defaultWeight: 90, defaultUnit: "kg" }],
    };
    expect(normalizeTemplateToExercises(custom)[0].sets.map((s) => s.weight)).toEqual([90, 90]);
  });
});

describe("Workout summary states only what was logged", () => {
  const oneSet = session({ exercises: [bench([60])] });

  it("has no invented physiology when there is no AI report", () => {
    const r = parseCoachReport(undefined, oneSet);
    const all = Object.values(r).join(" ");
    expect(all).not.toMatch(/fatigue threshold|biomechanical|myofibrillar|High Intensity/i);
    expect(r.volumeHighlight).toBe("1 set across 1 exercise · 480 kg lifted.");
    expect(r.loadProgression).toBe("");
    expect(r.nextSessionTip).toBe("");
    expect(r.intensityBadge).toMatch(/^≈ \d+ kcal$/);
  });

  it("does not pad a sparse AI report with made-up sections", () => {
    const r = parseCoachReport("Solid session overall.", oneSet);
    expect(r.loadProgression).toBe("");
    expect(r.nextSessionTip).toBe("");
    expect(r.intensityBadge).not.toMatch(/High Intensity/);
  });

  it("returns 0 kcal when nothing was logged instead of a placeholder", () => {
    expect(extractOrComputeWorkoutCalories(null)).toBe(0);
    expect(extractOrComputeWorkoutCalories(session({ exercises: [] }))).toBe(0);
    expect(formatEstimatedCalories(0)).toBe("");
    expect(formatEstimatedCalories(309.6)).toBe("≈ 310 kcal");
    expect(describeLoggedWork(session({ exercises: [] }))).toBe("");
  });

  it("Today and Train use the same calorie source", () => {
    const home = read("components/dashboard/HomeView.tsx");
    expect(home).not.toMatch(/minutes \* 7\.5/);
    expect(home).toContain("extractOrComputeWorkoutCalories");
  });

  it("the Train page no longer shows a made-up body weight", () => {
    const page = read("components/workout/WorkoutPage.tsx");
    expect(page).not.toContain("74.1");
    expect(page).not.toContain('placeholder="74.5"');
    expect(page).toContain('"Add weight"');
  });
});
