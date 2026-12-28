"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Minus, Pencil, Plus, Target, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/ui/haptics";
import { cardClass } from "@/components/ui/Card";
import { buttonClass } from "@/components/ui/Button";
import { ExerciseThumb } from "@/components/workout/ExerciseGuide";
import { AskOrbit } from "@/components/workout/OrbitHint";
import { DoneTick, NumberField, SetNumber } from "@/components/workout/SetControls";
import { isExerciseDone, stepAmount, stepSizes } from "@/lib/workouts/activeWorkout";
import { REPS_MAX, WEIGHT_MAX_KG, clampReps, clampWeight } from "@/lib/workouts/logging";
import type { ExerciseAdvice } from "@/lib/workouts/adaptWorkout";
import { goalFor } from "@/lib/workouts/progress";
import { formatSet, lastTimeText, setColumns, setSeconds } from "@/lib/workouts/sets";
import { mainMuscle } from "@/lib/workouts/exerciseSearch";
import { plural } from "@/lib/plural";
import type { ExerciseLog, SetLog } from "@/types";

/** How long a finished exercise stays open, so its last tick is seen. */
const FOLD_AFTER_MS = 900;

export interface ExerciseCardProps {
  exercise: ExerciseLog;
  /** The sets done last time, if ever. */
  lastSets?: SetLog[];
  /** What the last workouts mean for today. Left out while a saved workout is edited. */
  advice?: ExerciseAdvice | null;
  /** A light weight to try, for an exercise never done before. */
  firstWeight?: { kg: number; each: boolean } | null;
  /** The set to do now, when it is in this exercise. */
  activeSetId: string | null;
  /** Finished exercises fold away. Off while a saved workout is being edited. */
  autoFold: boolean;
  onChangeSet: (setId: string, updates: Partial<SetLog>) => void;
  onToggleSet: (set: SetLog) => void;
  onAddSet: () => void;
  onRemoveSet: (setId: string) => void;
  onAddWeight: () => void;
  onRename: () => void;
  /** Changes to a harder version the user is ready for. */
  onStepUp?: (name: string) => void;
  onRemove: () => void;
}

