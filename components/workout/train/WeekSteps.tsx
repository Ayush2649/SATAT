import React from "react";
import { Check } from "lucide-react";
import type { WeekStep } from "@/lib/workouts/week";

const SAY = { done: "done", today: "today", ahead: "still to come" } as const;

/** One round step for each workout planned this week. On Train and on the finish screen. */
export default function WeekSteps({ steps, celebrate = false }: { steps: WeekStep[]; celebrate?: boolean }) {
  const lastDone = steps.map((s) => s.state).lastIndexOf("done");
  return (
    <ol className="tr-steps" data-many={steps.length > 5}>
      {steps.map((step, i) => (
        <li key={i} data-state={step.state} data-new={celebrate && i === lastDone ? true : undefined}>
          <i aria-hidden="true">{step.state === "done" && <Check />}</i>
          <span>{step.label}</span>
          <span className="sr-only">{SAY[step.state]}</span>
        </li>
      ))}
    </ol>
  );
}
