import { describe, it, expect } from "vitest";
import { existsSync } from "fs";
import { adaptWorkout, nextPlanWorkout, workoutAdvisor } from "@/lib/workouts/adaptWorkout";
import { buildLastSetsByExercise } from "@/lib/workouts/history";
import { normalizeTemplateToExercises } from "@/lib/workouts/normalization";
import { generateWorkoutTemplateDocs } from "@/lib/workouts/composition";
import { workoutPhoto } from "@/lib/workouts/workoutPhoto";
import type { WorkoutSession } from "@/types";

const TODAY = "2026-12-28";
const plan = generateWorkoutTemplateDocs({ userId: "u", equipmentAccess: "commercial_gym", trainingExperience: "intermediate", availableTrainingTimeMinutes: "45-60", workoutDaysPerWeek: 4, focusGoal: "muscle_gain", biologicalSex: "prefer_not_to_say", weightKg: 75, age: 30 });
const [upperA, lowerA, upperB, lowerB] = plan;
let n = 0;
const did = (date: string, name: string, exercises: [string, number[], number?][], extra: Partial<WorkoutSession> = {}) => ({
  id: `s${++n}`, userId: "u", date, name, status: "completed", createdAt: n, durationMinutes: 40,
  exercises: exercises.map(([ex, reps, kg], i) => ({ id: `e${i}`, name: ex, sets: reps.map((r, j) => ({ id: `x${j}`, reps: r, completed: true, ...(kg ? { weight: kg, unit: "kg" } : { unit: "bodyweight" }) })) })),
  ...extra,
}) as unknown as WorkoutSession;

describe("which workout is next", () => {
  it("goes round the plan in turn", () => {
    expect(plan.map((t) => t.name)).toEqual(["Compound Upper A", "Compound Lower A", "Compound Upper B", "Compound Lower B"]);
    expect(nextPlanWorkout(plan, [], TODAY)).toEqual({ template: upperA, why: null });
    expect(nextPlanWorkout(plan, [did("2026-12-27", upperA.name, [["Barbell Bench Press", [8, 8, 8, 8], 50]])], TODAY)!.template.id).toBe(lowerA.id);
  });
  it("skips a leg day when legs were trained yesterday, and says why", () => {
    const sessions = [did("2026-12-24", upperA.name, [["Barbell Bench Press", [8, 8, 8], 50]]), did("2026-12-27", "My leg day", [["Leg Press", [10, 10, 10, 10], 100], ["Barbell Squat", [8, 8, 8], 60]])];
    const next = nextPlanWorkout(plan, sessions, TODAY)!;
    expect(next.template.id).toBe(upperB.id);
    expect(next.why).toBe("You trained your legs yesterday, so this one gives them a rest.");
    // Two days later the plan simply goes on.
    expect(nextPlanWorkout(plan, sessions, "2026-12-29")).toEqual({ template: lowerA, why: null });
  });
  it("keeps the turn when every workout trains the same parts, or the session is still open", () => {
    const full = generateWorkoutTemplateDocs({ userId: "u", equipmentAccess: "home_dumbbells", trainingExperience: "beginner", workoutDaysPerWeek: 3 });
    const legs = did("2026-12-27", "Legs", [["Dumbbell Goblet Squat", [10, 10, 10, 10], 10]]);
    expect(nextPlanWorkout(full, [legs], TODAY)!.template.id).toBe(full[0].id);
    const open = did(TODAY, "Legs", [["Leg Press", [10, 10, 10, 10, 10], 100]], { status: "in-progress" } as any);
    expect(nextPlanWorkout([lowerA, upperA], [open], TODAY)!.template.id).toBe(lowerA.id);
    expect(nextPlanWorkout([], [], TODAY)).toBeNull();
  });
});

