// app/onboarding/page.tsx
"use client";

import React, { Suspense, useEffect, useRef } from "react";
import { stepSlideDirection } from "@/lib/onboarding/motion";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useOnboardingWizard } from "@/components/onboarding/useOnboardingWizard";
import { getStepPosition } from "@/components/onboarding/fieldRules";
import { StepConsent } from "@/components/onboarding/StepConsent";
import { StepFocus } from "@/components/onboarding/StepFocus";
import { StepPhysical } from "@/components/onboarding/StepPhysical";
import { StepPace } from "@/components/onboarding/StepPace";
import { StepActivity } from "@/components/onboarding/StepActivity";
import { StepWorkoutRhythm } from "@/components/onboarding/StepWorkoutRhythm";
import { StepWorkoutEnv } from "@/components/onboarding/StepWorkoutEnv";
import { StepDiet } from "@/components/onboarding/StepDiet";
import { StepHealth } from "@/components/onboarding/StepHealth";
import { StepReveal } from "@/components/onboarding/StepReveal";
import { ArrowLeft, User, Loader2, RotateCcw } from "lucide-react";
import { OrbitMark } from "@/components/orbit/OrbitMark";

const STEP_TITLES: Record<string, string> = {
  step_0_consent: "Before you start",
  step_1_focus: "Your goal",
  step_2_physical: "About you",
  step_3_pace: "Your pace",
  step_4_activity: "Daily activity",
  step_5_workout_rhythm: "Workouts",
  step_6_workout_env: "Equipment",
  step_7_diet: "Food",
  step_8_health: "Health",
  step_9_reveal: "Your plan",
};

const SKIPPABLE_STEPS = ["step_2_physical", "step_3_pace", "step_4_activity", "step_7_diet"];

