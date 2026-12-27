/** Health advisory shown at the end of setup. Wording approved by the owner (AI_RULES §1). */
export const HEALTH_ADVISORY =
  "Because you mentioned a health condition, please check with your doctor before changing your diet or starting exercise.";
export const NO_PLAN_NOTE =
  "We didn't build a workout plan because of your health answer. Ask your doctor what's safe, then add workouts any time.";

export function revealSafety({ healthSensitive, hasRoutine, includeWorkouts }: {
  healthSensitive: boolean | undefined; hasRoutine: boolean; includeWorkouts: boolean | null | undefined;
}): { advisory: boolean; noPlan: boolean } {
  const advisory = healthSensitive === true;
  // Someone who didn't want workouts has no plan by choice, not because of the health answer.
  return { advisory, noPlan: advisory && !hasRoutine && includeWorkouts === true };
}

/** Asks the server to save that the advisory was read. True when saved; never throws. */
export async function sendAdvisoryAcknowledgement(): Promise<boolean> {
  try {
    const res = await fetch("/api/onboarding/acknowledge-advisory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acknowledged: true }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
