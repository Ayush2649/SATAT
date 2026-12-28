/**
 * Satat Starter Workout Composition Engine
 * Deterministic composition rules with universal fallbacks.
 * Source: docs/features/onboarding.md (v2.3, §10)
 */

import type { WorkoutTemplate } from "@/types";
import { PLAN_VERSION, buildPlanDay, type PlanProfile } from "@/lib/workouts/planBuilder";

export interface WorkoutCompositionInputs {
  userId?: string;
  includeWorkouts: boolean;
  workoutDaysPerWeek?: number | null;
  availableTrainingTimeMinutes?: "<20" | "20-30" | "30-45" | "45-60" | "60+" | null;
  trainingExperience?: "beginner" | "intermediate" | "advanced" | null;
  equipmentAccess?: "commercial_gym" | "home_dumbbells" | "bodyweight_only" | null;
  healthSensitivityMode?: boolean;
  hasPhysicalInjury?: boolean;
}

export interface WorkoutPlanAssignment {
  planName: string;
  templateIds: string[];
  daysPerWeek: number;
}

/**
 * Deterministically maps equipment, experience, and days/week to plan name and template keys.
 */
export function getStarterWorkoutTemplateKeys(params: {
  equipmentAccess: "commercial_gym" | "home_dumbbells" | "bodyweight_only";
  trainingExperience: "beginner" | "intermediate" | "advanced";
  workoutDaysPerWeek: number;
}): { planName: string; templateKeys: string[] } {
  const days = Math.min(5, Math.max(2, params.workoutDaysPerWeek));
  const exp = params.trainingExperience;
  const equip = params.equipmentAccess;

  if (equip === "bodyweight_only") {
    const planName = `${days}-Day Calisthenics Essentials`;
    const templateKeys =
      days === 2
        ? ["bw_a", "bw_b"]
        : days === 3
        ? ["bw_a", "bw_b", "bw_c"]
        : days === 4
        ? ["bw_upper_a", "bw_lower_a", "bw_upper_b", "bw_lower_b"]
        : ["bw_upper_a", "bw_lower_a", "bw_upper_b", "bw_lower_b", "bw_c"];
    return { planName, templateKeys };
  }

  if (equip === "home_dumbbells") {
    const planName = `${days}-Day Dumbbell Foundations`;
    const templateKeys =
      days === 2
        ? ["db_a", "db_b"]
        : days === 3
        ? ["db_a", "db_b", "db_c"]
        : days === 4
        ? ["db_upper_a", "db_lower_a", "db_upper_b", "db_lower_b"]
        : ["db_upper_a", "db_lower_a", "db_upper_b", "db_lower_b", "db_c"];
    return { planName, templateKeys };
  }

  // Commercial gym
  if (exp === "beginner") {
    const planName =
      days >= 4
        ? `${days}-Day Upper / Lower Machine & DB`
        : `${days}-Day Full Body Machine & DB`;
    const templateKeys =
      days === 2
        ? ["gym_beg_a", "gym_beg_b"]
        : days === 3
        ? ["gym_beg_a", "gym_beg_b", "gym_beg_c"]
        : days === 4
        ? ["gym_beg_upper_a", "gym_beg_lower_a", "gym_beg_upper_b", "gym_beg_lower_b"]
        : ["gym_beg_upper_a", "gym_beg_lower_a", "gym_beg_upper_b", "gym_beg_lower_b", "gym_beg_c"];
    return { planName, templateKeys };
  }

  // Intermediate / Advanced
  const planName = days >= 4 ? `${days}-Day Upper / Lower Split` : `${days}-Day Full Body Compound`;
  const templateKeys =
    days === 2
      ? ["gym_comp_a", "gym_comp_b"]
      : days === 3
      ? ["gym_comp_a", "gym_comp_b", "gym_comp_c"]
      : days === 4
      ? ["gym_comp_upper_a", "gym_comp_lower_a", "gym_comp_upper_b", "gym_comp_lower_b"]
      : ["gym_comp_upper_a", "gym_comp_lower_a", "gym_comp_upper_b", "gym_comp_lower_b", "gym_comp_c"];
  return { planName, templateKeys };
}

