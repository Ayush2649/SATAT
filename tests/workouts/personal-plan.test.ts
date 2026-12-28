import { describe, it, expect } from "vitest";
import { buildPlanDay, focusOf, isLowImpact, PLAN_DAY_KEYS, startingWeight, type PlanProfile } from "@/lib/workouts/planBuilder";
import { composeStarterWorkout, generateWorkoutTemplateDocs } from "@/lib/workouts/composition";
import { findExerciseGuide } from "@/lib/workouts/exerciseGuides";
import { isBodyweightExercise, mainMuscle } from "@/lib/workouts/exerciseSearch";
import { isTimedExercise } from "@/lib/workouts/sets";

const base: PlanProfile = {
  equipmentAccess: "commercial_gym", trainingExperience: "beginner", availableTrainingTimeMinutes: "45-60",
  focusGoal: "muscle_gain", biologicalSex: "male", age: 28, weightKg: 75, heightCm: 175,
};
const names = (key: string, p: Partial<PlanProfile> = {}) => buildPlanDay(key, { ...base, ...p }).map((e) => e.name);
const LEGS = new Set(["Quadriceps", "Hamstrings", "Glutes", "Calves", "Abductors", "Adductors"]);
const legSets = (key: string, p: Partial<PlanProfile>) =>
  buildPlanDay(key, { ...base, ...p }).filter((e) => LEGS.has(mainMuscle(e.name))).reduce((n, e) => n + e.defaultSets, 0);
const JUMPS = /jump|burpee|skater|high knees|jacks$|mountain/i;

const EVERY: PlanProfile[] = [];
for (const equipmentAccess of ["commercial_gym", "home_dumbbells", "bodyweight_only"] as const)
  for (const trainingExperience of ["beginner", "intermediate", "advanced"] as const)
    for (const availableTrainingTimeMinutes of ["<20", "20-30", "30-45", "45-60", "60+", null] as const)
      for (const focusGoal of ["fat_loss", "muscle_gain", "vitality_health", "habit_routine"] as const)
        for (const workoutFocus of ["balanced", "upper", "lower", "core"] as const)
          for (const [biologicalSex, age, weightKg] of [["male", 25, 70], ["female", 62, 58], ["prefer_not_to_say", 40, 120], [null, null, null]] as const)
            EVERY.push({ equipmentAccess, trainingExperience, availableTrainingTimeMinutes, focusGoal, workoutFocus, biologicalSex, age, weightKg, heightCm: 170 });

const keysFor = (p: PlanProfile) => PLAN_DAY_KEYS.filter((k) =>
  p.equipmentAccess === "bodyweight_only" ? k.startsWith("bw_")
    : p.equipmentAccess === "home_dumbbells" ? k.startsWith("db_")
      : k.startsWith(p.trainingExperience === "beginner" ? "gym_beg_" : "gym_comp_"));

