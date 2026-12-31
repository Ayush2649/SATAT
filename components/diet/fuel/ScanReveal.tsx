"use client";

import { useEffect, useRef, useState } from "react";
import { revealPace, type RevealStep } from "@/components/diet/fuel/fuelPlan";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import { countUpValue } from "@/lib/countUp";
import { haptic } from "@/lib/ui/haptics";

const ARCS = [["carbs", "#F59E0B"], ["fat", "#E05A47"], ["protein", "#2D6A4F"]] as const;

/** The moment after a scan: each dish is named in turn and pours into the ring. Tap anywhere on it to skip. */
export default function ScanReveal({ steps, onDone }: { steps: RevealStep[]; onDone: () => void }) {
  const [at, setAt] = useState(-1);
  const [kcal, setKcal] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const pace = revealPace(steps.length);
  const last = steps.length - 1;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { done.current(); return; }
    const timers = steps.map((_, i) => setTimeout(() => { setAt(i); haptic(i === last ? "success" : "tap"); }, 250 + i * pace));
    const end = 250 + last * pace + 1000;
    timers.push(setTimeout(() => setLeaving(true), end), setTimeout(() => done.current(), end + 320));
    return () => timers.forEach(clearTimeout);
  }, [steps, pace, last]);

  useEffect(() => {
    if (at < 0) return;
    const from = at ? steps[at - 1].total : 0;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / (pace * 0.9)));
      setKcal(from + countUpValue(steps[at].total - from, t));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [at, steps, pace]);

  const step = steps[Math.max(0, at)];
  let from = 0;
  return (
    <button type="button" className="fu-reveal" data-leaving={leaving} onClick={onDone} aria-label={`Found ${steps.map((s) => s.name).join(", ")}. Show the details`}>
      <span className="fu-reveal-ring" aria-hidden="true">
        <svg viewBox="0 0 104 104">
          <circle cx="52" cy="52" r="46" />
          {ARCS.map(([key, color]) => {
            const len = at < 0 ? 0 : step.arcs[key];
            const offset = -from;
            from += len;
            return <circle key={key} cx="52" cy="52" r="46" pathLength={100} transform="rotate(-90 52 52)" style={{ stroke: color, strokeDasharray: `${len} 200`, strokeDashoffset: offset }} />;
          })}
        </svg>
        <span><b>{kcal.toLocaleString("en-IN")}</b>kcal</span>
        {at === last && <i><OrbitHalo size={84} mood="celebrating" /></i>}
      </span>
      {at >= 0 && <span key={at} className="fu-reveal-dish" aria-hidden="true"><b>{step.name}</b>{step.kcal} kcal</span>}
    </button>
  );
}
