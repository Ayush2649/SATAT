"use client";

import { useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { haptic } from "@/lib/ui/haptics";
import { cn } from "@/lib/utils";
import { focusOf, isLowImpact, type WorkoutFocus } from "@/lib/workouts/planBuilder";
import type { UserProfileDocument, WorkoutTemplate } from "@/types";

type Baseline = UserProfileDocument["baseline"];
export interface PlanChoices {
  workoutFocus: WorkoutFocus;
  workoutDaysPerWeek: number;
  availableTrainingTimeMinutes: NonNullable<Baseline["availableTrainingTimeMinutes"]>;
  equipmentAccess: NonNullable<Baseline["equipmentAccess"]>;
  trainingExperience: NonNullable<Baseline["trainingExperience"]>;
}
export interface PlanSaved {
  assignment: NonNullable<UserProfileDocument["workoutPlanAssignment"]>;
  templates: WorkoutTemplate[];
}

const FOCUS: [WorkoutFocus, string][] = [["balanced", "Whole body"], ["upper", "Upper body"], ["lower", "Legs and glutes"], ["core", "Core"]];
const DAYS: [number, string][] = [2, 3, 4, 5].map((n) => [n, `${n} days`]);
const TIME: [PlanChoices["availableTrainingTimeMinutes"], string][] = [["<20", "Under 20 min"], ["20-30", "20–30 min"], ["30-45", "30–45 min"], ["45-60", "45–60 min"], ["60+", "Over an hour"]];
const PLACE: [PlanChoices["equipmentAccess"], string][] = [["commercial_gym", "Gym"], ["home_dumbbells", "Home, with dumbbells"], ["bodyweight_only", "No equipment"]];
const LEVEL: [PlanChoices["trainingExperience"], string][] = [["beginner", "New to it"], ["intermediate", "Some experience"], ["advanced", "Experienced"]];

const GOAL_TEXT: Record<string, string> = {
  fat_loss: "losing fat", muscle_gain: "building muscle", vitality_health: "feeling healthier", habit_routine: "building a habit",
};

/** Changes the workout plan: what it leans towards, how often, how long, where and how hard. */
export default function PlanSheet({ baseline, daysPerWeek, onSaved, onClose }: {
  baseline: Partial<Baseline>;
  daysPerWeek: number;
  onSaved: (choices: PlanChoices, saved: PlanSaved) => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [plan, setPlan] = useState<PlanChoices>({
    workoutFocus: focusOf(baseline),
    workoutDaysPerWeek: Math.min(5, Math.max(2, daysPerWeek || 3)),
    availableTrainingTimeMinutes: baseline.availableTrainingTimeMinutes ?? "30-45",
    equipmentAccess: baseline.equipmentAccess ?? "commercial_gym",
    trainingExperience: baseline.trainingExperience ?? "beginner",
  });
  const set = <K extends keyof PlanChoices>(key: K) => (value: PlanChoices[K]) => setPlan((p) => ({ ...p, [key]: value }));

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/workouts/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan) });
      if (!res.ok) {
        const reason = res.status === 409 || res.status === 429 ? (await res.json().catch(() => null))?.error : null;
        toast(typeof reason === "string" ? reason : "Couldn't update your plan. Please try again.", "error");
        setSaving(false);
        return;
      }
      onSaved(plan, await res.json());
      haptic("success");
    } catch {
      toast("Couldn't update your plan. Check your connection and try again.", "error");
      setSaving(false);
    }
  };

  const basis = [
    baseline.focusGoal && GOAL_TEXT[baseline.focusGoal] ? `your goal of ${GOAL_TEXT[baseline.focusGoal]}` : null,
    baseline.age || baseline.weightKg ? "your body details" : null,
  ].filter(Boolean).join(" and ");

  return (
    <Sheet
      title="Your workout plan"
      description={basis ? `Built from ${basis}.` : "Built around your answers."}
      onClose={onClose}
      size="md"
      bodyClassName="space-y-5"
      footer={(
        <button type="button" onClick={save} disabled={saving} className={cn(buttonClass({ variant: "accent" }), "w-full whitespace-nowrap")}>
          {saving ? "Updating…" : "Update my plan"}
        </button>
      )}
    >
      <Choice label="Work more on" options={FOCUS} value={plan.workoutFocus} onChange={set("workoutFocus")} />
      <Choice label="How often" options={DAYS} value={plan.workoutDaysPerWeek} onChange={set("workoutDaysPerWeek")} />
      <Choice label="How long" options={TIME} value={plan.availableTrainingTimeMinutes} onChange={set("availableTrainingTimeMinutes")} />
      <Choice label="Where" options={PLACE} value={plan.equipmentAccess} onChange={set("equipmentAccess")} />
      <Choice label="Your level" options={LEVEL} value={plan.trainingExperience} onChange={set("trainingExperience")} />
      <p className="text-xs leading-relaxed text-[#6B645A]">
        {isLowImpact(baseline) && "Your plan is easy on the joints, with no jumping. "}
        Your saved workouts and history stay as they are.
      </p>
    </Sheet>
  );
}

function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-[#1C1917] mb-2">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => { haptic("tap"); onChange(v); }} className="filter-chip press">
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