describe("every plan is complete and doable", () => {
  it("has 3 to 7 known, different exercises with sensible sets and reps", () => {
    for (const p of EVERY) for (const key of keysFor(p)) {
      const day = buildPlanDay(key, p);
      const where = `${key} ${JSON.stringify(p)}`;
      if (day.length < 3 || day.length > 7) throw new Error(`${day.length} exercises: ${where}`);
      if (new Set(day.map((e) => e.name)).size !== day.length) throw new Error(`repeats: ${day.map((e) => e.name)} ${where}`);
      for (const e of day) {
        if (!findExerciseGuide(e.name)) throw new Error(`unknown ${e.name}`);
        if (e.defaultSets < 2 || e.defaultSets > 5 || e.defaultReps < 5 || e.defaultReps > 60) throw new Error(`${e.name} ${e.defaultSets}x${e.defaultReps}: ${where}`);
        if ((e.defaultUnit === "bodyweight") !== isBodyweightExercise(e.name)) throw new Error(`unit of ${e.name}`);
        if (isTimedExercise({ name: e.name }) && e.defaultReps < 15) throw new Error(`${e.name} held ${e.defaultReps}s`);
      }
    }
  });

  it("asks only for the equipment the user has", () => {
    for (const p of EVERY.filter((x) => x.equipmentAccess === "bodyweight_only")) for (const key of keysFor(p)) {
      for (const e of buildPlanDay(key, p)) if (e.defaultUnit !== "bodyweight") throw new Error(`${e.name} needs a weight`);
    }
    for (const p of EVERY.filter((x) => x.equipmentAccess === "home_dumbbells")) for (const key of keysFor(p)) {
      for (const e of buildPlanDay(key, p)) if (/barbell|cable|machine|pulldown|leg press|smith|pull-up/i.test(e.name)) throw new Error(e.name);
    }
  });

  it("never gives jumps to someone who should land softly", () => {
    for (const p of EVERY.filter(isLowImpact)) for (const key of keysFor(p)) {
      for (const n of buildPlanDay(key, p).map((e) => e.name)) if (JUMPS.test(n) && n !== "Step Jacks") throw new Error(`${n} in ${key}`);
    }
  });

  it("A and B days are not the same workout", () => {
    for (const [a, b] of [["bw_upper_a", "bw_upper_b"], ["bw_lower_a", "bw_lower_b"], ["db_upper_a", "db_upper_b"], ["db_lower_a", "db_lower_b"], ["gym_beg_upper_a", "gym_beg_upper_b"], ["gym_comp_lower_a", "gym_comp_lower_b"], ["gym_comp_a", "gym_comp_b"]]) {
      const p = { equipmentAccess: a.startsWith("bw") ? "bodyweight_only" : a.startsWith("db") ? "home_dumbbells" : "commercial_gym", trainingExperience: a.includes("comp") ? "advanced" : "beginner" } as const;
      const shared = names(a, p).filter((n) => names(b, p).includes(n));
      expect(shared.length, `${a}/${b}: ${shared}`).toBeLessThanOrEqual(2);
    }
  });
});

describe("the plan follows the person", () => {
  it("a goal changes the work: reps, sets and the finish", () => {
    const gain = buildPlanDay("gym_beg_a", base);
    const loss = buildPlanDay("gym_beg_a", { ...base, focusGoal: "fat_loss" });
    const habit = buildPlanDay("gym_beg_a", { ...base, focusGoal: "habit_routine" });
    expect(loss[0].defaultReps).toBeGreaterThan(gain[0].defaultReps);
    expect(JUMPS.test(loss[loss.length - 1].name)).toBe(true);
    expect(habit[0].defaultSets).toBe(2);
    expect(habit.length).toBeLessThan(gain.length);
    expect(names("gym_beg_a", { focusGoal: "vitality_health" }).pop()).toMatch(/Cat-Cow|Stretch|Pose/);
  });

  it("women start with legs and glutes, men with the upper body, and either can choose", () => {
    expect(focusOf({ ...base, biologicalSex: "female" })).toBe("lower");
    expect(focusOf(base)).toBe("upper");
    expect(focusOf({ ...base, biologicalSex: "prefer_not_to_say" })).toBe("balanced");
    expect(focusOf({ ...base, biologicalSex: "female", workoutFocus: "upper" })).toBe("upper");
    expect(legSets("gym_beg_a", { biologicalSex: "female" })).toBeGreaterThan(legSets("gym_beg_a", { biologicalSex: "male" }));
    expect(buildPlanDay("gym_beg_a", { ...base, biologicalSex: "female", workoutFocus: "upper" }).map((e) => [e.name, e.defaultSets]))
      .toEqual(buildPlanDay("gym_beg_a", { ...base, workoutFocus: "upper" }).map((e) => [e.name, e.defaultSets]));
  });

  it("beginners without equipment start with an easier push-up", () => {
    const p = { equipmentAccess: "bodyweight_only", biologicalSex: "female" } as const;
    expect(names("bw_a", p)).toContain("Knee Push-ups");
    expect(names("bw_a", { ...p, age: 65 })).toContain("Wall Push-ups");
    expect(names("bw_a", { ...p, trainingExperience: "intermediate" })).toContain("Push-ups");
  });

  it("more time means more exercises", () => {
    const n = (t: PlanProfile["availableTrainingTimeMinutes"]) => names("db_a", { equipmentAccess: "home_dumbbells", availableTrainingTimeMinutes: t }).length;
    expect([n("<20"), n("20-30"), n("30-45"), n("45-60"), n("60+")]).toEqual([3, 4, 5, 6, 7]);
  });

  it("old profiles with no goal, sex or age still get a plan", () => {
    expect(buildPlanDay("gym_beg_a", { equipmentAccess: "commercial_gym", trainingExperience: "beginner" }).length).toBe(5);
  });
});