function OnboardingContent() {
  const searchParams = useSearchParams();
  const isUpdateMode = searchParams?.get("mode") === "update";
  const resumeAtAgeStep = searchParams?.get("resume") === "age";
  const { data: session } = useSession();
  const userImage = session?.user?.image;

  const {
    state,
    updateFormField,
    setHealthConditions,
    handleNext,
    handleBack,
    handleSkip,
    handleConfirmUpdate,
    retryLoad,
  } = useOnboardingWizard({ isUpdateMode, resumeAtAgeStep });

  const mainRef = useRef<HTMLElement>(null);
  const hasShownStepRef = useRef(false);

  useEffect(() => {
    if (state.isLoading || state.loadError) return;
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    // Move focus to the new step's heading so screen readers announce it.
    // Skipped on the very first render of the wizard.
    if (!hasShownStepRef.current) {
      hasShownStepRef.current = true;
      return;
    }
    const heading = mainRef.current?.querySelector<HTMLElement>("h1");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
  }, [state.currentStep, state.isLoading, state.loadError]);

  const isReveal = state.currentStep === "step_9_reveal";
  const { position, total } = getStepPosition(state.currentStep, state.formValues, isUpdateMode);
  // Which way the next step slides in: forward from the right, back from the left.
  const lastPositionRef = useRef(position);
  const slideDirRef = useRef<1 | -1>(1);
  if (lastPositionRef.current !== position) {
    slideDirRef.current = stepSlideDirection(lastPositionRef.current, position);
    lastPositionRef.current = position;
  }
  // Back is hidden on the first step, and on the reveal screen outside update mode
  // (completion has already been saved there).
  const showBack =
    state.currentStep !== "step_0_consent" && !(isReveal && !isUpdateMode);
  const isSkippable = SKIPPABLE_STEPS.includes(state.currentStep);
  const progressText = isReveal ? "Your plan is ready" : `Step ${position} of ${total}`;

  if (state.isLoading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#F6F3EC] text-[#1C1917]">
        <div className="flex flex-col items-center gap-4" role="status">
          <div className="w-14 h-14 rounded-2xl bg-white border border-[#1C1917]/10 flex items-center justify-center shadow-sm">
            <OrbitMark size={32} />
          </div>
          <div className="flex items-center gap-2 text-sm font-medium text-[#57534E]">
            <Loader2 className="w-4 h-4 text-[#2D6A4F] animate-spin" />
            <span>{isUpdateMode ? "Loading your setup…" : "Loading…"}</span>
          </div>
        </div>
      </div>
    );
  }

  if (state.loadError) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#F6F3EC] text-[#1C1917] px-6">
        <div className="max-w-sm w-full flex flex-col items-center text-center gap-4" role="alert">
          <div className="w-14 h-14 rounded-2xl bg-white border border-[#1C1917]/10 flex items-center justify-center shadow-sm">
            <OrbitMark size={32} />
          </div>
          <h1 className="font-serif text-2xl text-[#1C1917]">Couldn&apos;t load your setup</h1>
          <p className="text-sm text-[#57534E] leading-relaxed">
            Check your connection and try again. Nothing you saved has been changed.
          </p>
          <button
            type="button"
            onClick={retryLoad}
            className="min-h-11 px-6 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#F6F3EC] text-[#1C1917] flex flex-col justify-between px-5 pb-5 pt-[max(1.25rem,calc(env(safe-area-inset-top)+0.5rem))] sm:py-8 relative overflow-x-hidden selection:bg-[#C94A38]/15 selection:text-[#B8432F]">
      {/* Keeps scrolled content from showing through the phone's status bar. */}
      <div className="onboarding-statusbar-scrim fixed top-0 inset-x-0 z-30 bg-[#F6F3EC] pointer-events-none" style={{ height: "env(safe-area-inset-top, 0px)" }} aria-hidden="true" />
      {/* Top Soft Botanical Sage Radial Wash */}
      <div
        className="absolute top-0 inset-x-0 h-48 pointer-events-none z-0"
        style={{
          background:
            "radial-gradient(ellipse 90% 60% at 50% 0%, rgba(216, 243, 220, 0.55) 0%, transparent 100%)",
        }}
        aria-hidden="true"
      />

      <div className="w-full max-w-md mx-auto relative z-10 flex flex-col flex-1">
        {/* Top Navigation Bar: grows to fit a wrapped title */}
        <header className="flex items-center justify-between gap-2 w-full min-h-11 mb-2">
          {/* Left: Back arrow button */}
          <div className="w-24 shrink-0 flex items-center justify-start">
            {showBack && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Back to previous step"
                className="w-11 h-11 rounded-full bg-white/70 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 border border-[#1C1917]/[0.06] dark:border-white/10 text-[#1C1917] flex items-center justify-center shadow-xs transition-all active:scale-95 cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5 text-[#1C1917]" />
              </button>
            )}
          </div>

          {/* Center: Step Title */}
          <h2 className="font-sans font-semibold text-base text-[#1C1917] tracking-tight text-center flex-1 min-w-0 break-words leading-snug">
            {STEP_TITLES[state.currentStep] || "Your goal"}
          </h2>

          {/* Right: Skip button + User icon badge */}
          <div className="w-24 shrink-0 flex items-center justify-end gap-1">
            {isSkippable && (
              <button
                type="button"
                onClick={handleSkip}
                disabled={state.isSaving}
                className="min-h-11 min-w-11 px-2 rounded-full text-xs font-semibold text-[#2D6A4F] hover:underline cursor-pointer disabled:opacity-40"
              >
                Skip
              </button>
            )}
            <div
              className="w-9 h-9 rounded-full bg-[#191D1A] text-white flex items-center justify-center shrink-0 shadow-xs overflow-hidden"
              aria-hidden="true"
            >
              {userImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={userImage}
                  alt=""
                  className="w-full h-full object-cover rounded-full"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <User className="w-4 h-4" />
              )}
            </div>
          </div>
        </header>

        {/* Progress: counts only the steps this user will see */}
        <div className="w-full mt-2 mb-6">
          <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
            <span className={isReveal ? "text-[#2D6A4F]" : "text-[#57534E]"}>{progressText}</span>
          </div>

          <div
            className="flex items-center gap-1.5"
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={1}
            aria-valuemax={total}
            aria-valuenow={position}
            aria-valuetext={progressText}
          >
            {Array.from({ length: total }, (_, idx) => {
              const isCurrent = !isReveal && idx === position - 1;
              const isCompleted = isReveal || idx < position - 1;

              let segmentBg = "bg-[#1C1917]/10";
              if (isCurrent) {
                segmentBg = "bg-[#191D1A]";
              } else if (isCompleted) {
                segmentBg = idx === 0 ? "bg-[#C94A38]" : "bg-[#2D6A4F]";
              }

              return (
                <div
                  key={idx}
                  className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${segmentBg} ${isCurrent ? "ob-seg-current" : ""}`}
                />
              );
            })}
          </div>
        </div>

        {/* Main Step Container (Open Canvas — No Outer Box Card) */}
        {/* Keyed by step so each step animates in. */}
        <main
          key={state.currentStep}
          ref={mainRef}
          className="ob-step w-full flex-1 flex flex-col justify-between"
          style={{ ["--ob-dir" as string]: slideDirRef.current } as React.CSSProperties}
        >
          {state.currentStep === "step_0_consent" && (
            <StepConsent
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_1_focus" && (
            <StepFocus
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              onBack={handleBack}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_2_physical" && (
            <StepPhysical
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              onBack={handleBack}
              onSkip={handleSkip}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_3_pace" && (
            <StepPace
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              onBack={handleBack}
              onSkip={handleSkip}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_4_activity" && (
            <StepActivity
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              onBack={handleBack}
              onSkip={handleSkip}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_5_workout_rhythm" && (
            <StepWorkoutRhythm
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              onBack={handleBack}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_6_workout_env" && (
            <StepWorkoutEnv
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              onBack={handleBack}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_7_diet" && (
            <StepDiet
              formValues={state.formValues}
              updateFormField={updateFormField}
              onNext={handleNext}
              onBack={handleBack}
              onSkip={handleSkip}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_8_health" && (
            <StepHealth
              healthConditions={state.healthConditions}
              setHealthConditions={setHealthConditions}
              onNext={handleNext}
              onBack={handleBack}
              isSaving={state.isSaving}
            />
          )}

          {state.currentStep === "step_9_reveal" && (
            <StepReveal
              formValues={state.formValues}
              completedResult={state.completedResult}
              isUpdateMode={isUpdateMode}
              onConfirmUpdate={handleConfirmUpdate}
              onBack={handleBack}
              isSaving={state.isSaving}
            />
          )}

          {/* The one place errors show: right under the step's Continue button. */}
          {state.error && (
            <div
              role="alert"
              className="mt-3 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 text-center animate-fade-in"
            >
              {state.error}
            </div>
          )}
        </main>
      </div>

      {/* Subtle Grounded Footer */}
      <footer className="w-full max-w-md mx-auto text-center pt-6 pb-2 text-xs font-mono text-[#6B645A] relative z-10">
        SATAT System · Continuity is the Catalyst
      </footer>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] flex items-center justify-center bg-[#F6F3EC] text-[#1C1917]">
          <div className="flex flex-col items-center gap-3" role="status">
            <Loader2 className="w-7 h-7 text-[#2D6A4F] animate-spin" />
            <p className="text-sm font-medium text-[#57534E]">Loading…</p>
          </div>
        </div>
      }
    >
      <OnboardingContent />
    </Suspense>
  );
}
