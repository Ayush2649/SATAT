"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { CanonicalStep } from "@/lib/onboarding/constants";
import type { HealthCondition } from "@/lib/onboarding/validation";
import { OrbitMark } from "@/components/orbit/OrbitMark";
import { answerSummary, orbitLines } from "@/lib/onboarding/chatScript";
import type { OnboardingFormValues } from "../types";
import { getVisibleSteps } from "../fieldRules";
import {
  ActivityComposer, ConsentComposer, DietComposer, EquipmentComposer, FocusComposer,
  HealthComposer, PaceComposer, PhysicalComposer, RhythmComposer,
} from "./Composers";

/** How long Orbit "types" before a new question appears. */
const TYPING_MS = 750;

function OrbitSays({ step, values, isUpdateMode, current }: {
  step: CanonicalStep; values: OnboardingFormValues; isUpdateMode: boolean; current: boolean;
}) {
  const { lines, mood } = orbitLines(step, values, { isUpdateMode });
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

/** The conversation so far: every answered question, then Orbit's current one. */
export function OnboardingThread({ currentStep, values, health, isUpdateMode, typing, onJump }: {
  currentStep: CanonicalStep;
  values: OnboardingFormValues;
  health: HealthCondition[];
  isUpdateMode: boolean;
  typing: boolean;
  onJump: (step: CanonicalStep) => void;
}) {
  const steps = getVisibleSteps(values, isUpdateMode);
  const idx = steps.indexOf(currentStep);
  const past = idx > 0 ? steps.slice(0, idx) : [];

  return (
    <div className="obc-thread" role="log" aria-live="polite" aria-label="Setup chat with Orbit">
      {past.map((step) => {
        const summary = answerSummary(step, values, health);
        return (
          <div key={step} className="obc-turn">
            <OrbitSays step={step} values={values} isUpdateMode={isUpdateMode} current={false} />
            <button type="button" className="obc-me press" aria-label={`Change your answer: ${summary}`} onClick={() => onJump(step)}>
              <span className="obc-me-text">{summary}</span>
              <Pencil className="obc-me-edit" aria-hidden="true" />
            </button>
          </div>
        );
      })}
      {typing ? (
        <div className="obc-row obc-row--current">
          <span className="obc-avatar" aria-hidden="true"><OrbitMark size={40} mood="thinking" /></span>
          <div className="obc-bubble obc-typing" aria-label="Orbit is typing"><i /><i /><i /></div>
        </div>
      ) : (
        <OrbitSays key={currentStep} step={currentStep} values={values} isUpdateMode={isUpdateMode} current />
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
  const firstRef = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);

  // Orbit "types" for a moment before each new question (not on first load).
  useEffect(() => {
    if (firstRef.current) { firstRef.current = false; return; }
    if (prefersReducedMotion()) return;
    setTyping(true);
    const t = window.setTimeout(() => setTyping(false), TYPING_MS);
    return () => window.clearTimeout(t);
  }, [currentStep]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [currentStep, typing]);

  const base = { values, update, onAnswer, isSaving };
  const composer = (() => {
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
      <OnboardingThread currentStep={currentStep} values={values} health={health} isUpdateMode={isUpdateMode} typing={typing} onJump={onJump} />
      <div ref={endRef} className="obc-end" />
      <div className="obc-dock">
        {error && (
          <div role="alert" className="obc-error">{error}</div>
        )}
        {!typing && composer && (
          <div key={currentStep} className="obc-card obc-rise">{composer}</div>
        )}
      </div>
    </div>
  );
}
