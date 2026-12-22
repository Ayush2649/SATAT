// components/onboarding/fieldRules.ts
// Pure helpers shared by the onboarding steps and page (no React).

import { CANONICAL_STEPS, POLICY_LIMITS, type CanonicalStep } from "@/lib/onboarding/constants";
import type { OnboardingFormValues } from "./types";

// Ranges follow the server's validation (lib/onboarding/constants POLICY_LIMITS),
// so a value the field accepts is never rejected when the draft is saved.
export const HEIGHT_RANGE_CM = { min: POLICY_LIMITS.MIN_HEIGHT_CM, max: POLICY_LIMITS.MAX_HEIGHT_CM };
export const WEIGHT_RANGE_KG = { min: POLICY_LIMITS.MIN_WEIGHT_KG, max: POLICY_LIMITS.MAX_WEIGHT_KG };
export const AGE_RANGE = { min: POLICY_LIMITS.MIN_ADULT_AGE, max: POLICY_LIMITS.MAX_ADULT_AGE };

const CM_PER_INCH = 2.54;
const LB_PER_KG = 2.20462;

function feetInches(cm: number): string {
  const totalInches = Math.round(cm / CM_PER_INCH);
  return `${Math.floor(totalInches / 12)} ft ${totalInches % 12} in`;
}

/** Inline error for a height in cm, worded in the unit the user is typing in. */
export function heightRangeError(cm: number | null, unit: "metric" | "imperial"): string | null {
  if (cm === null || Number.isNaN(cm)) return null;
  if (cm >= HEIGHT_RANGE_CM.min && cm <= HEIGHT_RANGE_CM.max) return null;
  return unit === "metric"
    ? `Enter a height between ${HEIGHT_RANGE_CM.min} and ${HEIGHT_RANGE_CM.max} cm.`
    : `Enter a height between ${feetInches(HEIGHT_RANGE_CM.min)} and ${feetInches(HEIGHT_RANGE_CM.max)}.`;
}

/** Inline error for a weight in kg, worded in the unit the user is typing in. */
export function weightRangeError(kg: number | null, unit: "metric" | "imperial"): string | null {
  if (kg === null || Number.isNaN(kg)) return null;
  if (kg >= WEIGHT_RANGE_KG.min && kg <= WEIGHT_RANGE_KG.max) return null;
  return unit === "metric"
    ? `Enter a weight between ${WEIGHT_RANGE_KG.min} and ${WEIGHT_RANGE_KG.max} kg.`
    : `Enter a weight between ${Math.ceil(WEIGHT_RANGE_KG.min * LB_PER_KG)} and ${Math.floor(WEIGHT_RANGE_KG.max * LB_PER_KG)} lbs.`;
}

/**
 * Value after tapping a +/− stepper. On an empty field the first tap fills in the
 * placeholder value itself (no +1/−1 on top of an invented number); afterwards it
 * steps by `delta` within [min, max].
 */
export function stepValue(
  current: number | null,
  placeholder: number,
  delta: number,
  min: number,
  max: number
): number {
  const clamp = (n: number) => Math.max(min, Math.min(max, n));
  if (current === null || Number.isNaN(current)) return clamp(placeholder);
  return clamp(current + delta);
}

/** Whether a step is shown for these answers (pace and equipment are conditional). */
export function isStepVisible(step: CanonicalStep, values: OnboardingFormValues): boolean {
  if (step === "step_3_pace") {
    return values.focusGoal === "fat_loss" || values.focusGoal === "muscle_gain";
  }
  if (step === "step_6_workout_env") return values.includeWorkouts === true;
  return true;
}

/**
 * The question steps the user will actually see, in order. The reveal screen is not
 * counted (it is the result, not a question); consent is skipped in update mode.
 */
export function getVisibleSteps(values: OnboardingFormValues, isUpdateMode = false): CanonicalStep[] {
  return CANONICAL_STEPS.filter(
    (step) =>
      step !== "step_9_reveal" &&
      !(isUpdateMode && step === "step_0_consent") &&
      isStepVisible(step, values)
  );
}

/** 1-based position of the current step among the visible steps, plus the total. */
export function getStepPosition(
  current: CanonicalStep,
  values: OnboardingFormValues,
  isUpdateMode = false
): { position: number; total: number } {
  const steps = getVisibleSteps(values, isUpdateMode);
  const total = steps.length;
  if (current === "step_9_reveal") return { position: total, total };
  const idx = steps.indexOf(current);
  return { position: idx === -1 ? 1 : idx + 1, total };
}

/** Whether the user may jump back to `target` to change that answer: only a visible step they have passed. */
export function canJumpTo(
  current: CanonicalStep,
  target: CanonicalStep,
  values: OnboardingFormValues,
  isUpdateMode = false
): boolean {
  if (current === "step_9_reveal" || target === "step_9_reveal") return false;
  const steps = getVisibleSteps(values, isUpdateMode);
  const from = steps.indexOf(current);
  const to = steps.indexOf(target);
  return from > 0 && to >= 0 && to < from;
}

/**
 * Where "I entered the wrong age" (under-18 page) goes: back to the wizard's age step.
 * The under-18 age is never saved (the wizard routes away before any draft save, and
 * the server rejects ages under 18), so there is nothing stored to clear.
 */
export function wrongAgeReturnUrl(search: string): string {
  const isUpdateMode = new URLSearchParams(search).get("mode") === "update";
  return isUpdateMode ? "/onboarding?mode=update&resume=age" : "/onboarding?resume=age";
}