export default function ExerciseCard({
  exercise: ex, lastSets, advice, firstWeight, activeSetId, autoFold, onChangeSet, onToggleSet, onAddSet, onRemoveSet, onAddWeight, onRename, onStepUp, onRemove,
}: ExerciseCardProps) {
  const done = isExerciseDone(ex);
  const [folded, setFolded] = useState(autoFold && done);
  const [removing, setRemoving] = useState(false);
  // The set the user tapped into; its − and + show instead of the next set's.
  const [pickedSetId, setPickedSetId] = useState<string | null>(null);

  const wasDone = useRef(done);
  useEffect(() => {
    const justDone = done && !wasDone.current;
    wasDone.current = done;
    if (!done) { setFolded(false); return; }
    if (!justDone || !autoFold) return;
    const timer = setTimeout(() => setFolded(true), FOLD_AFTER_MS);
    return () => clearTimeout(timer);
  }, [done, autoFold]);
  useEffect(() => { if (ex.sets.length < 2) setRemoving(false); }, [ex.sets.length]);

  const cols = setColumns(ex);
  const steps = stepSizes(ex);
  const timed = cols.amount === "seconds";
  const last = lastSets?.length ? { name: ex.name, type: ex.type, sets: lastSets } : null;
  const lastText = last ? lastTimeText(last) : "";
  const goal = advice ? advice.goal : last ? goalFor(last) : null;
  const started = ex.sets.some((s) => s.completed);
  const stepUp = !started && onStepUp ? advice?.stepUp ?? null : null;
  const tryFirst = !last && firstWeight && cols.weight ? `${firstWeight.kg} kg${firstWeight.each ? " in each hand" : ""}` : null;
  // Only beside the exercise being done, so a first workout is not full of the same offer.
  const offerOrbit = Boolean(advice) && !last && activeSetId !== null;
  const steppedSetId = pickedSetId ?? activeSetId;
  const grid = cols.weight
    ? "grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_2.75rem] gap-2 min-[360px]:gap-2.5 items-center"
    : "grid grid-cols-[1.5rem_minmax(0,1fr)_2.75rem] gap-2 min-[360px]:gap-2.5 items-center";

  // Typed seconds show as they are; only old holds need reading out of the reps field.
  const amountOf = (set: SetLog) => (timed ? set.durationSeconds ?? setSeconds(set) : set.reps || 0);
  const setAmount = (set: SetLog, value: number) => onChangeSet(set.id, timed ? { reps: value, durationSeconds: value } : { reps: value });

  return (
    <div role="group" aria-label={ex.name} data-exercise={ex.id} className={cn(cardClass({ size: "md" }), "exercise-card p-3.5 lg:p-5")}>
      <div className="flex items-center gap-3">
        <ExerciseThumb name={ex.name} />
        {folded ? (
          <div className="min-w-0 flex-1">
            <h3 className="font-sans font-semibold text-sm text-[#1C1917] truncate">{ex.name}</h3>
            <p className="text-xs text-[#6B645A] truncate">{plural(ex.sets.length, "set")} · {lastTimeText(ex)}</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={onRename}
            aria-label={`Edit name of ${ex.name}`}
            className="press press-soft min-w-0 flex-1 min-h-11 flex flex-col justify-center text-left cursor-pointer"
          >
            <span className="flex items-center gap-1.5 max-w-full">
              <span role="heading" aria-level={3} className="font-sans font-semibold text-sm text-[#1C1917] truncate">{ex.name}</span>
              <Pencil className="w-3 h-3 shrink-0 text-[#6B645A]" aria-hidden="true" />
            </span>
            {mainMuscle(ex.name) && <span className="block max-w-full text-xs text-[#6B645A] truncate">{mainMuscle(ex.name)}</span>}
          </button>
        )}
        {done && autoFold ? (
          <button
            type="button"
            aria-expanded={!folded}
            aria-label={folded ? `Show ${ex.name}, finished` : `Hide ${ex.name}`}
            onClick={() => setFolded(!folded)}
            className="press min-h-11 min-w-11 -mr-1.5 inline-flex items-center justify-center gap-1.5 text-[#6B645A] cursor-pointer"
          >
            <span className="fold-done" aria-hidden="true">
              <svg viewBox="0 0 16 16"><path d="M4.5 8.4l2.3 2.3 4.7-5" /></svg>
            </span>
            <ChevronDown className={cn("w-4 h-4 transition-transform duration-300", !folded && "rotate-180")} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${ex.name}`}
            className="press min-h-11 min-w-11 -mr-1.5 flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="fold" data-folded={folded}>
        <div>
          {(goal || lastText || advice?.why || tryFirst) && (
            <div className="mt-2.5 text-xs leading-relaxed tabular-nums">
              {goal && (
                <p className="font-semibold text-[#1C1917] flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 shrink-0 text-[#2D6A4F]" aria-hidden="true" /> Target {goal}
                </p>
              )}
              {tryFirst && (
                <p className="font-semibold text-[#1C1917] flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 shrink-0 text-[#2D6A4F]" aria-hidden="true" /> Try {tryFirst} first
                </p>
              )}
              {advice?.why && <p className="text-[#57534E]">{advice.why}</p>}
              {tryFirst && <p className="text-[#6B645A]">Too easy or too hard? Change it after the first set.</p>}
              {lastText && <p className="text-[#6B645A]">Last time: {lastText}</p>}
              {stepUp && (
                <button type="button" onClick={() => onStepUp!(stepUp)} className={cn(buttonClass({ variant: "soft" }), "mt-2 whitespace-nowrap")}>
                  Try {stepUp}
                </button>
              )}
            </div>
          )}
          {offerOrbit && (
            <AskOrbit question={`I have never done ${ex.name}. How do I do it safely, and what should I start with?`} className="mt-2.5">
              New to this? Ask Orbit
            </AskOrbit>
          )}

          <div aria-hidden="true" className={cn(grid, "text-xs font-medium text-[#6B645A] text-center mt-3 mb-1")}>
            <span>Set</span>
            {cols.weight && <span>kg</span>}
            <span>{cols.amount}</span>
            <span />
          </div>

          <div className="space-y-1.5">
            {ex.sets.map((set, i) => {
              const n = i + 1;
              const weighted = cols.weight && set.unit !== "bodyweight";
              const stepped = !removing && steppedSetId === set.id && cols.amount !== "distance";
              return (
                <div
                  key={set.id}
                  className="set-row"
                  data-active={activeSetId === set.id}
                  // Only a number box picks a set; ticking one moves on to the next.
                  onFocus={(e) => { if (e.target instanceof HTMLInputElement) setPickedSetId(set.id); }}
                >
                  <div className={grid}>
                    <div className="flex justify-center">
                      <SetNumber n={n} removing={removing} label={`Remove set ${n} of ${ex.name}`} onRemove={() => onRemoveSet(set.id)} />
                    </div>
                    {cols.weight && (weighted ? (
                      <NumberField
                        decimal
                        max={WEIGHT_MAX_KG}
                        label={`Set ${n} weight in kg`}
                        value={set.weight || 0}
                        onChange={(raw) => onChangeSet(set.id, { weight: clampWeight(raw) })}
                      />
                    ) : (
                      <span className="h-11 flex items-center justify-center text-xs text-[#6B645A]">Bodyweight</span>
                    ))}
                    {cols.amount === "distance" ? (
                      <span className="h-11 flex items-center justify-center text-sm text-[#1C1917] tabular-nums">{formatSet(set, ex)}</span>
                    ) : (
                      <NumberField
                        max={REPS_MAX}
                        label={`Set ${n} ${timed ? "seconds held" : "reps"}`}
                        value={amountOf(set)}
                        onChange={(raw) => setAmount(set, clampReps(raw))}
                      />
                    )}
                    <DoneTick
                      done={Boolean(set.completed)}
                      label={`Mark set ${n} done`}
                      onToggle={() => { setPickedSetId(null); onToggleSet(set); }}
                    />
                  </div>
                  {stepped && (
                    <div className={cn(grid, "step-row pt-1.5")}>
                      <span />
                      {cols.weight && (weighted ? (
                        <Stepper
                          what="kg"
                          step={steps.weight}
                          onStep={(by) => onChangeSet(set.id, { weight: stepAmount(set.weight || 0, by, WEIGHT_MAX_KG) })}
                        />
                      ) : <span />)}
                      <Stepper
                        what={timed ? "seconds" : "reps"}
                        step={steps.amount}
                        onStep={(by) => setAmount(set, stepAmount(amountOf(set), by, REPS_MAX))}
                      />
                      <span />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-1 gap-y-1 mt-3">
            <button type="button" onClick={onAddSet} className={cn(buttonClass({ variant: "soft" }), "flex-1 lg:flex-none gap-1")}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add set
            </button>
            {!cols.weight && cols.amount === "reps" && ex.sets.length > 0 && (
              <button type="button" onClick={onAddWeight} className={QUIET}>Add weight</button>
            )}
            {ex.sets.length > 1 && (
              <button type="button" aria-pressed={removing} onClick={() => setRemoving(!removing)} className={QUIET}>
                {removing ? "Stop removing" : "Remove a set"}
              </button>
            )}
            {done && autoFold && <button type="button" onClick={onRemove} className={QUIET}>Remove exercise</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

const QUIET = "press min-h-11 px-3 rounded-full text-xs font-medium text-[#6B645A] hover:text-[#1C1917] whitespace-nowrap cursor-pointer";

function Stepper({ what, step, onStep }: { what: string; step: number; onStep: (by: number) => void }) {
  const press = (by: number) => { haptic("tap"); onStep(by); };
  const amount = `${step} ${step === 1 ? what.replace(/s$/, "") : what}`;
  return (
    <span className="grid grid-cols-2 gap-1.5">
      <button type="button" aria-label={`${amount} less`} onClick={() => press(-step)} className="step-button press">
        <Minus className="w-4 h-4" aria-hidden="true" />
      </button>
      <button type="button" aria-label={`${amount} more`} onClick={() => press(step)} className="step-button press">
        <Plus className="w-4 h-4" aria-hidden="true" />
      </button>
    </span>
  );
}
