import type { SetLog, TemplateExercise, WorkoutSession, WorkoutTemplate } from "@/types";
import { findExerciseGuide } from "@/lib/workouts/exerciseGuides";
import { buildLastSetsByExercise, exerciseKey } from "@/lib/workouts/history";
import { nextAssignedTemplate } from "@/lib/workouts/nextWorkout";
import { goalFor } from "@/lib/workouts/progress";
import { hasWork, isTimedExercise } from "@/lib/workouts/sets";

/**
 * Fits the next workout to the ones before it: which workout comes next, how
 * many sets, how heavy, and what to aim for. Every change comes with a reason
 * the user can read. Pure rules on the logged sets, no AI.
 */

const DAY = 86_400_000;
/** After this many days without an exercise, start again a little lighter. */
export const LONG_BREAK_DAYS = 14;
/** This many sets for a muscle yesterday or today count as having trained it. */
const TRAINED_SETS = 4;

type Region = "legs" | "push" | "pull" | "core";
const REGION: Record<string, Region> = {
  quadriceps: "legs", hamstrings: "legs", glutes: "legs", calves: "legs", abductors: "legs", adductors: "legs",
  chest: "push", shoulders: "push", triceps: "push",
  lats: "pull", "middle back": "pull", biceps: "pull", traps: "pull", forearms: "pull",
  abdominals: "core", "lower back": "core",
};
const REGION_NAME: Record<Region, string> = { legs: "legs", push: "chest and shoulders", pull: "back", core: "core" };
const MUSCLE_NAME: Record<string, string> = {
  quadriceps: "thighs", "middle back": "back", lats: "back", abdominals: "core", abductors: "hips", adductors: "inner thighs",
};
const muscleOf = (name: string) => findExerciseGuide(name)?.muscle ?? "";

const dayNumber = (iso: string) => {
  const [y, m, d] = (iso || "").split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};
const finished = (s: WorkoutSession) => Boolean(s?.date) && s.status !== "in-progress";

/** Sets done per muscle today and yesterday, and which of the two days it was. */
function justTrained(sessions: WorkoutSession[], today: string) {
  const sets = new Map<string, number>();
  let when: "today" | "yesterday" = "yesterday";
  for (const s of sessions) {
    if (!finished(s)) continue;
    const back = dayNumber(today) - dayNumber(s.date);
    if (back !== 0 && back !== 1) continue;
    if (back === 0) when = "today";
    for (const ex of s.exercises ?? []) {
      const muscle = muscleOf(ex.name);
      const done = (ex.sets ?? []).filter((x) => x.completed !== false && hasWork(x)).length;
      if (muscle && done) sets.set(muscle, (sets.get(muscle) ?? 0) + done);
    }
  }
  return { sets, when };
}

/** How much of a workout falls on parts of the body that were just trained, 0 to 1. */
function overlap(tpl: WorkoutTemplate, tired: Set<Region>): number {
  let all = 0, hit = 0;
  for (const ex of tpl.exercises) {
    const region = REGION[muscleOf(ex.name)];
    if (!region || region === "core") continue;
    all += ex.defaultSets;
    if (tired.has(region)) hit += ex.defaultSets;
  }
  return all ? hit / all : 0;
}

export interface NextWorkout {
  template: WorkoutTemplate;
  /** Why it is not simply the next one in turn. */
  why: string | null;
}

/**
 * The plan workout to do next. Normally the one after the last one finished; if
 * that would hit muscles trained today or yesterday, the next one that does not.
 */
export function nextPlanWorkout(plan: WorkoutTemplate[], sessions: WorkoutSession[], today: string): NextWorkout | null {
  const inTurn = nextAssignedTemplate(plan, sessions);
  if (!inTurn) return null;
  const { sets, when } = justTrained(sessions, today);
  const perRegion = new Map<Region, number>();
  sets.forEach((n, muscle) => {
    const region = REGION[muscle];
    if (region && region !== "core") perRegion.set(region, (perRegion.get(region) ?? 0) + n);
  });
  const tired = new Set(Array.from(perRegion).filter(([, n]) => n >= TRAINED_SETS).map(([r]) => r));
  if (tired.size === 0 || overlap(inTurn, tired) < 0.6) return { template: inTurn, why: null };

  const from = plan.findIndex((t) => t.id === inTurn.id);
  for (let i = 1; i < plan.length; i++) {
    const other = plan[(from + i) % plan.length];
    if (overlap(other, tired) > 0.25) continue;
    const names = (["legs", "push", "pull"] as Region[]).filter((r) => tired.has(r)).map((r) => REGION_NAME[r]);
    const what = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    return { template: other, why: `You trained your ${what} ${when}, so this one gives ${names.length > 1 || names[0] !== "back" ? "them" : "it"} a rest.` };
  }
  return { template: inTurn, why: null };
}

