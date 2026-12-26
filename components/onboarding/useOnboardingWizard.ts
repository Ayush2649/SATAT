"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { CANONICAL_STEPS, CanonicalStep, CONSENT_VERSION } from "@/lib/onboarding/constants";
import { calculateNutritionTargets } from "@/lib/nutrition/calculations";
import { composeStarterWorkout } from "@/lib/workouts/composition";
import type { OnboardingFormValues, OnboardingWizardState } from "./types";
import type { HealthCondition } from "@/lib/onboarding/validation";
import { REEL_SEEN_KEY } from "@/lib/onboarding/demoReel";
import { sendAdvisoryAcknowledgement } from "@/lib/onboarding/advisory";
import { canJumpTo } from "./fieldRules";

const initialFormValues: OnboardingFormValues = {
  consentGivenAt: null,
  consentVersion: null,
  confirmedAge18Plus: false,
  focusGoal: null,
  heightCm: null,
  weightKg: null,
  age: null,
  biologicalSex: null,
  targetWeightKg: null,
  paceTier: null,
  activityLevel: null,
  includeWorkouts: null,
  workoutDaysPerWeek: null,
  availableTrainingTimeMinutes: null,
  preferredTrainingWindow: null,
  equipmentAccess: null,
  trainingExperience: null,
  dietaryPattern: null,
  foodAvoidances: [],
  heardFrom: null,
  setupRating: null,
};

export function getNextStep(
  current: CanonicalStep,
  values: OnboardingFormValues
): CanonicalStep | null {
  const currentIndex = CANONICAL_STEPS.indexOf(current);
  for (let i = currentIndex + 1; i < CANONICAL_STEPS.length; i++) {
    const candidate = CANONICAL_STEPS[i];
    // Branch: pace step is only for fat loss and muscle gain
    if (
      candidate === "step_3_pace" &&
      values.focusGoal !== "fat_loss" &&
      values.focusGoal !== "muscle_gain"
    ) {
      continue;
    }
    // Branch: workout env is only for users including workouts
    if (
      candidate === "step_6_workout_env" &&
      values.includeWorkouts !== true
    ) {
      continue;
    }
    return candidate;
  }
  return null;
}

export function getPrevStep(
  current: CanonicalStep,
  values: OnboardingFormValues
): CanonicalStep | null {
  const currentIndex = CANONICAL_STEPS.indexOf(current);
  for (let i = currentIndex - 1; i >= 0; i--) {
    const candidate = CANONICAL_STEPS[i];
    if (
      candidate === "step_3_pace" &&
      values.focusGoal !== "fat_loss" &&
      values.focusGoal !== "muscle_gain"
    ) {
      continue;
    }
    if (
      candidate === "step_6_workout_env" &&
      values.includeWorkouts !== true
    ) {
      continue;
    }
    return candidate;
  }
  return null;
}

/** Where to send someone who enters an age under 18 (keeps update mode for the way back). */
export function under18Url(isUpdateMode: boolean): string {
  return isUpdateMode ? "/onboarding/under-18?mode=update" : "/onboarding/under-18";
}

/** Result of one "go back" request. */
export type BackResult = "moved" | "blocked" | "exit" | "navigated";

/**
 * Decide what Back does from a step (pure, so it can be tested).
 * On the reveal screen outside update mode Back is blocked: completion has already
 * been posted, and going back then forward again would post it twice.
 */
export function resolveBack(
  currentStep: CanonicalStep,
  values: OnboardingFormValues,
  isUpdateMode: boolean
): { result: BackResult; step?: CanonicalStep } {
  if (isUpdateMode && currentStep === "step_1_focus") return { result: "navigated" };
  if (currentStep === "step_0_consent") return { result: "exit" };
  if (currentStep === "step_9_reveal") {
    return isUpdateMode ? { result: "moved", step: "step_8_health" } : { result: "blocked" };
  }
  const prev = getPrevStep(currentStep, values);
  return prev ? { result: "moved", step: prev } : { result: "exit" };
}

