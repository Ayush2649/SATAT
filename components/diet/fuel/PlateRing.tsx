"use client";

import { useEffect, useRef, useState } from "react";
import MacroDonutBreakdown from "@/components/diet/MacroDonutBreakdown";
import { countUpValue } from "@/lib/countUp";
import type { Nutrition } from "@/lib/nutrition/scan-review";

const ROLL_MS = 480;
type Shown = Pick<Nutrition, "calories" | "proteinG" | "carbsG" | "fatG">;

/** The plate's total in the app's own ring. Change a portion and the ring and numbers roll to the new total. */
export default function PlateRing({ calories, proteinG, carbsG, fatG }: Shown) {
  const [shown, setShown] = useState<Shown>({ calories, proteinG, carbsG, fatG });
  const [change, setChange] = useState<{ n: number; kcal: number } | null>(null);
  const shownRef = useRef(shown);
  const target = useRef(calories);

  useEffect(() => {
    const to = { calories, proteinG, carbsG, fatG };
    const from = shownRef.current;
    const show = (next: Shown) => { shownRef.current = next; setShown(next); };
    const kcal = calories - target.current;
    target.current = calories;
    if (kcal) setChange((c) => ({ n: (c?.n ?? 0) + 1, kcal }));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { show(to); return; }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ROLL_MS));
      const roll = (key: keyof Shown) => from[key] + countUpValue(to[key] - from[key], t);
      show(t < 1 ? { calories: roll("calories"), proteinG: roll("proteinG"), carbsG: roll("carbsG"), fatG: roll("fatG") } : to);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [calories, proteinG, carbsG, fatG]);

  return (
    <div className="fu-total">
      <MacroDonutBreakdown variant="dark" calories={shown.calories} carbs={shown.carbsG} fat={shown.fatG} protein={shown.proteinG} />
      {change && <span key={change.n} aria-hidden="true">{change.kcal > 0 ? "+" : "−"}{Math.abs(change.kcal)} kcal</span>}
    </div>
  );
}
