"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { alertRestOver } from "@/lib/workouts/restAlert";
import { REST_STEP_SECONDS, clockText, restLeft } from "@/lib/workouts/timers";

export interface Rest {
  endsAt: number;
  /** Seconds the rest started with, for the bar that runs down. */
  total: number;
  /** The set that started it; unticking that set ends it. */
  setId: string | null;
}

/** "Rest over" stays up this long before the bar goes back to normal. */
const OVER_MS = 6000;

/**
 * Always on screen while a workout is open: how far along it is, how long it
 * has taken, the rest that is running, and Finish.
 */
export default function WorkoutBar({
  done, total, startedAt, rest, next, finishLabel, saving, hidden = false, onRestChange, onFinish,
}: {
  done: number;
  total: number;
  startedAt: number | null;
  rest: Rest | null;
  /** "Bench Press, set 3" */
  next: string | null;
  finishLabel: string;
  saving: boolean;
  /** Phones have their own workout screen; the bar still counts the rest and rings there. */
  hidden?: boolean;
  onRestChange: (rest: Rest | null) => void;
  onFinish: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const ticking = startedAt !== null || rest !== null;
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 500);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [ticking, rest]);

  const left = rest ? restLeft(rest.endsAt, now) : 0;
  const over = rest !== null && left === 0;

  // Rings once per rest. A rest that ended long ago (the app was closed) stays quiet.
  const rung = useRef<number | null>(null);
  const latest = useRef({ next, onRestChange });
  latest.current = { next, onRestChange };
  useEffect(() => {
    if (!rest || !over) return;
    if (rung.current !== rest.endsAt) {
      rung.current = rest.endsAt;
      if (Date.now() - rest.endsAt < 5000) alertRestOver(latest.current.next);
    }
    const timer = setTimeout(() => latest.current.onRestChange(null), OVER_MS);
    return () => clearTimeout(timer);
  }, [rest, over]);

  // Pop-up messages move up so they never cover the bar.
  const height = hidden ? "0px" : rest ? "8.25rem" : "4.5rem";
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--floating-bar", height);
    return () => { root.style.removeProperty("--floating-bar"); };
  }, [height]);

  if (!mounted) return null;
  const change = (by: number) => {
    if (!rest) return;
    const endsAt = Math.max(Date.now(), rest.endsAt) + by * 1000;
    onRestChange(endsAt <= Date.now() ? null : { ...rest, endsAt, total: Math.max(rest.total, restLeft(endsAt, Date.now())) });
  };

  return createPortal(
    <div className="workout-bar" hidden={hidden} role="region" aria-label="Workout progress">
      <div className="workout-bar-card">
        {rest && (
          <div className="rest-panel">
            <div className="flex items-center gap-1.5">
              <p className="min-w-0 flex-1 leading-tight">
                <span className="block text-lg font-bold tabular-nums text-white">{over ? "Rest over" : clockText(left * 1000)}</span>
                <span className="block text-xs text-stone-300 truncate">{next ? `Next: ${next}` : "Rest"}</span>
              </p>
              {!over && (
                <button type="button" onClick={() => change(-REST_STEP_SECONDS)} aria-label="15 seconds less rest" className="rest-button press">−15</button>
              )}
              <button type="button" onClick={() => change(REST_STEP_SECONDS)} aria-label="15 seconds more rest" className="rest-button press">+15</button>
              <button type="button" onClick={() => onRestChange(null)} className="rest-button press">{over ? "OK" : "Skip"}</button>
            </div>
            <div className="rest-track" aria-hidden="true">
              <span style={{ transform: `scaleX(${Math.min(1, left / Math.max(1, rest.total))})` }} />
            </div>
            <span className="sr-only" role="status">{over ? "Rest over" : "Rest started"}</span>
          </div>
        )}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2 text-xs text-stone-300 tabular-nums whitespace-nowrap">
              <span>{total > 0 ? <><strong className="text-sm text-white">{done}</strong> of {total} sets</> : "Cardio only"}</span>
              {startedAt !== null && <span aria-label="Workout time">{clockText(now - startedAt)}</span>}
            </div>
            <div className="workout-track" aria-hidden="true">
              <span style={{ transform: `scaleX(${total > 0 ? done / total : 0})` }} />
            </div>
          </div>
          <button
            type="button"
            onClick={onFinish}
            disabled={saving}
            className={cn(
              "press min-h-11 px-4 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60",
            )}
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
            {saving ? "Saving..." : finishLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