function historyState(): Record<string, unknown> {
  const s = typeof window !== "undefined" ? window.history.state : null;
  return s && typeof s === "object" ? s : {};
}

export function useOnboardingWizard({
  isUpdateMode = false,
  resumeAtAgeStep = false,
}: { isUpdateMode?: boolean; resumeAtAgeStep?: boolean } = {}) {
  const router = useRouter();

  const [state, setState] = useState<OnboardingWizardState>({
    currentStep: "step_0_consent",
    formValues: initialFormValues,
    // No answer until the user picks one: "None" is never pre-ticked. Health answers
    // are not stored by the server, so update mode cannot restore them either.
    healthConditions: [],
    isLoading: true,
    loadError: null,
    isSaving: false,
    error: null,
    completedResult: null,
  });
  const [loadAttempt, setLoadAttempt] = useState(0);
  // Read once: only the first load after "I entered the wrong age" jumps to the age step.
  const resumeAtAgeStepRef = useRef(resumeAtAgeStep);
  // Stops a second tap from firing a second save before React re-renders.
  const busyRef = useRef(false);

  const retryLoad = useCallback(() => {
    setState((prev) => ({ ...prev, isLoading: true, loadError: null, error: null }));
    setLoadAttempt((n) => n + 1);
  }, []);

  // Fetch initial status and draft from API
  useEffect(() => {
    let isMounted = true;
    const ageStep: CanonicalStep = "step_2_physical";
    const resumeAtAge = resumeAtAgeStepRef.current;

    async function loadStatus() {
      try {
        const res = await fetch("/api/onboarding/status");
        if (!res.ok) {
          if (res.status === 401) {
            const callbackUrl = isUpdateMode ? "/onboarding?mode=update" : "/onboarding";
            // Stay in the loading state while we leave (no wizard flash, and no
            // Back-button history entry pushed for a page we're redirecting away from).
            router.replace(`/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`);
            return;
          }
          throw new Error("Failed to load onboarding status");
        }

        const data = await res.json();
        if (!isMounted) return;

        const isCompleted = Boolean(data.completed ?? data.onboarded);

        // 1. Production Re-entry Mode (§3)
        if (isCompleted && isUpdateMode) {
          const persistedBaseline = data.persistedBaseline ?? {};
          const restoredDraft = data.draftBaseline ?? null;

          const mergedValues: OnboardingFormValues = {
            ...initialFormValues,
            ...persistedBaseline,
            ...(restoredDraft || {}),
            confirmedAge18Plus: true,
            consentGivenAt: data.consentGivenAt || Date.now(),
            consentVersion: data.consentVersion || CONSENT_VERSION,
          };

          const effectiveStep: CanonicalStep = resumeAtAge
            ? ageStep
            : restoredDraft && data.lastStep && data.lastStep !== "step_0_consent"
              ? data.lastStep
              : "step_1_focus";

          setState((prev) => ({
            ...prev,
            currentStep: effectiveStep,
            formValues: mergedValues,
            isLoading: false,
          }));
          return;
        }

        // 2. Normal Onboarding Completed -> redirect to dashboard
        if (isCompleted) {
          router.replace("/dashboard");
          return;
        }

        // 3. Normal Onboarding Incomplete -> resume from draft or consent
        const restoredStep = data.lastStep ?? data.canonicalStep ?? "step_0_consent";
        const restoredDraft = data.draftBaseline ?? data.draft ?? null;

        if (restoredDraft) {
          const hasConfirmedAge = Boolean(restoredDraft.confirmedAge18Plus);
          const hasConsentTimestamp =
            typeof restoredDraft.consentGivenAt === "number" && restoredDraft.consentGivenAt > 0;
          const hasConsent = hasConfirmedAge && hasConsentTimestamp;

          // If consent is missing in draft, return user to step_0_consent.
          // "I entered the wrong age" (under-18 page) resumes at the age step.
          const effectiveStep =
            hasConsent && resumeAtAge
              ? ageStep
              : hasConsent && restoredStep !== "step_0_consent"
                ? restoredStep
                : "step_0_consent";

          setState((prev) => ({
            ...prev,
            currentStep: effectiveStep,
            formValues: {
              ...prev.formValues,
              ...restoredDraft,
              confirmedAge18Plus: hasConsent ? true : false,
              consentGivenAt: hasConsent ? restoredDraft.consentGivenAt : null,
              consentVersion: hasConsent ? (restoredDraft.consentVersion || CONSENT_VERSION) : null,
            },
            isLoading: false,
          }));
        } else {
          setState((prev) => ({
            ...prev,
            currentStep: "step_0_consent",
            isLoading: false,
          }));
        }
      } catch {
        // Never fall through to an empty wizard: Continue would overwrite the saved
        // draft with blanks. The page shows a full-screen error with Retry instead.
        if (isMounted) {
          setState((prev) => ({
            ...prev,
            isLoading: false,
            loadError: "Couldn't load your setup. Check your connection and try again.",
          }));
        }
      }
    }

    loadStatus();

    return () => {
      isMounted = false;
    };
  }, [router, isUpdateMode, loadAttempt]);

  // Update a single form field
  const updateFormField = useCallback(
    <K extends keyof OnboardingFormValues>(key: K, value: OnboardingFormValues[K]) => {
      setState((prev) => ({
        ...prev,
        formValues: {
          ...prev.formValues,
          [key]: value,
        },
        error: null,
      }));
    },
    []
  );

  // Update health screening selection (strictly in-memory)
  const setHealthConditions = useCallback((conditions: HealthCondition[]) => {
    setState((prev) => ({
      ...prev,
      healthConditions: conditions,
      error: null,
    }));
  }, []);

  // Save intermediate draft to /api/onboarding/progress. Resolves true on success.
  const saveDraftProgress = useCallback(
    async (nextStep: CanonicalStep, updatedValues: OnboardingFormValues): Promise<boolean> => {
      try {
        setState((prev) => ({ ...prev, isSaving: true, error: null }));

        // Privacy assertion: zero health data in draft payload
        const payload = {
          currentStep: nextStep,
          draft: {
            consentGivenAt: updatedValues.consentGivenAt ?? undefined,
            consentVersion: updatedValues.consentVersion ?? undefined,
            confirmedAge18Plus: updatedValues.confirmedAge18Plus ?? undefined,
            focusGoal: updatedValues.focusGoal ?? undefined,
            heightCm: updatedValues.heightCm ?? undefined,
            weightKg: updatedValues.weightKg ?? undefined,
            age: updatedValues.age ?? undefined,
            biologicalSex: updatedValues.biologicalSex ?? undefined,
            targetWeightKg: updatedValues.targetWeightKg ?? undefined,
            paceTier: updatedValues.paceTier ?? undefined,
            activityLevel: updatedValues.activityLevel ?? undefined,
            dietaryPattern: updatedValues.dietaryPattern ?? undefined,
            foodAvoidances: updatedValues.foodAvoidances,
            includeWorkouts: updatedValues.includeWorkouts ?? undefined,
            workoutDaysPerWeek: updatedValues.workoutDaysPerWeek ?? undefined,
            availableTrainingTimeMinutes: updatedValues.availableTrainingTimeMinutes ?? undefined,
            preferredTrainingWindow: updatedValues.preferredTrainingWindow ?? undefined,
            trainingExperience: updatedValues.trainingExperience ?? undefined,
            equipmentAccess: updatedValues.equipmentAccess ?? undefined,
            heardFrom: updatedValues.heardFrom ?? undefined,
            setupRating: updatedValues.setupRating ?? undefined,
          },
        };

        const res = await fetch("/api/onboarding/progress", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "Failed to save progress");
        }

        setState((prev) => ({
          ...prev,
          currentStep: nextStep,
          isSaving: false,
        }));
        return true;
      } catch (err: any) {
        setState((prev) => ({
          ...prev,
          isSaving: false,
          error: err.message || "Failed to save draft progress",
        }));
        return false;
      }
    },
    []
  );

  // Go to next step
  const handleNext = useCallback(
    async (overrides?: Partial<OnboardingFormValues>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const currentStep = state.currentStep;
        const formValues = overrides ? { ...state.formValues, ...overrides } : state.formValues;
        const healthConditions = state.healthConditions;

        if (overrides) {
          setState((prev) => ({
            ...prev,
            formValues: { ...prev.formValues, ...overrides },
          }));
        }

        // Check age bounds for under-18 exit
        if (formValues.age !== null && formValues.age < 18) {
          router.replace(under18Url(isUpdateMode));
          return;
        }

        // Step 8 -> Step 9 requires completion submission
        if (currentStep === "step_8_health") {
          if (healthConditions.length === 0) {
            setState((prev) => ({
              ...prev,
              error: "Please select an applicable condition or 'None of the above'.",
            }));
            return;
          }

          // Production Update Mode Preview (§6, §7, §16)
          if (isUpdateMode) {
            const isNone = healthConditions.includes("none");
            const healthSensitivityMode = !isNone;
            const hasPhysicalInjury = healthConditions.includes("physical_injury");
            const withholdNutritionDueToHealth = healthConditions.some((c) =>
              ["pregnant_breastfeeding", "diabetes", "cardiovascular", "disordered_eating"].includes(c)
            );

            const targets = calculateNutritionTargets({
              focusGoal: formValues.focusGoal || "habit_routine",
              heightCm: formValues.heightCm ?? null,
              weightKg: formValues.weightKg ?? null,
              age: formValues.age ?? null,
              biologicalSex: formValues.biologicalSex ?? null,
              activityLevel: formValues.activityLevel ?? null,
              paceTier: formValues.paceTier ?? null,
              healthSensitivityMode,
              withholdNutritionDueToHealth,
            });

            const workoutPlan = composeStarterWorkout({
              userId: "preview",
              includeWorkouts: formValues.includeWorkouts ?? false,
              workoutDaysPerWeek: formValues.workoutDaysPerWeek ?? null,
              availableTrainingTimeMinutes: formValues.availableTrainingTimeMinutes ?? null,
              trainingExperience: formValues.trainingExperience ?? null,
              equipmentAccess: formValues.equipmentAccess ?? null,
              healthSensitivityMode,
              hasPhysicalInjury,
            });

            const previewResult = {
              systemRhythm: {
                focusGoal: formValues.focusGoal || "habit_routine",
                nutritionStatus: targets.nutritionStatus,
                targetCalories: targets.targetCalories,
                proteinGrams: targets.proteinGrams,
                carbGrams: targets.carbGrams,
                fatGrams: targets.fatGrams,
                healthSensitivityMode,
              },
              starterRoutine: workoutPlan
                ? {
                    name: workoutPlan.planName,
                    templateIds: workoutPlan.templateIds,
                  }
                : null,
            };

            // Only show the preview if the draft actually saved.
            const saved = await saveDraftProgress("step_9_reveal", formValues);
            if (!saved) return;

            setState((prev) => ({
              ...prev,
              currentStep: "step_9_reveal",
              completedResult: previewResult,
              isSaving: false,
            }));
            return;
          }

          // Legal consent verification: user MUST have explicitly confirmed on Step 0
          // Never manufacture consent! If not confirmed, route back to Step 0 consent.
          if (!formValues.confirmedAge18Plus) {
            setState((prev) => ({
              ...prev,
              currentStep: "step_0_consent",
              isSaving: false,
              error: "You must confirm that you are 18 years of age or older before proceeding.",
            }));
            return;
          }

          try {
            setState((prev) => ({ ...prev, isSaving: true, error: null }));

            const consentTimestamp =
              typeof formValues.consentGivenAt === "number" && formValues.consentGivenAt > 0
                ? formValues.consentGivenAt
                : Date.now();

            const completePayload = {
              consentGivenAt: consentTimestamp,
              consentVersion: formValues.consentVersion || CONSENT_VERSION,
              confirmedAge18Plus: formValues.confirmedAge18Plus,
              baseline: {
                focusGoal: formValues.focusGoal,
                heightCm: formValues.heightCm,
                weightKg: formValues.weightKg,
                age: formValues.age,
                biologicalSex: formValues.biologicalSex,
                targetWeightKg: formValues.targetWeightKg,
                paceTier: formValues.paceTier,
                activityLevel: formValues.activityLevel,
                dietaryPattern: formValues.dietaryPattern,
                foodAvoidances: formValues.foodAvoidances,
                heardFrom: formValues.heardFrom ?? null,
                setupRating: formValues.setupRating ?? null,
                includeWorkouts: formValues.includeWorkouts ?? false,
                workoutDaysPerWeek: formValues.workoutDaysPerWeek,
                availableTrainingTimeMinutes: formValues.availableTrainingTimeMinutes,
                preferredTrainingWindow: formValues.preferredTrainingWindow,
                trainingExperience: formValues.trainingExperience,
                equipmentAccess: formValues.equipmentAccess,
              },
              healthScreening: {
                selectedConditions: healthConditions,
              },
            };

            const res = await fetch("/api/onboarding/complete", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(completePayload),
            });

            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              if (res.status === 422) {
                router.replace(under18Url(isUpdateMode));
                return;
              }
              throw new Error(errData.error || "Failed to complete onboarding");
            }

            const result = await res.json();

            setState((prev) => ({
              ...prev,
              currentStep: "step_9_reveal",
              completedResult: result,
              isSaving: false,
            }));
          } catch (err: any) {
            setState((prev) => ({
              ...prev,
              isSaving: false,
              error: err.message || "Failed to complete onboarding",
            }));
          }
          return;
        }

        const nextStep = getNextStep(currentStep, formValues);
        if (!nextStep) return;

        await saveDraftProgress(nextStep, formValues);
      } finally {
        busyRef.current = false;
      }
    },
    [state, router, isUpdateMode, saveDraftProgress]
  );

  // Confirm final update atomically (§6, §7, §16)
  const handleConfirmUpdate = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      setState((prev) => ({ ...prev, isSaving: true, error: null }));
      const consentTimestamp =
        typeof state.formValues.consentGivenAt === "number" && state.formValues.consentGivenAt > 0
          ? state.formValues.consentGivenAt
          : Date.now();

      const completePayload = {
        consentGivenAt: consentTimestamp,
        consentVersion: state.formValues.consentVersion || CONSENT_VERSION,
        confirmedAge18Plus: true,
        baseline: {
          focusGoal: state.formValues.focusGoal,
          heightCm: state.formValues.heightCm,
          weightKg: state.formValues.weightKg,
          age: state.formValues.age,
          biologicalSex: state.formValues.biologicalSex,
          targetWeightKg: state.formValues.targetWeightKg,
          paceTier: state.formValues.paceTier,
          activityLevel: state.formValues.activityLevel,
          dietaryPattern: state.formValues.dietaryPattern,
          foodAvoidances: state.formValues.foodAvoidances,
          includeWorkouts: state.formValues.includeWorkouts ?? false,
          workoutDaysPerWeek: state.formValues.workoutDaysPerWeek,
          availableTrainingTimeMinutes: state.formValues.availableTrainingTimeMinutes,
          preferredTrainingWindow: state.formValues.preferredTrainingWindow,
          trainingExperience: state.formValues.trainingExperience,
          equipmentAccess: state.formValues.equipmentAccess,
        },
        healthScreening: {
          selectedConditions: state.healthConditions.length > 0 ? state.healthConditions : ["none"],
        },
      };

      const res = await fetch("/api/onboarding/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(completePayload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to update onboarding setup");
      }

      // The button is only enabled after "I understand", so save that now that the profile
      // is updated. Tried twice; a failure never blocks an update that is already saved.
      if (state.completedResult?.systemRhythm?.healthSensitivityMode) {
        (await sendAdvisoryAcknowledgement()) || (await sendAdvisoryAcknowledgement());
      }

      // Update mode only: a returning user has already had the product tour.
      // A first-time finish must NOT set these, so new users get the tour.
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(REEL_SEEN_KEY, "1");
        } catch {}
      }

      window.location.href = "/dashboard";
    } catch (err: any) {
      busyRef.current = false;
      setState((prev) => ({
        ...prev,
        isSaving: false,
        error: err.message || "Failed to update setup. Your previous setup remains active.",
      }));
    }
  }, [state.formValues, state.healthConditions, state.completedResult]);

  // Go to previous step. Returns what happened so the phone Back handler can act on it.
  const performBack = useCallback((): BackResult => {
    if (busyRef.current) return "blocked";
    const { currentStep, formValues } = state;
    const decision = resolveBack(currentStep, formValues, isUpdateMode);
    if (decision.result === "navigated") {
      router.push("/dashboard/settings");
    } else if (decision.result === "moved" && decision.step) {
      const step = decision.step;
      setState((prev) => ({ ...prev, currentStep: step, error: null }));
    }
    return decision.result;
  }, [state, isUpdateMode, router]);

  const handleBack = useCallback(() => {
    performBack();
  }, [performBack]);

  // Tapping an earlier answer in the chat: go straight back to that question.
  const goToStep = useCallback(
    (target: CanonicalStep) => {
      if (busyRef.current) return;
      if (!canJumpTo(state.currentStep, target, state.formValues, isUpdateMode)) return;
      setState((prev) => ({ ...prev, currentStep: target, error: null }));
    },
    [state.currentStep, state.formValues, isUpdateMode]
  );

  // Phone Back / browser Back: while the wizard is open keep one extra history entry
  // above the page, so Back pops that entry (handled here as "previous step") instead
  // of leaving the funnel. Same idea as lib/useSheet.ts.
  const performBackRef = useRef(performBack);
  performBackRef.current = performBack;
  const guardRef = useRef(false);

  useEffect(() => {
    if (state.isLoading || state.loadError || typeof window === "undefined") return;
    if (guardRef.current) return;
    window.history.pushState({ ...historyState(), satatOnboardingStep: true }, "");
    guardRef.current = true;
  }, [state.isLoading, state.loadError, state.currentStep]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      if (!guardRef.current) return;
      if (historyState().satatOnboardingStep === true) return; // still on our entry
      guardRef.current = false;
      const result = performBackRef.current();
      if (result === "moved" || result === "blocked") {
        window.history.pushState({ ...historyState(), satatOnboardingStep: true }, "");
        guardRef.current = true;
      } else if (result === "exit") {
        // First step: Back leaves the page, as the user expects.
        window.history.back();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Skip step (keeps entered values and moves to next)
  const handleSkip = useCallback(async () => {
    if (busyRef.current) return;
    const { currentStep, formValues } = state;
    if (formValues.age !== null && formValues.age < 18) {
      router.replace(under18Url(isUpdateMode));
      return;
    }
    const nextStep = getNextStep(currentStep, formValues);
    if (!nextStep) return;

    busyRef.current = true;
    try {
      await saveDraftProgress(nextStep, formValues);
    } finally {
      busyRef.current = false;
    }
  }, [state, saveDraftProgress, router, isUpdateMode]);

  return {
    state,
    isUpdateMode,
    updateFormField,
    setHealthConditions,
    handleNext,
    handleBack,
    handleSkip,
    goToStep,
    handleConfirmUpdate,
    retryLoad,
  };
}
