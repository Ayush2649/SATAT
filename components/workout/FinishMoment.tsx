"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Orbit3DCore } from "@/components/orbit/Orbit3DCore";
import { useCountUp } from "@/components/onboarding/useCountUp";
import { buttonClass } from "@/components/ui/Button";
import { plural } from "@/lib/plural";
import { haptic } from "@/lib/ui/haptics";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { cn } from "@/lib/utils";
import type { FinishSummary } from "@/lib/workouts/finish";
import { chimeFinish } from "@/lib/workouts/restAlert";

const R = 92;
const LENGTH = 2 * Math.PI * R;

/** One arc for each workout planned this week; the one just finished draws itself. */
function WeekRing({ done, target }: { done: number; target: number | null }) {
  const parts = target ?? 1;
  const filled = Math.min(done, parts);
  const gap = parts > 1 ? 18 : 0;
  const arc = LENGTH / parts - gap;
  return (
    <svg viewBox="0 0 200 200" className="finish-ring" aria-hidden="true">
      {Array.from({ length: parts }, (_, i) => (
        <g key={i} transform={`rotate(${-90 + (360 / parts) * i + (gap / 2 / LENGTH) * 360} 100 100)`}>
          <circle cx="100" cy="100" r={R} className="finish-arc" strokeDasharray={`${arc} ${LENGTH}`} />
          {i < filled && (
            <circle
              cx="100" cy="100" r={R}
              className="finish-arc finish-arc-done"
              data-new={i === filled - 1 || undefined}
              style={{ "--arc": arc } as React.CSSProperties}
              strokeDasharray={`${arc} ${LENGTH}`}
            />
          )}
        </g>
      ))}
    </svg>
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
export default function FinishMoment({ summary: f, onClose }: { summary: FinishSummary; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    haptic("success");
    chimeFinish();
  }, []);
  if (!mounted) return null;
  return createPortal(<Dialog f={f} onClose={onClose} />, document.body);
}

function Dialog({ f, onClose }: { f: FinishSummary; onClose: () => void }) {
  useDialogFocus(onClose);
  const { done, target } = f.week;
  const week = target && done <= target ? `${done} of ${plural(target, "workout")} this week` : `${plural(done, "workout")} this week`;
  const stats = [
    f.minutes !== null && { value: f.minutes, label: "min" },
    f.sets > 0 && { value: f.sets, label: f.sets === 1 ? "set" : "sets" },
    f.liftedKg > 0 && { value: f.liftedKg, label: "kg lifted" },
  ].filter((s): s is { value: number; label: string } => Boolean(s));

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="finish-title" tabIndex={-1} className="finish-screen">
      <div className="finish-body">
        <div className="finish-orbit rise-in">
          <WeekRing done={done} target={target} />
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
                  {f.win.best && <span className="finish-best">Best yet</span>}
                </p>
                <p className="finish-quiet mt-0.5">{f.win.text}</p>
              </>
            ) : (
              <p className="finish-quiet">{f.note}</p>
            )}
          </div>
        )}
      </div>
      <div className="finish-foot rise-in" style={{ "--i": 12 } as React.CSSProperties}>
        {f.next && <p className="finish-quiet text-center mb-3">Next up: {f.next}</p>}
        <button type="button" data-autofocus onClick={onClose} className={cn(buttonClass({ variant: "accent" }), "w-full min-h-12 whitespace-nowrap")}>
          See how it went
        </button>
      </div>
    </div>
  );
}
