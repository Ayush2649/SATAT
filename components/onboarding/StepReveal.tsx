// components/onboarding/StepReveal.tsx
"use client";

import { useRef, useState } from "react";
import { useCountUp } from "./useCountUp";
import { useSession } from "next-auth/react";
import {
  Dumbbell,
  Target,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Check,
  Sprout,
  Camera,
  Share2,
  HeartPulse,
} from "lucide-react";
import type { OnboardingFormValues } from "./types";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/Button";
import { HEALTH_ADVISORY, NO_PLAN_NOTE, revealSafety, sendAdvisoryAcknowledgement } from "@/lib/onboarding/advisory";

/** People who gave setup 4 or 5 stars get a Share SATAT button on their first plan screen. */
export const shouldOfferShare = (v: OnboardingFormValues, isUpdateMode: boolean) =>
  !isUpdateMode && typeof v.setupRating === "number" && v.setupRating >= 4;

const SHARE_TEXT = "I just set up my plan on SATAT: meals, workouts and habits in one calm app. Try it:";

/** The phone's share sheet where there is one; otherwise copies the link. */
function ShareButton() {
  const [note, setNote] = useState<string | null>(null);
  const share = async () => {
    const url = window.location.origin;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: "SATAT", text: SHARE_TEXT, url });
        return;
      }
      await navigator.clipboard.writeText(`${SHARE_TEXT} ${url}`);
      setNote("Link copied. Paste it anywhere to share.");
    } catch (err) {
      // Closing the share sheet is not an error worth showing.
      if ((err as Error)?.name !== "AbortError") setNote("Couldn't open sharing. Copy satat's address from your browser instead.");
    }
  };
  return (
    <div className="mt-2.5">
      <button type="button" onClick={share}
        className="w-full py-3.5 px-6 rounded-full border border-stone-300 bg-white text-[#1C1917] font-bold text-sm flex items-center justify-center gap-2 cursor-pointer press whitespace-nowrap">
        <Share2 className="w-4 h-4" aria-hidden="true" />
        <span>Share SATAT</span>
      </button>
      <p className="mt-1.5 text-center text-xs text-[#57534E]" aria-live="polite">
        {note ?? "Glad you enjoyed it! Know someone who'd like it too?"}
      </p>
    </div>
  );
}

interface StepRevealProps {
  formValues: OnboardingFormValues;
  completedResult: {
    systemRhythm?: {
      focusGoal?: string;
      nutritionStatus?: string;
      targetCalories?: number | null;
      proteinGrams?: number | null;
      carbGrams?: number | null;
      fatGrams?: number | null;
      healthSensitivityMode?: boolean;
    };
    starterRoutine?: {
      name: string;
      templateIds: string[];
    } | null;
  } | null;
  isUpdateMode?: boolean;
  onConfirmUpdate?: () => Promise<void> | void;
  onBack?: () => void;
  isSaving?: boolean;
}

