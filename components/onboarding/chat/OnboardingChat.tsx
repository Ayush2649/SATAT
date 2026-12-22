"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { CanonicalStep } from "@/lib/onboarding/constants";
import type { HealthCondition } from "@/lib/onboarding/validation";
import { OrbitMark } from "@/components/orbit/OrbitMark";
import { answerSummary, orbitLines, ratingLines, ratingSummary, sourceLines, sourceSummary } from "@/lib/onboarding/chatScript";
import type { OnboardingFormValues } from "../types";
import { getVisibleSteps } from "../fieldRules";
import {
  ActivityComposer, ConsentComposer, DietComposer, EquipmentComposer, FocusComposer,
  HealthComposer, PaceComposer, PhysicalComposer, RatingComposer, RhythmComposer, SourceComposer,
} from "./Composers";

/** How long Orbit "types" before a new question appears. */
const TYPING_MS = 750;

type FollowUp = "source" | "rating";

function OrbitSays({ step, values, isUpdateMode, current }: {
  step: CanonicalStep | FollowUp; values: OnboardingFormValues; isUpdateMode: boolean; current: boolean;
}) {
  const { lines, mood } = step === "source" ? sourceLines() : step === "rating" ? ratingLines() : orbitLines(step, values, { isUpdateMode });
  return (
    <div className={`obc-row${current ? " obc-row--current" : ""}`}>
      <span className="obc-avatar" aria-hidden="true">
        <OrbitMark size={current ? 40 : 30} mood={current ? mood : "idle"} animated={current} />
      </span>
      <div className="obc-col">
        <span className="sr-only">Orbit:</span>
        {lines.map((l, i) => (
          <p key={i} className={`obc-bubble${current ? " obc-in" : ""}`} style={current ? ({ ["--d" as string]: `${i * 260}ms` } as React.CSSProperties) : undefined}>
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}

function Answer({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button type="button" className="obc-me press" aria-label={`Change your answer: ${text}`} onClick={onClick}>
      <span className="obc-me-text">{text}</span>
      <Pencil className="obc-me-edit" aria-hidden="true" />
    </button>
  );
}

/**
 * Quick extra questions asked straight after a step, on first setup only:
 * "Where did you hear about SATAT?" after the goal, "How's this going?" after workouts.
 * The step's answer is held until the follow-up is answered or skipped, then both save together.
 */
const FOLLOW_UPS: Partial<Record<CanonicalStep, FollowUp>> = {
  step_1_focus: "source",
  step_5_workout_rhythm: "rating",
};
const followUpFor = (step: CanonicalStep, isUpdateMode: boolean): FollowUp | null => (isUpdateMode ? null : FOLLOW_UPS[step] ?? null);
const followUpSummary = (f: FollowUp, values: OnboardingFormValues) => (f === "source" ? sourceSummary(values) : ratingSummary(values));

/** The conversation so far: every answered question, then Orbit's current one. */
export function OnboardingThread({ currentStep, values, health, isUpdateMode, typing, onJump, askingSource = false, askingRating = false }: {
  currentStep: CanonicalStep;
  values: OnboardingFormValues;
  health: HealthCondition[];
  isUpdateMode: boolean;
  typing: boolean;
  onJump: (step: CanonicalStep) => void;
  /** The goal is answered and Orbit is now asking where they heard about SATAT. */
  askingSource?: boolean;
  /** The workouts question is answered and Orbit is now asking for stars. */
  askingRating?: boolean;
}) {
  const asking: FollowUp | null = askingSource ? "source" : askingRating ? "rating" : null;
  const steps = getVisibleSteps(values, isUpdateMode);
  const idx = steps.indexOf(currentStep);
  const past = idx > 0 ? steps.slice(0, idx) : [];
  if (asking) past.push(currentStep);

  return (
    <div className="obc-thread" role="log" aria-live="polite" aria-label="Setup chat with Orbit">
      {past.map((step) => {
        const summary = answerSummary(step, values, health);
        const follow = followUpFor(step, isUpdateMode);
        return (
          <div key={step} className="obc-turn">
            <OrbitSays step={step} values={values} isUpdateMode={isUpdateMode} current={false} />
            <Answer text={summary} onClick={() => onJump(step)} />
            {follow && !(asking && step === currentStep) && (
              <>
                <OrbitSays step={follow} values={values} isUpdateMode={isUpdateMode} current={false} />
                <Answer text={followUpSummary(follow, values)} onClick={() => onJump(step)} />
              </>
            )}
          </div>
        );
      })}
      {typing ? (
        <div className="obc-row obc-row--current">
          <span className="obc-avatar" aria-hidden="true"><OrbitMark size={40} mood="thinking" /></span>
          <div className="obc-bubble obc-typing" aria-label="Orbit is typing"><i /><i /><i /></div>
        </div>
      ) : (
        <OrbitSays key={asking ?? currentStep} step={asking ?? currentStep} values={values} isUpdateMode={isUpdateMode} current />
      )}
    </div>
  );
}

type Update = <K extends keyof OnboardingFormValues>(key: K, value: OnboardingFormValues[K]) => void;

export interface OnboardingChatProps {
  currentStep: CanonicalStep;
  values: OnboardingFormValues;
  health: HealthCondition[];
  isUpdateMode: boolean;
  isSaving: boolean;
  error: string | null;
  update: Update;
  setHealth: (c: HealthCondition[]) => void;
  onAnswer: (overrides?: Partial<OnboardingFormValues>) => void;
  onSkip: () => void;
  onJump: (step: CanonicalStep) => void;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function OnboardingChat(props: OnboardingChatProps) {
  const { currentStep, values, health, isUpdateMode, isSaving, error, update, setHealth, onAnswer, onSkip, onJump } = props;
  const [typing, setTyping] = useState(false);
  // A step's answer, held while Orbit asks that step's follow-up; both are saved together.
  const [pending, setPending] = useState<{ step: CanonicalStep; overrides: Partial<OnboardingFormValues> } | null>(null);
  const followUp = followUpFor(currentStep, isUpdateMode);
  const asking: FollowUp | null = followUp && pending?.step === currentStep ? followUp : null;
  const firstRef = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // The answer card's real height: it ranges from one row of chips to the full health checklist.
  const [dockHeight, setDockHeight] = useState(0);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setDockHeight(Math.round(entry.borderBoxSize?.[0]?.blockSize ?? dock.offsetHeight)));
    ro.observe(dock);
    return () => ro.disconnect();
  }, []);

  // Orbit "types" for a moment before each new question (not on first load).
  useEffect(() => {
    if (firstRef.current) { firstRef.current = false; return; }
    if (prefersReducedMotion()) return;
    setTyping(true);
    const t = window.setTimeout(() => setTyping(false), TYPING_MS);
    return () => window.clearTimeout(t);
  }, [currentStep, asking]);

  // Leaving the step (Back, or a jump) drops a half-finished answer + follow-up pair.
  useEffect(() => { setPending((p) => (p && p.step !== currentStep ? null : p)); }, [currentStep]);

  // Keep the end of the conversation (your last answer, then Orbit's question) just above the
  // answer card. Runs again once the card appears after the typing dots, and when it changes size.
  useEffect(() => {
    const end = endRef.current;
    if (!end) return;
    end.style.scrollMarginBottom = `${dockHeight + 12}px`;
    end.scrollIntoView({ block: "end", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [currentStep, typing, asking, dockHeight]);

  // With a follow-up, a step's answer is shown in the thread and held instead of saved.
  const hold = (o?: Partial<OnboardingFormValues>) => {
    const overrides = o ?? {};
    for (const [k, val] of Object.entries(overrides)) update(k as keyof OnboardingFormValues, val as never);
    setPending({ step: currentStep, overrides });
  };
  const held = pending?.overrides ?? {};
  // Tapping the held answer while its follow-up shows reopens that question.
  const jump = (step: CanonicalStep) => (step === currentStep ? setPending(null) : onJump(step));
  const base = { values, update, onAnswer: followUp ? hold : onAnswer, isSaving };
  const composer = (() => {
    if (asking === "source") {
      return (
        <SourceComposer values={values} isSaving={isSaving}
          onPick={(heardFrom) => { update("heardFrom", heardFrom); onAnswer({ ...held, heardFrom }); }}
          onSkip={() => onAnswer({ ...held })} />
      );
    }
    if (asking === "rating") {
      return (
        <RatingComposer values={values} isSaving={isSaving}
          onPick={(setupRating) => { update("setupRating", setupRating); onAnswer({ ...held, setupRating }); }}
          onSkip={() => onAnswer({ ...held })} />
      );
    }
    switch (currentStep) {
      case "step_0_consent": return <ConsentComposer {...base} />;
      case "step_1_focus": return <FocusComposer {...base} />;
      case "step_2_physical": return <PhysicalComposer {...base} onSkip={onSkip} />;
      case "step_3_pace": return <PaceComposer {...base} onSkip={onSkip} />;
      case "step_4_activity": return <ActivityComposer {...base} onSkip={onSkip} />;
      case "step_5_workout_rhythm": return <RhythmComposer {...base} />;
      case "step_6_workout_env": return <EquipmentComposer {...base} />;
      case "step_7_diet": return <DietComposer {...base} onSkip={onSkip} />;
      case "step_8_health": return <HealthComposer health={health} setHealth={setHealth} onAnswer={onAnswer} isSaving={isSaving} />;
      default: return null;
    }
  })();

  return (
    <div className="obc-chat">
      <OnboardingThread currentStep={currentStep} values={values} health={health} isUpdateMode={isUpdateMode} typing={typing} onJump={jump} askingSource={asking === "source"} askingRating={asking === "rating"} />
      <div ref={endRef} className="obc-end" />
      <div ref={dockRef} className="obc-dock">
        {error && (
          <div role="alert" className="obc-error">{error}</div>
        )}
        {!typing && composer && (
          <div key={asking ?? currentStep} className="obc-card obc-rise">{composer}</div>
        )}
      </div>
    </div>
  );
}
