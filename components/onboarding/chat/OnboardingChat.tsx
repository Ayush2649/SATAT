"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { CanonicalStep } from "@/lib/onboarding/constants";
import type { HealthCondition } from "@/lib/onboarding/validation";
import { OrbitMark } from "@/components/orbit/OrbitMark";
import { answerSummary, orbitLines, ratingLines, ratingSummary, revealPause, sourceLines, sourceSummary } from "@/lib/onboarding/chatScript";
import type { OnboardingFormValues } from "../types";
import { getVisibleSteps } from "../fieldRules";
import {
  ActivityComposer, ConsentComposer, DietComposer, EquipmentComposer, FocusComposer,
  HealthComposer, PaceComposer, PhysicalComposer, RatingComposer, RhythmComposer, SourceComposer,
} from "./Composers";

type FollowUp = "source" | "rating";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const linesFor = (step: CanonicalStep | FollowUp, values: OnboardingFormValues, isUpdateMode: boolean) =>
  step === "source" ? sourceLines() : step === "rating" ? ratingLines() : orbitLines(step, values, { isUpdateMode });

const TypingDots = () => <div className="obc-bubble obc-typing" aria-label="Orbit is typing"><i /><i /><i /></div>;

function OrbitSays({ step, values, isUpdateMode, current, count = Infinity, pending = false }: {
  step: CanonicalStep | FollowUp; values: OnboardingFormValues; isUpdateMode: boolean; current: boolean;
  /** How many of Orbit's lines have been said so far (the rest are still being "typed"). */
  count?: number;
  /** Show typing dots after the lines said so far. */
  pending?: boolean;
}) {
  const { lines: all, mood } = linesFor(step, values, isUpdateMode);
  const lines = all.slice(0, count);
  // Revealed one at a time, each bubble animates as it arrives; shown all at once, they cascade.
  const stagger = count === Infinity;
  return (
    <div className={`obc-row${current ? " obc-row--current" : ""}`}>
      <span className="obc-avatar" aria-hidden="true">
        <OrbitMark size={current ? 40 : 30} mood={current ? mood : "idle"} animated={current} />
      </span>
      <div className="obc-col">
        <span className="sr-only">Orbit:</span>
        {lines.map((l, i) => (
          <p key={i} className={`obc-bubble${current ? " obc-in" : ""}`} style={current && stagger ? ({ ["--d" as string]: `${i * 260}ms` } as React.CSSProperties) : undefined}>
            {l}
          </p>
        ))}
        {pending && <TypingDots />}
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
export function OnboardingThread({ currentStep, values, health, isUpdateMode, typing, onJump, askingSource = false, askingRating = false, revealed }: {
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
  /** How many of Orbit's current lines are out. Defaults to none while typing, all otherwise. */
  revealed?: number;
}) {
  const count = revealed ?? (typing ? 0 : Infinity);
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
      {count === 0 ? (
        // Before speaking, Orbit looks up at your answer and gives a small nod.
        <div className="obc-row obc-row--current">
          <span className="obc-avatar obc-avatar--react" aria-hidden="true"><OrbitMark size={40} mood="listening" /></span>
          <TypingDots />
        </div>
      ) : (
        <OrbitSays key={asking ?? currentStep} step={asking ?? currentStep} values={values} isUpdateMode={isUpdateMode} current
          count={count} pending={typing} />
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
  // A step's answer, held while Orbit asks that step's follow-up; both are saved together.
  const [pending, setPending] = useState<{ step: CanonicalStep; overrides: Partial<OnboardingFormValues> } | null>(null);
  const followUp = followUpFor(currentStep, isUpdateMode);
  const asking: FollowUp | null = followUp && pending?.step === currentStep ? followUp : null;
  const firstRef = useRef(true);
  const chatRef = useRef<HTMLDivElement>(null);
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

  // Orbit's lines for the question on screen. All of them show on first load and under Reduce
  // Motion; otherwise each new question arrives one line at a time, paced to the line's length.
  const currentLines = linesFor(asking ?? currentStep, values, isUpdateMode).lines;
  const linesRef = useRef(currentLines);
  linesRef.current = currentLines;
  const [revealed, setRevealed] = useState(Infinity);
  const typing = revealed < currentLines.length;

  useEffect(() => {
    if (firstRef.current) { firstRef.current = false; return; }
    if (prefersReducedMotion()) { setRevealed(Infinity); return; }
    const lines = linesRef.current;
    setRevealed(0);
    let at = 0;
    const timers = lines.map((line, i) => {
      at += revealPause(i, line);
      return window.setTimeout(() => setRevealed(i + 1 === lines.length ? Infinity : i + 1), at);
    });
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [currentStep, asking]);

  // Your answer glides from the control you tapped into its coral bubble in the chat.
  const flyFrom = useRef<{ rect: DOMRect; at: number } | null>(null);
  const recordTap = (e: React.PointerEvent) => {
    const el = (e.target as Element | null)?.closest?.("button, [role=checkbox]");
    if (el) flyFrom.current = { rect: el.getBoundingClientRect(), at: performance.now() };
  };
  useIsoLayoutEffect(() => {
    const recent = flyFrom.current && performance.now() - flyFrom.current.at < 2500 ? flyFrom.current.rect : null;
    flyFrom.current = null;
    const from = recent;
    if (!from || prefersReducedMotion()) return;
    const bubbles = chatRef.current?.querySelectorAll<HTMLElement>(".obc-thread .obc-me");
    const el = bubbles?.[bubbles.length - 1];
    if (!el || typeof el.animate !== "function") return;
    const to = el.getBoundingClientRect();
    if (!to.width || !to.height) return;
    el.style.transformOrigin = "top left";
    el.animate(
      [
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0.75 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 460, easing: "cubic-bezier(.2, .8, .2, 1)" }
    );
    // The words fade in as it lands, so they never look squashed mid-flight.
    el.querySelector(".obc-me-text")?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: 460 });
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
  }, [currentStep, typing, asking, dockHeight, revealed]);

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
    <div ref={chatRef} className="obc-chat">
      <OnboardingThread currentStep={currentStep} values={values} health={health} isUpdateMode={isUpdateMode} typing={typing} onJump={jump}
        askingSource={asking === "source"} askingRating={asking === "rating"} revealed={revealed} />
      <div ref={endRef} className="obc-end" />
      <div ref={dockRef} className="obc-dock" onPointerDownCapture={recordTap}>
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