describe("a light first weight", () => {
  it("follows body weight, level and sex, and rounds down to a real weight", () => {
    const man = startingWeight("Dumbbell Bench Press", base)!;
    const woman = startingWeight("Dumbbell Bench Press", { ...base, biologicalSex: "female" })!;
    expect(woman.kg).toBeLessThan(man.kg);
    expect(man.each).toBe(true);
    expect(man.kg % 2.5).toBe(0);
    expect(startingWeight("Dumbbell Bench Press", { ...base, trainingExperience: "advanced" })!.kg).toBeGreaterThan(man.kg);
    expect(startingWeight("Dumbbell Flat Bench Press", base)).toEqual(man);
    expect(startingWeight("Barbell Bench Press", { ...base, weightKg: 45, biologicalSex: "female" })!.kg).toBe(20);
  });
  it("uses the lighter number when sex is not given, and says nothing without a body weight", () => {
    expect(startingWeight("Leg Press", { ...base, biologicalSex: null })).toEqual(startingWeight("Leg Press", { ...base, biologicalSex: "female" }));
    expect(startingWeight("Leg Press", { ...base, weightKg: null })).toBeNull();
    expect(startingWeight("Push-ups", base)).toBeNull();
    expect(startingWeight("My own machine", base)).toBeNull();
  });
  it("stays modest for everyone", () => {
    for (const e of EVERY) for (const n of ["Barbell Squat", "Deadlift", "Barbell Bench Press", "Leg Press"]) {
      const s = startingWeight(n, e);
      if (s) expect(s.kg).toBeLessThanOrEqual(Math.max(20, (e.weightKg ?? 0) * (n === "Leg Press" ? 1.4 : 1.05)));
    }
  });
});

describe("plan documents", () => {
  it("carry the personal exercises and a plan version", () => {
    const docs = generateWorkoutTemplateDocs({ userId: "u1", ...base, equipmentAccess: "bodyweight_only", biologicalSex: "female", workoutDaysPerWeek: 3 });
    expect(docs.map((d) => d.name)).toEqual(["Calisthenics Essentials A", "Calisthenics Essentials B", "Calisthenics Essentials C"]);
    expect(docs.every((d) => d.planVersion === 2 && d.source === "onboarding")).toBe(true);
    expect(docs[0].exercises.map((e) => e.name)).toContain("Knee Push-ups");
    expect(JSON.stringify(docs)).not.toContain("undefined");
  });
  it("health and injury rules still come first", () => {
    const ok = { includeWorkouts: true, workoutDaysPerWeek: 3, equipmentAccess: "commercial_gym", trainingExperience: "beginner" } as const;
    expect(composeStarterWorkout(ok)).not.toBeNull();
    expect(composeStarterWorkout({ ...ok, healthSensitivityMode: true })).toBeNull();
    expect(composeStarterWorkout({ ...ok, hasPhysicalInjury: true })).toBeNull();
  });
});
