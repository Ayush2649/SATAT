import { DEFAULT_MACRO_GOALS } from "@/lib/nutrition/goals";
import type { MacroGoals } from "@/types";

/**
 * Whether calorie and protein targets are shown on Home. A health-sensitive user with
 * no saved goals never sees the shared defaults as a target. If the profile could not
 * be read we don't know, so the defaults stay hidden too.
 */
export function showCalorieTargets({ goals, healthSensitive, profileFailed = false }: {
  goals: MacroGoals | null; healthSensitive: boolean; profileFailed?: boolean;
}): boolean {
  return Boolean(goals) || !(healthSensitive || profileFailed);
}

/** The daily note when no target is shown: what was logged, nothing to compare it with. */
export function loggedProteinNote(proteinG: number, isToday: boolean): string | null {
  if (proteinG <= 0) return null;
  return isToday ? `You've logged ${proteinG}g protein so far today.` : `You logged ${proteinG}g protein that day.`;
}

export function trendFuelLabel(avgCalories: number, targetKcal: number, showTarget: boolean): string {
  if (!(avgCalories > 0)) return "No meals yet";
  if (!showTarget) return `${Math.round(avgCalories).toLocaleString("en-US")} kcal avg`;
  if (avgCalories < targetKcal * 0.85) return "Under goal";
  if (avgCalories > targetKcal * 1.15) return "Over goal";
  return "On goal";
}

/* ── Goals window ── */

export const HEALTH_GOALS_NOTE = "Set these with your doctor or dietitian.";

export function goalsIntro(goalsSet: boolean, healthSensitive: boolean): string {
  if (goalsSet) return "Your daily targets for calories and macros.";
  return healthSensitive
    ? "You haven’t set goals yet."
    : "You haven’t set goals yet. These are starting suggestions; change them to suit you.";
}

/** Starting values for the form. No suggested numbers for a health-sensitive user without goals. */
export function goalsFormStart(goals: MacroGoals | null, goalsSet: boolean, healthSensitive: boolean) {
  if (healthSensitive && !goalsSet) return { calories: "", proteinG: "", carbsG: "", fatG: "" };
  const start = goals ?? DEFAULT_MACRO_GOALS;
  return {
    calories: String(start.calories),
    proteinG: String(start.proteinG),
    carbsG: String(start.carbsG),
    fatG: String(start.fatG),
  };
}
