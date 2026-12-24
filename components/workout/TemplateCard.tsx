"use client";

import { useId, useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { cardClass } from "@/components/ui/Card";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { mainMuscle } from "@/lib/workouts/exerciseSearch";
import { DEFAULT_HOLD_SECONDS, isTimedExercise, setSeconds } from "@/lib/workouts/sets";
import { getTemplateCoverPhoto, inferWorkoutSplitMeta } from "@/lib/workouts/workoutMeta";
import type { WorkoutTemplate } from "@/types";

/** One workout to choose from: plan, ready-made or saved by the user. */
export default function TemplateCard({ template: tpl, isNext, onStart, onDelete }: {
  template: WorkoutTemplate;
  /** The plan's next workout. */
  isNext?: boolean;
  onStart: () => void;
  onDelete?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const meta = inferWorkoutSplitMeta({ name: tpl.name, exercises: tpl.exercises as any });
  const sets = tpl.exercises.reduce((n, ex) => n + ex.defaultSets, 0);
  return (
    <div className={cn(cardClass({ size: "md" }), "p-3.5")}>
      <div className="flex items-center gap-3">
        <img src={getTemplateCoverPhoto(tpl.name, meta.category)} alt="" loading="lazy" className="w-16 h-16 rounded-2xl object-cover shrink-0" />
        <div className="min-w-0 flex-1">
          {isNext && <p className="template-next">Next in your plan</p>}
          <h3 className="font-serif text-lg text-[#1C1917] leading-snug line-clamp-2">{tpl.name}</h3>
          <p className="text-xs text-[#6B645A] mt-0.5">{plural(tpl.exercises.length, "exercise")}, {plural(sets, "set")}</p>
        </div>
        <button
          type="button"
          onClick={onStart}
          aria-label={`Start ${tpl.name}`}
          className={cn(buttonClass({ variant: isNext ? "accent" : "soft" }), "px-4 whitespace-nowrap shrink-0")}
        >
          Start
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 -mb-1.5 mt-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${open ? "Hide" : "Show"} exercises in ${tpl.name}`}
          onClick={() => setOpen(!open)}
          className="press min-h-11 pr-3 inline-flex items-center gap-1 text-xs font-semibold text-[#57534E] whitespace-nowrap cursor-pointer"
        >
          {open ? "Hide exercises" : "See exercises"}
          <ChevronDown className={cn("w-4 h-4 transition-transform duration-300", open && "rotate-180")} aria-hidden="true" />
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete template ${tpl.name}`}
            className="press min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {open && (
        <ol id={listId} className="bg-[#F6F3EC] rounded-2xl px-3.5 py-1.5 mt-1.5 animate-slide-down">
          {tpl.exercises.map((ex, i) => (
            <li key={ex.id || i} className="template-row flex items-center justify-between gap-3 py-2.5 text-xs">
              <span className="min-w-0">
                <span className="block font-semibold text-[#1C1917]">{ex.name}</span>
                {mainMuscle(ex.name) && <span className="block text-[#6B645A]">{mainMuscle(ex.name)}</span>}
              </span>
              <span className="shrink-0 font-medium text-[#1C1917] whitespace-nowrap">
                {ex.defaultSets} × {isTimedExercise({ name: ex.name }) ? `${setSeconds({ reps: ex.defaultReps }) || DEFAULT_HOLD_SECONDS} sec` : ex.defaultReps}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