/**
 * Decides whether a workout plan should be assigned and determines plan name and template keys.
 */
export function composeStarterWorkout(
  inputs: WorkoutCompositionInputs
): WorkoutPlanAssignment | null {
  const {
    userId,
    includeWorkouts,
    workoutDaysPerWeek,
    availableTrainingTimeMinutes,
    trainingExperience,
    equipmentAccess,
    healthSensitivityMode = false,
    hasPhysicalInjury = false,
  } = inputs;

  // 1. Opt-out check
  if (!includeWorkouts) {
    return null;
  }

  // 2. Health-Sensitive & Physical Injury Withholding (Default: NO in v1)
  if (healthSensitivityMode || hasPhysicalInjury) {
    return null;
  }

  // 3. Completeness check
  if (!workoutDaysPerWeek || !equipmentAccess) {
    return null;
  }

  const days = Math.min(5, Math.max(2, workoutDaysPerWeek));
  const exp = trainingExperience ?? "beginner";
  const equip = equipmentAccess;

  const { planName, templateKeys } = getStarterWorkoutTemplateKeys({
    equipmentAccess: equip,
    trainingExperience: exp,
    workoutDaysPerWeek: days,
  });

  const templateIds = userId
    ? templateKeys.map((k) => `tpl_onboarding_${userId}_${k}`)
    : templateKeys;

  return {
    planName,
    templateIds,
    daysPerWeek: days,
  };
}

const DAY_NAMES: Record<string, string> = {
  bw_a: "Calisthenics Essentials A", bw_b: "Calisthenics Essentials B", bw_c: "Calisthenics Essentials C",
  bw_upper_a: "Calisthenics Upper A", bw_upper_b: "Calisthenics Upper B",
  bw_lower_a: "Calisthenics Lower A", bw_lower_b: "Calisthenics Lower B",
  db_a: "Dumbbell Foundations A", db_b: "Dumbbell Foundations B", db_c: "Dumbbell Foundations C",
  db_upper_a: "Dumbbell Upper A", db_upper_b: "Dumbbell Upper B",
  db_lower_a: "Dumbbell Lower A", db_lower_b: "Dumbbell Lower B",
  gym_beg_a: "Full Body Machine & DB A", gym_beg_b: "Full Body Machine & DB B", gym_beg_c: "Full Body Machine & DB C",
  gym_beg_upper_a: "Machine & DB Upper A", gym_beg_upper_b: "Machine & DB Upper B",
  gym_beg_lower_a: "Machine & DB Lower A", gym_beg_lower_b: "Machine & DB Lower B",
  gym_comp_a: "Full Body Compound A", gym_comp_b: "Full Body Compound B", gym_comp_c: "Full Body Compound C",
  gym_comp_upper_a: "Compound Upper A", gym_comp_upper_b: "Compound Upper B",
  gym_comp_lower_a: "Compound Lower A", gym_comp_lower_b: "Compound Lower B",
};

/**
 * Builds actual WorkoutTemplate documents for Firestore with deterministic IDs.
 * The exercises come from the plan builder, which fits them to the person.
 */
export function generateWorkoutTemplateDocs(
  params: PlanProfile & { userId: string; workoutDaysPerWeek: number },
): WorkoutTemplate[] {
  const { userId, workoutDaysPerWeek, ...profile } = params;
  const { templateKeys } = getStarterWorkoutTemplateKeys({
    equipmentAccess: profile.equipmentAccess,
    trainingExperience: profile.trainingExperience,
    workoutDaysPerWeek,
  });
  const now = Date.now();

  return Array.from(new Set(templateKeys)).map((key) => {
    const exercises = buildPlanDay(key, profile);
    return {
      id: `tpl_onboarding_${userId}_${key}`,
      userId,
      name: DAY_NAMES[key],
      description: exercises.slice(0, 3).map((e) => e.name).join(", "),
      exercises,
      isPreset: false,
      createdAt: now,
      source: "onboarding" as const,
      isOnboarding: true,
      planVersion: PLAN_VERSION,
    };
  });
}
