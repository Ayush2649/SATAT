"use client";

import React from "react";
import Link from "next/link";
import { AlertCircle, Bookmark, Check, Clock, Droplet, Dumbbell, Footprints, NotebookPen, SquareCheckBig, Utensils } from "lucide-react";
import MacroPills from "@/components/diet/fuel/MacroPills";
import { plateDish } from "@/components/diet/fuel/fuelPlan";
import MealPhoto from "@/components/diet/MealPhoto";
import type { GotCard } from "@/lib/orbit/gotCards";

const ICONS = { meal: Utensils, workout: Dumbbell, task: SquareCheckBig, water: Droplet, steps: Footprints, note: NotebookPen, memory: Bookmark, promise: Clock };

/** What Orbit just saved, one card for each thing. Tapping one opens the page it went to. */
export default function OrbitGot({ cards }: { cards: GotCard[] }) {
  if (!cards.length) return null;
  return (
    <ul className="ob-got" aria-label="What Orbit saved">
      {cards.map((c, i) => {
        const Icon = ICONS[c.kind];
        return (
          <li key={i} style={{ "--i": i } as React.CSSProperties} data-ok={c.ok}>
            <Link href={c.href} className="press press-soft">
              {c.kind === "meal" && c.macros
                ? <MealPhoto name={plateDish(c.title)} className="ob-thumb" />
                : <span className={`ob-thumb ob-${c.kind}`}><Icon aria-hidden="true" /></span>}
              <span className="ob-what"><b>{c.title}</b><small>{c.detail}</small></span>
              {c.ok ? <i><Check aria-label="Saved" /></i> : <i><AlertCircle aria-label="Not saved" /></i>}
              {c.macros && <MacroPills macros={c.macros} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
