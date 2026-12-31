"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Trophy } from "lucide-react";
import { Orbit3DCore } from "@/components/orbit/Orbit3DCore";
import { useCountUp } from "@/components/onboarding/useCountUp";
import { buttonClass } from "@/components/ui/Button";
import WeekSteps from "@/components/workout/train/WeekSteps";
import { plural } from "@/lib/plural";
import { haptic } from "@/lib/ui/haptics";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { cn } from "@/lib/utils";
import type { FinishSummary } from "@/lib/workouts/finish";
import { chimeFinish } from "@/lib/workouts/restAlert";

const SPARKS = 22;

/** One ring that closes for the workout just finished, with a burst when it does. */
function DoneRing() {
  return (
    <>
      <svg viewBox="0 0 200 200" className="finish-ring" aria-hidden="true">
        <circle cx="100" cy="100" r="92" className="finish-arc" />
        <circle cx="100" cy="100" r="92" pathLength={100} transform="rotate(-90 100 100)" className="finish-arc finish-arc-done" />
      </svg>
      {Array.from({ length: SPARKS }, (_, i) => (
        <i key={i} className="finish-spark" aria-hidden="true" style={{ "--a": `${(360 / SPARKS) * i}deg`, "--d": `${132 + (i % 4) * 14}px` } as React.CSSProperties} />
      ))}
    </>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  const shown = useCountUp(value) ?? value;
  return (
    <div className="finish-stat">
      <dd>{shown.toLocaleString("en-IN")}</dd>
      <dt>{label}</dt>
    </div>
  );
}

/** Shown once, right after today's workout is saved. */
export default function FinishMoment({ summary: f, onClose, onReview }: { summary: FinishSummary; onClose: () => void; onReview: () => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    haptic("success");
    chimeFinish();
  }, []);
  if (!mounted) return null;
  return createPortal(<Dialog f={f} onClose={onClose} onReview={onReview} />, document.body);
}

function Dialog({ f, onClose, onReview }: { f: FinishSummary; onClose: () => void; onReview: () => void }) {
  useDialogFocus(onClose);
  const { done, target } = f.week;
  const week = target && done <= target ? `${done} of ${plural(target, "workout")} this week` : `${plural(done, "workout")} this week`;
  const stats = [
    f.minutes !== null && { value: f.minutes, label: "min" },
    f.sets > 0 && { value: f.sets, label: f.sets === 1 ? "set" : "sets" },
    f.liftedKg > 0 ? { value: f.liftedKg, label: "kg lifted" } : f.reps > 0 && { value: f.reps, label: f.reps === 1 ? "rep" : "reps" },
  ].filter((s): s is { value: number; label: string } => Boolean(s));

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="finish-title" tabIndex={-1} className="finish-screen">
      <div className="finish-body">
        <div className="finish-orbit rise-in">
          <DoneRing />
          <Orbit3DCore size={124} mood="celebrating" />
        </div>
        <div className="rise-in" style={{ "--i": 3 } as React.CSSProperties}>
          <h2 id="finish-title" className="font-serif text-4xl leading-tight">{f.title}, done.</h2>
          <p className="finish-quiet mt-1.5">{week}</p>
        </div>
        {stats.length > 0 && (
          <dl className="finish-stats rise-in" style={{ "--i": 6 } as React.CSSProperties}>
            {stats.map((s) => <Stat key={s.label} {...s} />)}
          </dl>
        )}
        {(f.win || f.note) && (
          <div className="finish-win rise-in" style={{ "--i": 9 } as React.CSSProperties}>
            {f.win ? (
              <>
                <p className="flex items-center justify-between gap-3">
                  <span className="font-semibold min-w-0">{f.win.exercise}</span>
                  {f.win.best && <span className="finish-best"><Trophy aria-hidden="true" />New best</span>}
                </p>
                <p className="finish-quiet mt-0.5">{f.win.text}</p>
              </>
            ) : (
              <p className="finish-quiet">{f.note}</p>
            )}
          </div>
        )}
        {f.week.steps.length > 0 && (
          <div className="rise-in" style={{ "--i": 12 } as React.CSSProperties}><WeekSteps steps={f.week.steps} celebrate /></div>
        )}
      </div>
      <div className="finish-foot rise-in" style={{ "--i": 12 } as React.CSSProperties}>
        {f.next && <p className="finish-quiet text-center mb-3">Next up: {f.next}</p>}
        <button type="button" data-autofocus onClick={onClose} className={cn(buttonClass({ variant: "accent" }), "w-full min-h-14 text-base whitespace-nowrap")}>
          Continue
        </button>
        {/* On a computer the review is already on the page behind this. */}
        <button type="button" onClick={onReview} className="finish-more press lg:hidden">See how it went</button>
      </div>
    </div>
  );
}
