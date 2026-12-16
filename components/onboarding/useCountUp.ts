"use client";

import { useEffect, useState } from "react";
import { countUpValue } from "@/lib/countUp";

/**
 * Counts from 0 up to `target` once, when the value first appears. People who ask
 * for reduced motion, and missing values, get the final number straight away.
 */
export function useCountUp(target: number | null | undefined, durationMs = 900): number | null {
  const [shown, setShown] = useState<number | null>(target ?? null);

  useEffect(() => {
    if (target == null || !Number.isFinite(target)) { setShown(null); return; }
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (still || typeof requestAnimationFrame === "undefined") { setShown(target); return; }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = (now - start) / durationMs;
      setShown(countUpValue(target, progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    setShown(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return shown;
}
