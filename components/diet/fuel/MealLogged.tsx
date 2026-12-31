"use client";

import { useEffect, useState } from "react";
import MealPhoto from "@/components/diet/MealPhoto";
import { mealReward } from "@/components/diet/fuel/fuelPlan";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import Sheet from "@/components/ui/Sheet";
import { countUpValue } from "@/lib/countUp";
import type { MealEntry } from "@/types";

const COUNT_MS = 900;
const SPARKS = 16;

/** The reward for logging a meal: the plate lands in the Eat ring, the ring grows, the numbers count up. */
export default function MealLogged({ logged, meals, proteinGoal, onClose }: { logged: MealEntry[]; meals: MealEntry[]; proteinGoal: number | null; onClose: () => void }) {
  const r = mealReward({ logged, meals, proteinGoal });
  const [grown, setGrown] = useState(false);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setGrown(true); setProgress(1); return; }
    const timer = setTimeout(() => setGrown(true), 450);
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start - 300) / COUNT_MS));
      setProgress(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { clearTimeout(timer); cancelAnimationFrame(frame); };
  }, []);

  const fill = (grown ? r.after : r.before) / r.total;
  const stats = [[r.macros.calories, "", "kcal"], [r.macros.proteinG, " g", "protein"], [r.macros.carbsG, " g", "carbs"], [r.macros.fatG, " g", "fat"]] as const;
  return (
    <Sheet title={r.title} hideHeader onClose={onClose} className="fu" bodyClassName="fu-win">
      <div className="fu-win-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" />
          <circle cx="50" cy="50" r="46" pathLength={100} transform="rotate(-90 50 50)" style={{ strokeDashoffset: 100 - fill * 100, opacity: fill > 0 ? 1 : 0 }} />
        </svg>
        {Array.from({ length: SPARKS }, (_, i) => <i key={i} aria-hidden="true" style={{ "--a": `${(360 / SPARKS) * i}deg`, "--d": `${132 + (i % 3) * 16}px` } as React.CSSProperties} />)}
        <MealPhoto name={logged[0].name} storedUrl={logged[0].photoUrl} className="fu-plate" iconClassName="w-12 h-12" />
        <span><OrbitHalo size={96} mood="celebrating" aria-hidden="true" /></span>
      </div>
      <h2>{r.title}</h2>
      <p className="fu-mut">{r.after} of {r.total} meals today</p>
      <dl>
        {stats.map(([value, unit, name]) => (
          <div key={name}><dt>{name}</dt><dd><span className="sr-only">{value}{unit}</span><span aria-hidden="true">{countUpValue(value, progress)}{unit}</span></dd></div>
        ))}
      </dl>
      {r.note && <p>{r.note.strong && <b>{r.note.strong} </b>}{r.note.rest}</p>}
      <button type="button" data-autofocus className="fu-scan-btn press" onClick={onClose}>Continue</button>
    </Sheet>
  );
}