describe("advice for one exercise", () => {
  it("moves the target up after a good workout", () => {
    const advise = workoutAdvisor([did("2026-12-25", "A", [["Barbell Bench Press", [10, 10, 10], 50]])], TODAY);
    expect(advise("Barbell Bench Press")).toMatchObject({ goal: "50 kg × 11 reps", why: null, fewerSets: 0, load: 1 });
    expect(advise("Leg Press")).toMatchObject({ goal: null, why: null });
  });
  it("eases off after a long break", () => {
    const a = workoutAdvisor([did("2026-12-08", "A", [["Barbell Bench Press", [10, 10], 50]])], TODAY)("Barbell Bench Press");
    expect(a).toMatchObject({ goal: "45 kg × 10 reps", why: "It has been 20 days, so start a little easier.", fewerSets: 1, load: 0.9 });
  });
  it("does a little less for a muscle trained yesterday, whatever the exercise was", () => {
    const advise = workoutAdvisor([did("2026-12-27", "A", [["Push-ups", [12, 12, 12, 12]]])], TODAY);
    expect(advise("Barbell Bench Press")).toMatchObject({ fewerSets: 1, why: "You trained your chest yesterday, so do a little less today." });
    expect(advise("Leg Press").fewerSets).toBe(0);
  });
  it("offers the harder version once the easy one is easy", () => {
    expect(workoutAdvisor([did("2026-12-25", "A", [["Knee Push-ups", [15, 16, 15]]])], TODAY)("Knee Push-ups")).toMatchObject({ stepUp: "Push-ups", why: "You did 15 or more in every set." });
    expect(workoutAdvisor([did("2026-12-25", "A", [["Knee Push-ups", [15, 11]]])], TODAY)("Knee Push-ups").stepUp).toBeNull();
  });
  it("ignores today's and unfinished workouts", () => {
    const advise = workoutAdvisor([did(TODAY, "A", [["Push-ups", [20, 20, 20, 20]]])], TODAY);
    expect(advise("Push-ups")).toMatchObject({ goal: null, fewerSets: 0 });
  });
});

describe("today's version of a workout", () => {
  it("takes a set off and lightens the weight, and never changes the saved plan", () => {
    const sessions = [did("2026-12-05", upperA.name, [["Barbell Bench Press", [8, 8, 8, 8], 60]])];
    const before = JSON.stringify(upperA);
    const last = buildLastSetsByExercise(sessions);
    const out = adaptWorkout(upperA, last, workoutAdvisor(sessions, TODAY));
    const bench = normalizeTemplateToExercises(out.template, undefined, out.lastSets).find((e) => e.name === "Barbell Bench Press")!;
    expect(bench.sets).toHaveLength(3);
    expect(bench.sets.every((s) => s.weight === 52.5 && s.reps === 8 && !s.completed)).toBe(true);
    expect(out.changed).toBe(1);
    expect(JSON.stringify(upperA)).toBe(before);
    expect(last.get("barbell bench press")![0].weight).toBe(60);
  });
  it("leaves at least two sets, and changes nothing for a new user", () => {
    const out = adaptWorkout(lowerB, new Map(), workoutAdvisor([], TODAY));
    expect(out.changed).toBe(0);
    expect(out.template.exercises).toEqual(lowerB.exercises);
    const twoSets = { ...upperA, exercises: [{ ...upperA.exercises[0], name: "Push-ups", defaultSets: 2 }] };
    const sore = workoutAdvisor([did("2026-12-27", "A", [["Push-ups", [9, 9, 9, 9]]])], TODAY);
    expect(adaptWorkout(twoSets, new Map(), sore).template.exercises[0].defaultSets).toBe(2);
  });
});

describe("the photo of a workout", () => {
  it("shows the exercise with the most sets", () => {
    const p = workoutPhoto(did(TODAY, "A", [["Plank", [30, 30]], ["Barbell Bench Press", [8, 8, 8], 50], ["My own thing", [5, 5, 5, 5, 5]]]));
    expect(p.exercise).toBe("Barbell Bench Press");
    expect(existsSync(`public${p.src}`)).toBe(true);
  });
  it("always has a picture that exists", () => {
    for (const w of [null, {}, { name: "Legs", exercises: [] }, { exercises: [{ name: "Zzz", sets: [] }] }, { cardioLogs: [{ activity: "running" }] }, ...plan] as any[]) {
      expect(existsSync(`public${workoutPhoto(w).src}`), JSON.stringify(w)).toBe(true);
    }
  });
});
