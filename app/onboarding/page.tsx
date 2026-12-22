// app/onboarding/page.tsx
"use client";

import React, { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useOnboardingWizard } from "@/components/onboarding/useOnboardingWizard";
import { getStepPosition } from "@/components/onboarding/fieldRules";
import { OnboardingChat } from "@/components/onboarding/chat/OnboardingChat";
import { StepReveal } from "@/components/onboarding/StepReveal";
import { ArrowLeft, User, Loader2, RotateCcw } from "lucide-react";
import { OrbitMark } from "@/components/orbit/OrbitMark";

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
    goToStep,
    handleConfirmUpdate,
    retryLoad,
  } = useOnboardingWizard({ isUpdateMode, resumeAtAgeStep });

  const isReveal = state.currentStep === "step_9_reveal";
  // The chat leaves the page scrolled to its bottom; the plan card must open at its top.
  useEffect(() => {
    if (isReveal) window.scrollTo({ top: 0, behavior: "auto" });
  }, [isReveal]);
  const { position, total } = getStepPosition(state.currentStep, state.formValues, isUpdateMode);
  // Back is hidden on the first step, and on the reveal screen outside update mode
  // (completion has already been saved there).
  const showBack =
    state.currentStep !== "step_0_consent" && !(isReveal && !isUpdateMode);
  const progressText = isReveal ? "Your plan is ready" : `Question ${position} of ${total}`;
  const progress = isReveal ? 1 : Math.max(0, (position - 1) / total);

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
            className="press whitespace-nowrap min-h-11 px-6 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-1)] text-[var(--text-1)] flex flex-col px-5 pt-[max(1.25rem,calc(env(safe-area-inset-top)+0.5rem))] relative overflow-x-clip">
      {/* Keeps scrolled content from showing through the phone's status bar. */}
      <div className="onboarding-statusbar-scrim fixed top-0 inset-x-0 z-30 bg-[var(--surface-1)] pointer-events-none" style={{ height: "env(safe-area-inset-top, 0px)" }} aria-hidden="true" />

      <div className="w-full max-w-md mx-auto relative flex flex-col flex-1">
        {/* Back, progress and you: stays at the top while the chat scrolls. */}
        <header className="sticky top-[env(safe-area-inset-top,0px)] z-20 -mx-5 px-5 py-2 flex items-center gap-3 bg-[var(--surface-1)]/90 backdrop-blur-md">
          <div className="w-11 h-11 shrink-0">
            {showBack && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Back to previous question"
                className="w-11 h-11 rounded-full bg-white/70 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 border border-[#1C1917]/[0.06] dark:border-white/10 text-[var(--text-1)] flex items-center justify-center shadow-xs press cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <p className={`text-xs font-semibold mb-1.5 ${isReveal ? "text-[var(--progress,#2D6A4F)]" : "text-[var(--text-2)]"}`}>{progressText}</p>
            <div
              className="h-1.5 rounded-full bg-[var(--text-1)]/10 overflow-hidden"
              role="progressbar"
              aria-label="Setup progress"
              aria-valuemin={1}
              aria-valuemax={total}
              aria-valuenow={position}
              aria-valuetext={progressText}
            >
              <div
                className="h-full rounded-full bg-[var(--brand,#C94A38)] origin-left transition-transform duration-500 ease-[cubic-bezier(.16,1,.3,1)]"
                style={{ transform: `scaleX(${progress})` }}
              />
            </div>
          </div>

          <div
            className="w-9 h-9 rounded-full bg-[#191D1A] text-white flex items-center justify-center shrink-0 shadow-xs overflow-hidden"
            aria-hidden="true"
          >
            {userImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={userImage} alt="" className="w-full h-full object-cover rounded-full" referrerPolicy="no-referrer" />
            ) : (
              <User className="w-4 h-4" />
            )}
          </div>
        </header>

        {isReveal ? (
          <main className="ob-step w-full flex-1 flex flex-col justify-between pt-4 pb-5">
            <StepReveal
              formValues={state.formValues}
              completedResult={state.completedResult}
              isUpdateMode={isUpdateMode}
              onConfirmUpdate={handleConfirmUpdate}
              onBack={handleBack}
              isSaving={state.isSaving}
            />
            {/* Errors from confirming an update show under the reveal's button. */}
            {state.error && (
              <div role="alert" className="mt-3 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 text-center animate-fade-in">
                {state.error}
              </div>
            )}
          </main>
        ) : (
          <main className="flex-1 flex flex-col pt-3">
            <h1 className="sr-only">Set up SATAT with Orbit</h1>
            <OnboardingChat
              currentStep={state.currentStep}
              values={state.formValues}
              health={state.healthConditions}
              isUpdateMode={isUpdateMode}
              isSaving={state.isSaving}
              error={state.error}
              update={updateFormField}
              setHealth={setHealthConditions}
              onAnswer={handleNext}
              onSkip={handleSkip}
              onJump={goToStep}
            />
          </main>
        )}
      </div>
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