/** Harder versions to move on to, once the easier one is easy. */
const STEP_UP: [from: string, to: string, amount: number][] = [
  ["Wall Push-ups", "Incline Push-ups", 15], ["Incline Push-ups", "Knee Push-ups", 15],
  ["Knee Push-ups", "Push-ups", 15], ["Push-ups", "Decline Push-ups", 20],
  ["Chair Squats", "Bodyweight Squats", 15], ["Bodyweight Squats", "Bodyweight Split Squats", 20],
  ["Glute Bridges", "Single-Leg Glute Bridge", 20], ["Knee Plank", "Plank", 40],
  ["Assisted Pull-ups", "Pull-ups", 12], ["Bodyweight Calf Raises", "Single-Leg Calf Raises", 20],
];
const STEP_BY_ID = new Map(STEP_UP.map(([from, to, amount]) => [findExerciseGuide(from)?.id ?? from, { to, amount }] as const));

export interface ExerciseAdvice {
  /** "60 kg × 9 reps", or null when there is nothing to go on. */
  goal: string | null;
  why: string | null;
  /** How many sets fewer than planned. */
  fewerSets: number;
  /** Multiply last time's weight by this. */
  load: number;
  /** A harder version the user is ready for. */
  stepUp: string | null;
}

const NONE: ExerciseAdvice = { goal: null, why: null, fewerSets: 0, load: 1, stepUp: null };
const trim = (n: number) => String(Math.round(n * 100) / 100);
/** The nearest weight below that a gym has. */
const lighter = (weight: number, unit: string, load: number) => {
  const step = /^lb/i.test(unit) ? 5 : weight <= 10 ? 1 : 2.5;
  return Math.max(step, Math.floor((weight * load) / step) * step);
};

/** Reads the workouts before `today` once, then answers for any exercise. */
export function workoutAdvisor(sessions: WorkoutSession[], today: string) {
  const past = sessions.filter((s) => finished(s) && s.date < today);
  const lastSets = buildLastSetsByExercise(past);
  const lastDate = new Map<string, string>();
  for (const s of past) for (const ex of s.exercises ?? []) {
    const key = exerciseKey(ex.name);
    if ((ex.sets ?? []).some(hasWork) && s.date > (lastDate.get(key) ?? "")) lastDate.set(key, s.date);
  }
  const { sets: tired } = justTrained(past, today);

  return function advise(name: string): ExerciseAdvice {
    const key = exerciseKey(name);
    const last = lastSets.get(key)?.filter(hasWork);
    const muscle = muscleOf(name);
    const sore = (tired.get(muscle) ?? 0) >= TRAINED_SETS;
    const soreWhy = `You trained your ${MUSCLE_NAME[muscle] ?? muscle} yesterday, so do a little less today.`;
    if (!last?.length) return sore ? { ...NONE, fewerSets: 1, why: soreWhy } : NONE;

    const goal = goalFor({ name, sets: last });
    const days = dayNumber(today) - dayNumber(lastDate.get(key) ?? today);
    if (days >= LONG_BREAK_DAYS) {
      const top = topOf(last);
      const load = 0.9;
      const weighted = top.unit !== "bodyweight" && (top.weight ?? 0) > 0;
      return {
        goal: weighted ? `${trim(lighter(top.weight!, top.unit, load))} ${top.unit} × ${top.reps} reps` : null,
        why: `It has been ${days} days, so start a little easier.`,
        fewerSets: 1, load: weighted ? load : 1, stepUp: null,
      };
    }
    if (sore) return { goal: null, why: soreWhy, fewerSets: 1, load: 1, stepUp: null };

    const step = STEP_BY_ID.get(findExerciseGuide(name)?.id ?? "");
    const timed = isTimedExercise({ name });
    const amounts = last.map((s) => (timed ? s.durationSeconds || s.reps : s.reps));
    if (step && last.length >= 2 && Math.min(...amounts) >= step.amount) {
      return { goal, why: `You did ${step.amount} or more in every set.`, fewerSets: 0, load: 1, stepUp: step.to };
    }
    return { goal, why: null, fewerSets: 0, load: 1, stepUp: null };
  };
}

function topOf(sets: SetLog[]): SetLog {
  return sets.reduce((best, s) => ((s.weight ?? 0) > (best.weight ?? 0) || ((s.weight ?? 0) === (best.weight ?? 0) && s.reps > best.reps) ? s : best));
}

/** Today's version of a workout: sets taken off and weights eased where the last workouts call for it. */
export function adaptWorkout(
  tpl: WorkoutTemplate,
  lastSets: Map<string, SetLog[]>,
  advise: (name: string) => ExerciseAdvice,
): { template: WorkoutTemplate; lastSets: Map<string, SetLog[]>; changed: number } {
  const eased = new Map(lastSets);
  let changed = 0;
  const exercises: TemplateExercise[] = tpl.exercises.map((ex) => {
    const a = advise(ex.name);
    const sets = Math.max(Math.min(2, ex.defaultSets), ex.defaultSets - a.fewerSets);
    const key = exerciseKey(ex.name);
    const last = lastSets.get(key);
    if (last && a.load < 1) {
      eased.set(key, last.map((s) => (s.unit !== "bodyweight" && (s.weight ?? 0) > 0 ? { ...s, weight: lighter(s.weight!, s.unit, a.load) } : s)));
    }
    if (sets !== ex.defaultSets || a.load < 1) changed += 1;
    return { ...ex, defaultSets: sets };
  });
  return { template: { ...tpl, exercises }, lastSets: eased, changed };
}