export function StepReveal({
  formValues,
  completedResult,
  isUpdateMode = false,
  onConfirmUpdate,
  onBack,
  isSaving = false,
}: StepRevealProps) {
  const { data: session } = useSession();
  // No made-up fallback name: without a session name the headline simply has none.
  const firstName = session?.user?.name?.trim().split(" ")[0] || null;
  const [isActivating, setIsActivating] = useState(false);

  // Does NOT mark the product tour as seen: a first-time user should get the tour.
  const handleActivate = () => {
    if (isActivating) return;
    setIsActivating(true);
    window.location.href = "/dashboard";
  };

  const rhythm = completedResult?.systemRhythm;
  const routine = completedResult?.starterRoutine;

  // Health advisory: the main button waits until it has been read. On first setup the tap is
  // saved right away; when updating, the wizard saves it after the update itself succeeds.
  const { advisory, noPlan } = revealSafety({
    healthSensitive: rhythm?.healthSensitivityMode,
    hasRoutine: Boolean(routine),
    includeWorkouts: formValues.includeWorkouts,
  });
  const [ack, setAck] = useState<"unread" | "saving" | "done" | "failed">("unread");
  const waitingForAdvisory = advisory && (ack === "unread" || ack === "saving");
  const continueRef = useRef<HTMLButtonElement>(null);
  const handleUnderstand = async () => {
    if (ack === "saving" || ack === "done") return;
    if (!isUpdateMode) {
      setAck("saving");
      if (!(await sendAdvisoryAcknowledgement())) { setAck("failed"); return; }
    }
    setAck("done");
    // The tapped button is gone now, so move focus on to the next one.
    setTimeout(() => continueRef.current?.focus(), 0);
  };

  // The plan's numbers count up once as the screen appears.
  const shownCalories = useCountUp(rhythm?.targetCalories);
  const shownProtein = useCountUp(rhythm?.proteinGrams);
  const shownCarbs = useCountUp(rhythm?.carbGrams);
  const shownFat = useCountUp(rhythm?.fatGrams);

  const hasCalculatedMacros =
    rhythm?.nutritionStatus === "calculated" && Boolean(rhythm.targetCalories);

  return (
    <div className="space-y-4 animate-fade-in py-1">
      {/* Eyebrow Pill */}
      <div className="flex items-center justify-between">
        <div className="bg-[#B7F0D0] text-[#1B4332] px-3 py-1 rounded-full text-xs font-bold tracking-[0.14em] uppercase inline-flex items-center gap-1.5 shadow-xs">
          <span className="w-1.5 h-1.5 rounded-full bg-[#1B4332]" />
          <span>YOUR PLAN IS READY</span>
        </div>
      </div>

      {/* Headline */}
      <div>
        <h1 className="font-serif font-normal text-[2.15rem] sm:text-4xl leading-[1.12] tracking-tight text-[#1C1917]">
          {isUpdateMode ? (
            "Update your SATAT setup?"
          ) : (
            firstName ? (
              <>
                Built for your real life, <span className="italic text-[#2D6A4F]">{firstName}.</span>
              </>
            ) : (
              <>
                Built for your <span className="italic text-[#2D6A4F]">real life.</span>
              </>
            )
          )}
        </h1>
        {/* Hidden accessible marker for test queries */}
        <span className="sr-only">Your SATAT System Is Ready</span>

        <p className="text-xs sm:text-sm text-[#57534E] mt-2 leading-relaxed">
          {isUpdateMode
            ? "SATAT will recalculate your plan based on your updated goals. Your existing history remains intact."
            : advisory
            ? "Your setup is saved. Start with regular meals and simple daily habits, at your own pace."
            : "Orbit has harmonized your baseline, caloric ceiling, and workout split into an unbroken daily rhythm."}
        </p>
      </div>

      {/* Card 1: Hero Dark Botanical Nourishment Card */}
      <div className="bg-[#191D1A] text-[#FCFBF9] rounded-[28px] p-6 shadow-xl relative overflow-hidden">
        {/* Top subtle warm radial glow */}
        <div
          className="absolute -top-12 -right-12 w-44 h-44 rounded-full pointer-events-none opacity-20 blur-xl"
          style={{ background: "radial-gradient(circle, #E05A47 0%, transparent 70%)" }}
          aria-hidden="true"
        />

        <div className="relative z-10">
          {/* Card 1 Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-mono tracking-wider uppercase text-stone-300">
              <Sparkles className="w-3.5 h-3.5 text-[#6EE7B7]" />
              <span>DAILY NOURISHMENT PROTOCOL</span>
            </div>
            <span className="bg-[#2D6A4F]/30 text-[#6EE7B7] text-xs font-mono px-3 py-1 rounded-full">
              Adaptive Ceiling
            </span>
          </div>

          {hasCalculatedMacros ? (
            <>
              {/* Big Calorie Readout */}
              <div className="mt-3">
                <div className="font-serif text-4xl sm:text-5xl text-white font-normal leading-tight">
                  <span className="tabular-nums" aria-label={rhythm?.targetCalories?.toLocaleString()}>{(shownCalories ?? rhythm?.targetCalories)?.toLocaleString()}</span>{" "}
                  <span className="italic text-[#6EE7B7] text-2xl">kcal</span>
                </div>
                <p className="text-xs text-stone-400 mt-0.5">
                  / day baseline (includes active expenditure)
                </p>
                <span className="sr-only">~{rhythm?.targetCalories} kcal/d</span>
              </div>

              {/* 3 Stacked Translucent Macro Rows */}
              <div className="space-y-2 mt-5">
                {/* Protein */}
                <div className="bg-white/[0.06] rounded-2xl p-3 flex items-center justify-between border border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2 h-2 rounded-full bg-[#6EE7B7] shrink-0" />
                    <div>
                      <span className="font-bold text-xs text-white block">Protein</span>
                      <span className="text-xs text-stone-400 block">Muscle synthesis &amp; tone</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-sm text-white">
                      {rhythm?.proteinGrams ? `${shownProtein ?? rhythm.proteinGrams}g` : "—"}
                    </span>
                    <span className="text-xs text-[#6EE7B7] block font-mono">25% target</span>
                  </div>
                </div>

                {/* Carbohydrates */}
                <div className="bg-white/[0.06] rounded-2xl p-3 flex items-center justify-between border border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2 h-2 rounded-full bg-[#D97706] shrink-0" />
                    <div>
                      <span className="font-bold text-xs text-white block">Carbohydrates</span>
                      <span className="text-xs text-stone-400 block">Training fuel &amp; brain clarity</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-sm text-white">
                      {rhythm?.carbGrams ? `${shownCarbs ?? rhythm.carbGrams}g` : "—"}
                    </span>
                    <span className="text-xs text-[#D97706] block font-mono">45% target</span>
                  </div>
                </div>

                {/* Fats */}
                <div className="bg-white/[0.06] rounded-2xl p-3 flex items-center justify-between border border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2 h-2 rounded-full bg-[#C94A38] shrink-0" />
                    <div>
                      <span className="font-bold text-xs text-white block">Fats</span>
                      <span className="text-xs text-stone-400 block">Hormonal health &amp; satiety</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-sm text-white">
                      {rhythm?.fatGrams ? `${shownFat ?? rhythm.fatGrams}g` : "—"}
                    </span>
                    <span className="text-xs text-[#B8432F] block font-mono">30% target</span>
                  </div>
                </div>
              </div>
            </>
          ) : rhythm?.nutritionStatus === "deferred_omitted_data" &&
            (!formValues.biologicalSex || formValues.biologicalSex === "prefer_not_to_say") ? (
            <div className="mt-4 space-y-1 text-xs text-stone-300">
              <p className="font-bold text-white text-sm">Uncertainty Range Active</p>
              <p className="text-stone-400">
                Because biological sex was omitted, SATAT established an estimated range.
              </p>
            </div>
          ) : rhythm?.healthSensitivityMode ? (
            <div className="mt-4 space-y-1 text-xs text-stone-300">
              <p className="font-bold text-white text-sm">Intuitive Baseline Active</p>
              <p className="text-stone-400">
                Numerical targets are withheld for your safety. Focus on nourishing whole foods.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-1 text-xs text-stone-300">
              <p className="font-bold text-white text-sm">Intuitive Tracking Active</p>
              <p className="text-stone-400">
                Personal numerical targets can be configured anytime in Settings.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Card 2: Movement Prescription Card */}
      <div className="bg-[#FCFBF9] rounded-[28px] p-5 shadow-xs border border-[#1C1917]/[0.05]">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-full bg-[#B7F0D0] text-[#1B4332] flex items-center justify-center shrink-0">
            <Dumbbell className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wider uppercase text-[#2D6A4F]">
                {advisory ? "MOVEMENT" : "MOVEMENT PRESCRIPTION"}
              </span>
              {!advisory && (
                <span className="bg-[#EFECE4] text-[#1C1917] text-xs font-mono px-2.5 py-0.5 rounded-full font-semibold">
                  {formValues.availableTrainingTimeMinutes || "45m"}
                </span>
              )}
            </div>
            <h3 className="font-sans font-bold text-base text-[#1C1917] mt-0.5">
              {routine ? routine.name : noPlan ? "No workout plan yet" : "Intuitive daily movement & habit focus"}
            </h3>
            <p className="text-xs text-[#57534E] mt-0.5 leading-relaxed">
              {noPlan ? NO_PLAN_NOTE : advisory ? "Move in ways that feel good to you." : "Programmed with controlled eccentric cadence for joint longevity."}
            </p>

            {/* Day Pills Row (not without a plan for a health-sensitive user) */}
            {!advisory && <div className="flex items-center gap-1.5 mt-3 pt-2 border-t border-[#1C1917]/[0.04]">
              <span className="px-2 py-0.5 rounded-md bg-[#E0F2E9] text-[#2D6A4F] text-xs font-bold font-mono">
                Mon
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#E0F2E9] text-[#2D6A4F] text-xs font-bold font-mono">
                Tue
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#EFECE4] text-[#6B645A] text-xs font-medium font-mono">
                Wed Rest
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#E0F2E9] text-[#2D6A4F] text-xs font-bold font-mono">
                Thu
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#E0F2E9] text-[#2D6A4F] text-xs font-bold font-mono">
                Fri
              </span>
            </div>}
          </div>
        </div>
      </div>

      {/* Card 3: Your Day 1 Ritual Card */}
      <div className="bg-[#FCFBF9] rounded-[28px] p-5 shadow-xs border border-[#1C1917]/[0.05]">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-full bg-[#FADCD5] text-[#B8432F] flex items-center justify-center shrink-0">
            <Camera className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <span className="text-xs font-bold tracking-wider uppercase text-[#B8432F]">
              YOUR DAY 1 RITUAL
            </span>
            <h3 className="font-sans font-bold text-sm sm:text-base text-[#1C1917] mt-0.5 leading-tight">
              {advisory ? "Snap your first meal" : "Snap your first meal or begin Upper Body A"}
            </h3>
            <p className="text-xs text-[#57534E] mt-1 leading-relaxed">
              No perfection required. Simply record your lived reality to start calibrating Orbit&apos;s predictive biorhythm engine.
            </p>

            <div className="mt-3 bg-[#EFECE4] rounded-xl p-2.5 text-xs text-[#1C1917] font-medium flex items-center gap-2">
              <Check className="w-3.5 h-3.5 text-[#2D6A4F] shrink-0 stroke-[2.5]" />
              <span>Calibrated against your waking window.</span>
            </div>
          </div>
        </div>
      </div>

      {/* Quote Banner */}
      <div className="bg-[#EFECE4] rounded-2xl p-4 flex items-center gap-3">
        <Sprout className="w-5 h-5 text-[#2D6A4F] shrink-0" />
        <p className="font-serif italic text-xs sm:text-sm text-[#1C1917] leading-relaxed">
          &ldquo;Consistency is not an unbroken chain; it is an effortless return.&rdquo;
        </p>
      </div>

      {/* Health advisory, right above the button that waits for it */}
      {advisory && (
        <section aria-label="Health note" className="bg-[#FCFBF9] rounded-[28px] p-5 shadow-xs border border-[#1C1917]/[0.05]">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-full bg-[#B7F0D0] text-[#1B4332] flex items-center justify-center shrink-0">
              <HeartPulse className="w-5 h-5" aria-hidden="true" />
            </div>
            <p className="flex-1 min-w-0 text-sm text-[#1C1917] leading-relaxed">{HEALTH_ADVISORY}</p>
          </div>
          {ack !== "done" && (
            <button
              type="button"
              onClick={() => void handleUnderstand()}
              aria-disabled={ack === "saving"}
              className={cn(buttonClass({ variant: "ink" }), "mt-4 w-full")}
            >
              {ack === "saving" ? "Saving…" : ack === "failed" ? "Try again" : "I understand"}
            </button>
          )}
          <p role="status" className={ack === "done" || ack === "failed" ? "mt-3 text-xs text-[#57534E] text-center" : "sr-only"}>
            {ack === "done" ? "Thanks for reading this." : ack === "failed" ? "Couldn't save that. Try again, or continue for now." : ""}
          </p>
        </section>
      )}

      {/* Primary CTA Button */}
      <div className="pt-2">
        {isUpdateMode ? (
          <div className="flex flex-col-reverse sm:flex-row items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              disabled={isSaving}
              className="w-full sm:w-auto px-5 py-3.5 press whitespace-nowrap rounded-full border border-stone-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer bg-white"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Go back</span>
            </button>
            <button
              type="button"
              ref={continueRef}
              onClick={onConfirmUpdate}
              disabled={isSaving || waitingForAdvisory}
              className="disabled:opacity-60 w-full sm:flex-1 bg-[#C94A38] hover:bg-[#B23D2D] text-white py-4 px-6 rounded-full font-bold text-sm shadow-lg flex items-center justify-center gap-2 cursor-pointer press whitespace-nowrap"
            >
              <span>{isSaving ? "Updating setup..." : "Update my setup"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            ref={continueRef}
            onClick={handleActivate}
            disabled={isActivating || waitingForAdvisory}
            className="disabled:opacity-60 w-full bg-[#C94A38] hover:bg-[#B23D2D] text-white py-4 px-6 rounded-full font-bold text-sm shadow-lg flex items-center justify-center gap-2 cursor-pointer press whitespace-nowrap"
          >
            <span>
              {isActivating ? "Opening dashboard…" : "Go to dashboard"}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
        {shouldOfferShare(formValues, isUpdateMode) && <ShareButton />}
      </div>
    </div>
  );
}