import type { TemplateExercise, UserProfileDocument } from "@/types";
import { findExerciseGuide } from "@/lib/workouts/exerciseGuides";
import { isBodyweightExercise } from "@/lib/workouts/exerciseSearch";
import { isTimedExercise } from "@/lib/workouts/sets";

/**
 * Builds one day of a workout plan around the person: their goal, sex, age,
 * size, level, equipment, time and the part of the body they care about most.
 * Pure rules, no AI: the same answers always give the same plan.
 */

type Baseline = UserProfileDocument["baseline"];
export type WorkoutFocus = "balanced" | "upper" | "lower" | "core";
export type PlanProfile = Partial<Pick<Baseline, "focusGoal" | "biologicalSex" | "age" | "weightKg" | "heightCm" | "availableTrainingTimeMinutes" | "workoutFocus">> & {
  equipmentAccess: NonNullable<Baseline["equipmentAccess"]>;
  trainingExperience: NonNullable<Baseline["trainingExperience"]>;
};

export const PLAN_VERSION = 2;

type Slot =
  | "squat" | "hinge" | "lunge" | "glute" | "hamcurl" | "calves"
  | "hpush" | "vpush" | "hpull" | "vpull" | "sideDelt" | "biceps" | "triceps"
  | "core" | "cardio" | "stretch";
type Kit = "bw" | "db" | "gym";
type Level = "new" | "mid" | "pro";
/** One list per variation: the A day takes the first, B the second, C the third. */
type Pool = Record<Slot, string[]>;

const CARDIO = {
  gentle: ["Step Jacks", "March in Place", "Step Jacks"],
  new: ["Jumping Jacks", "High Knees", "Step-Back Burpees"],
  trained: ["Burpees", "Mountain Climbers", "Skater Jumps"],
};
const STRETCH = ["Cat-Cow", "Hip Flexor Stretch", "Chest Stretch"];

const BODYWEIGHT: Record<Level, Pool> = {
  new: {
    squat: ["Chair Squats", "Bodyweight Squats", "Bodyweight Sumo Squats"],
    hinge: ["Glute Bridges", "Single-Leg Deadlift", "Hamstring Walkouts"],
    lunge: ["Bodyweight Reverse Lunges", "Bodyweight Step-ups", "Side Lunges"],
    glute: ["Donkey Kicks", "Fire Hydrants", "Clamshells"],
    hamcurl: ["Hamstring Walkouts", "Single-Leg Deadlift"],
    calves: ["Bodyweight Calf Raises", "Single-Leg Calf Raises"],
    hpush: ["Knee Push-ups", "Incline Push-ups", "Negative Push-ups"],
    vpush: ["Plank Shoulder Taps", "Pike Push-ups"],
    hpull: ["Doorframe Rows", "Towel Doorway Rows", "Reverse Snow Angels"],
    vpull: ["Superman Back Extensions", "Reverse Snow Angels", "Prone Y Raises"],
    sideDelt: ["Prone Y Raises", "Wall Angels"],
    biceps: ["Towel Doorway Rows", "Doorframe Rows"],
    triceps: ["Bench Dips", "Bench Dips"],
    core: ["Dead Bug", "Knee Plank", "Heel Taps", "Bird Dog"],
    cardio: CARDIO.new, stretch: STRETCH,
  },
  mid: {
    squat: ["Bodyweight Squats", "Jump Squats", "Pulse Squats"],
    hinge: ["Single-Leg Glute Bridge", "Single-Leg Deadlift", "Hamstring Walkouts"],
    lunge: ["Bodyweight Split Squats", "Walking Lunges", "Curtsy Lunges"],
    glute: ["Frog Pumps", "Donkey Kicks", "Fire Hydrants"],
    hamcurl: ["Hamstring Walkouts", "Single-Leg Deadlift"],
    calves: ["Single-Leg Calf Raises", "Bodyweight Calf Raises"],
    hpush: ["Push-ups", "Wide Push-ups", "Decline Push-ups"],
    vpush: ["Pike Push-ups", "Hindu Push-ups"],
    hpull: ["Doorframe Rows", "Towel Doorway Rows", "Reverse Snow Angels"],
    vpull: ["Superman Back Extensions", "Reverse Snow Angels", "Prone Y Raises"],
    sideDelt: ["Prone Y Raises", "Wall Angels"],
    biceps: ["Towel Doorway Rows", "Doorframe Rows"],
    triceps: ["Bench Dips", "Close-Grip Push-ups"],
    core: ["Plank", "Bicycle Crunches", "Side Plank", "Leg Raises"],
    cardio: CARDIO.trained, stretch: STRETCH,
  },
  pro: {
    squat: ["Pistol Squats", "Jump Squats", "Hindu Squats"],
    hinge: ["Nordic Curls", "Single-Leg Deadlift", "Hamstring Walkouts"],
    lunge: ["Bodyweight Split Squats", "Jump Lunges", "Curtsy Lunges"],
    glute: ["Single-Leg Glute Bridge", "Frog Pumps", "Donkey Kicks"],
    hamcurl: ["Hamstring Walkouts", "Nordic Curls"],
    calves: ["Single-Leg Calf Raises", "Bodyweight Calf Raises"],
    hpush: ["Decline Push-ups", "Archer Push-ups", "Clap Push-ups"],
    vpush: ["Pike Push-ups", "Pseudo Planche Push-ups"],
    hpull: ["Doorframe Rows", "Towel Doorway Rows", "Reverse Snow Angels"],
    vpull: ["Superman Back Extensions", "Reverse Snow Angels", "Prone Y Raises"],
    sideDelt: ["Prone Y Raises", "Wall Angels"],
    biceps: ["Towel Doorway Rows", "Doorframe Rows"],
    triceps: ["Close-Grip Push-ups", "Bench Dips"],
    core: ["Hollow Hold", "V-Ups", "Plank Up-Downs", "Side Plank"],
    cardio: CARDIO.trained, stretch: STRETCH,
  },
};

const DUMBBELL_NEW: Pool = {
  squat: ["Dumbbell Goblet Squat", "Dumbbell Sumo Squat", "Dumbbell Squats"],
  hinge: ["Dumbbell Romanian Deadlift", "Dumbbell Glute Bridge", "Dumbbell Romanian Deadlift"],
  lunge: ["Reverse Lunges", "Step-ups", "Dumbbell Split Squat"],
  glute: ["Dumbbell Glute Bridge", "Dumbbell Hip Thrust", "Donkey Kicks"],
  hamcurl: ["Hamstring Walkouts", "Dumbbell Romanian Deadlift"],
  calves: ["Dumbbell Calf Raises", "Bodyweight Calf Raises"],
  hpush: ["Dumbbell Flat Bench Press", "Dumbbell Incline Press", "Dumbbell Floor Press"],
  vpush: ["Dumbbell Seated Overhead Press", "Dumbbell Overhead Press"],
  hpull: ["Dumbbell Single-Arm Row", "Dumbbell Chest-Supported Row", "Dumbbell Bent-Over Row"],
  vpull: ["Dumbbell Pullover", "Dumbbell Bent-Over Row", "Dumbbell Pullover"],
  sideDelt: ["Dumbbell Lateral Raise", "Reverse Fly"],
  biceps: ["Dumbbell Bicep Curls", "Dumbbell Hammer Curls"],
  triceps: ["Dumbbell Overhead Tricep Extension", "Tricep Kickback"],
  core: ["Plank", "Dead Bug", "Bicycle Crunches", "Side Plank"],
  cardio: CARDIO.new, stretch: STRETCH,
};
const DUMBBELL_TRAINED: Pool = {
  ...DUMBBELL_NEW,
  hinge: ["Dumbbell Romanian Deadlift", "Dumbbell Single-Leg Romanian Deadlift", "Dumbbell Romanian Deadlift"],
  lunge: ["Dumbbell Split Squat", "Dumbbell Lunges", "Dumbbell Side Lunges"],
  glute: ["Dumbbell Hip Thrust", "Single-Leg Glute Bridge", "Dumbbell Glute Bridge"],
  calves: ["Dumbbell Calf Raises", "Single-Leg Calf Raises"],
  vpush: ["Dumbbell Overhead Press", "Arnold Press"],
  vpull: ["Dumbbell Pullover", "Renegade Rows", "Dumbbell Pullover"],
  core: ["Plank", "Russian Twist", "Leg Raises", "Side Plank"],
  cardio: CARDIO.trained,
};

// No barbell squats or deadlifts for beginners: machines and dumbbells first.
const GYM_NEW: Pool = {
  squat: ["Leg Press", "Dumbbell Goblet Squat", "Smith Machine Squat"],
  hinge: ["Dumbbell Romanian Deadlift", "Back Extensions", "Cable Pull-Through"],
  lunge: ["Step-ups", "Dumbbell Split Squat", "Reverse Lunges"],
  glute: ["Hip Thrust Machine", "Glute Kickback Machine", "Glute Bridges"],
  hamcurl: ["Seated Leg Curl Machine", "Lying Hamstring Curls"],
  calves: ["Seated Calf Raise", "Leg Press Calf Raise"],
  hpush: ["Chest Press Machine", "Dumbbell Bench Press", "Incline Chest Press Machine"],
  vpush: ["Machine Shoulder Press", "Dumbbell Seated Overhead Press"],
  hpull: ["Cable Seated Row", "Dumbbell Chest-Supported Row", "Seated Row Machine"],
  vpull: ["Lat Pulldown", "Assisted Pull-ups", "Close Grip Lat Pulldown"],
  sideDelt: ["Dumbbell Lateral Raise", "Cable Face Pulls"],
  biceps: ["Dumbbell Bicep Curls", "Cable Bicep Curls"],
  triceps: ["Cable Tricep Pushdown", "Overhead Tricep Extension"],
  core: ["Plank", "Dead Bug", "Cable Crunch", "Side Plank"],
  cardio: CARDIO.new, stretch: STRETCH,
};
const GYM_TRAINED: Pool = {
  ...GYM_NEW,
  squat: ["Barbell Squat", "Barbell Front Squat", "Hack Squat"],
  hinge: ["Barbell Romanian Deadlift", "Deadlift", "Cable Pull-Through"],
  lunge: ["Dumbbell Split Squat", "Dumbbell Lunges", "Leg Press"],
  glute: ["Hip Thrust", "Glute Kickback Machine", "Cable Pull-Through"],
  hpush: ["Barbell Bench Press", "Dumbbell Incline Press", "Dumbbell Flat Bench Press"],
  vpush: ["Overhead Press", "Dumbbell Seated Overhead Press", "Arnold Press"],
  hpull: ["Barbell Row", "Dumbbell Single-Arm Row", "Cable Seated Row"],
  vpull: ["Lat Pulldown", "Assisted Pull-ups", "Close Grip Lat Pulldown"],
  sideDelt: ["Dumbbell Lateral Raise", "Cable Face Pulls", "Cable Lateral Raise"],
  biceps: ["Barbell Bicep Curls", "Dumbbell Hammer Curls"],
  triceps: ["Cable Tricep Pushdown", "Skull Crushers"],
  core: ["Hanging Knee Raises", "Ab Wheel Rollout", "Plank", "Cable Crunch"],
  cardio: CARDIO.trained,
};

/** The order of a day; shorter sessions stop earlier, so the big moves come first. */
const DAYS: Record<string, { slots: Slot[]; turn: number; region: "full" | "upper" | "lower" }> = {
  a: { slots: ["squat", "hpush", "hpull", "hinge", "core", "sideDelt", "calves"], turn: 0, region: "full" },
  b: { slots: ["hinge", "vpush", "vpull", "lunge", "core", "triceps", "biceps"], turn: 1, region: "full" },
  c: { slots: ["lunge", "hpush", "hpull", "glute", "core", "biceps", "sideDelt"], turn: 2, region: "full" },
  upper_a: { slots: ["hpush", "hpull", "vpush", "vpull", "triceps", "sideDelt", "core"], turn: 0, region: "upper" },
  upper_b: { slots: ["vpull", "hpush", "hpull", "sideDelt", "biceps", "triceps", "core"], turn: 1, region: "upper" },
  lower_a: { slots: ["squat", "hinge", "lunge", "calves", "core", "glute", "hamcurl"], turn: 0, region: "lower" },
  lower_b: { slots: ["squat", "glute", "hamcurl", "lunge", "core", "calves", "hinge"], turn: 1, region: "lower" },
};
const PREFIXES = ["bw", "db", "gym_beg", "gym_comp"];
export const PLAN_DAY_KEYS: string[] = PREFIXES.flatMap((p) => Object.keys(DAYS).map((d) => `${p}_${d}`));

const LOWER: Slot[] = ["squat", "hinge", "lunge", "glute", "hamcurl", "calves"];
const UPPER: Slot[] = ["hpush", "vpush", "hpull", "vpull", "sideDelt", "biceps", "triceps"];
const MAIN: Slot[] = ["squat", "hinge", "hpush", "vpush", "hpull", "vpull"];
/** What a focus adds, for each part of the week. */
const FOCUS_SLOTS: Record<WorkoutFocus, Slot[]> = {
  balanced: [], upper: ["sideDelt", "triceps", "biceps"], lower: ["glute", "glute", "hamcurl"], core: ["core", "core", "core"],
};

/** What the plan leans towards: the user's choice, else a starting point they can change. */
export function focusOf(p: Pick<PlanProfile, "biologicalSex" | "workoutFocus">): WorkoutFocus {
  if (p.workoutFocus) return p.workoutFocus;
  return p.biologicalSex === "female" ? "lower" : p.biologicalSex === "male" ? "upper" : "balanced";
}

/** From 55, or at a higher body weight for their height, nothing that jumps or lands hard. */
export function isLowImpact(p: Pick<PlanProfile, "age" | "weightKg" | "heightCm">): boolean {
  if ((p.age ?? 0) >= 55) return true;
  const m = (p.heightCm ?? 0) / 100;
  return Boolean(p.weightKg && m > 1 && p.weightKg / (m * m) >= 32);
}

const SOFTER: Record<string, string> = {
  "Jump Squats": "Pulse Squats", "Jump Lunges": "Bodyweight Reverse Lunges", "Clap Push-ups": "Wide Push-ups",
};

function poolFor(p: PlanProfile): Pool {
  const kit: Kit = p.equipmentAccess === "bodyweight_only" ? "bw" : p.equipmentAccess === "home_dumbbells" ? "db" : "gym";
  const level: Level = p.trainingExperience === "beginner" ? "new" : p.trainingExperience === "intermediate" ? "mid" : "pro";
  let pool = kit === "bw" ? BODYWEIGHT[level] : kit === "db" ? (level === "new" ? DUMBBELL_NEW : DUMBBELL_TRAINED) : level === "new" ? GYM_NEW : GYM_TRAINED;
  if (kit === "gym" && level === "pro") pool = { ...pool, vpull: ["Pull-ups", "Lat Pulldown", "Close Grip Lat Pulldown"] };
  // A man new to this usually starts one step up the push-up ladder.
  if (kit === "bw" && level === "new" && p.biologicalSex === "male") pool = { ...pool, hpush: ["Incline Push-ups", "Knee Push-ups", "Negative Push-ups"] };
  if (isLowImpact(p)) {
    const soft = Object.fromEntries(Object.entries(pool).map(([slot, list]) => [slot, list.map((n) => SOFTER[n] ?? n)])) as Pool;
    pool = { ...soft, cardio: CARDIO.gentle };
    if (kit === "bw" && level === "new") pool.hpush = ["Wall Push-ups", "Incline Push-ups", "Knee Push-ups"];
  }
  return pool;
}

const EXERCISES_FOR: Record<string, number> = { "<20": 3, "20-30": 4, "30-45": 5, "45-60": 6, "60+": 7 };
/** Moves that are hard enough that a few reps are plenty. */
const HARD = new Set(["Pistol Squats", "Archer Push-ups", "Nordic Curls", "Pseudo Planche Push-ups", "Pike Push-ups", "Hindu Push-ups", "Pull-ups", "Negative Push-ups", "Clap Push-ups", "Burpees"]);
const PAIR_OF_STEPS = new Set(["Step Jacks", "March in Place", "Jumping Jacks", "High Knees", "Mountain Climbers", "Skater Jumps"]);

function setsAndReps(slot: Slot, name: string, p: PlanProfile, focused: boolean): { sets: number; reps: number } {
  const beginner = p.trainingExperience === "beginner";
  const main = MAIN.includes(slot);
  const goal = p.focusGoal ?? "vitality_health";
  const older = (p.age ?? 0) >= 55;

  let sets = goal === "habit_routine" ? 2 : goal === "vitality_health" && !main ? 2 : 3;
  let reps = goal === "muscle_gain" ? (main ? 8 : 12) : goal === "fat_loss" ? (main ? 12 : 15) : main ? 10 : 12;
  if (goal === "muscle_gain" && main && p.trainingExperience === "advanced" && !older) reps = 6;
  if (goal === "muscle_gain" && main && !beginner) sets = 4;
  if (older) reps = Math.max(reps, 10);
  if (focused && sets < 4) sets += 1;

  if (slot === "stretch") return { sets: 2, reps: isTimedExercise({ name }) ? 30 : 10 };
  if (slot === "cardio") return { sets: Math.min(sets, 3), reps: PAIR_OF_STEPS.has(name) ? (beginner ? 20 : 30) : beginner ? 8 : 10 };
  if (isTimedExercise({ name })) return { sets: Math.min(sets, 3), reps: beginner ? 20 : p.trainingExperience === "intermediate" ? 40 : 60 };
  if (HARD.has(name)) return { sets, reps: beginner ? 5 : 6 };
  return { sets, reps };
}

/** The exercises of one plan day ("gym_beg_upper_a") for this person. */
export function buildPlanDay(key: string, p: PlanProfile): TemplateExercise[] {
  const day = DAYS[key.replace(/^(bw|db|gym_beg|gym_comp)_/, "")];
  if (!day) return [];
  const pool = poolFor(p);
  const focus = focusOf(p);
  const finish: Slot | null = p.focusGoal === "fat_loss" ? "cardio" : p.focusGoal === "vitality_health" ? "stretch" : null;

  let count = EXERCISES_FOR[p.availableTrainingTimeMinutes ?? ""] ?? 5;
  // A new habit lasts when the workout is short.
  if (p.focusGoal === "habit_routine") count = Math.max(3, count - 1);
  const closing = finish && count >= 4 ? 1 : 0;

  const slots = [...day.slots];
  const extra = FOCUS_SLOTS[focus][day.turn];
  if (extra && count >= 4) {
    // On a day for the other half of the body, the focus gets the last place; else it comes right after the big moves.
    const own = day.region === "full" || day.region === focus || focus === "core";
    const at = own ? 3 : count - closing - 1;
    slots.splice(at, 0, extra);
  }

  const used = new Set<string>();
  const picked: { slot: Slot; name: string }[] = [];
  const pick = (slot: Slot) => {
    const list = pool[slot];
    for (let i = 0; i < list.length; i++) {
      const name = list[(day.turn + i) % list.length];
      if (used.has(name)) continue;
      used.add(name);
      picked.push({ slot, name });
      return;
    }
  };
  for (const slot of slots) {
    if (picked.length >= count - closing) break;
    pick(slot);
  }
  if (closing && finish) pick(finish);

  const inFocus = (slot: Slot) => (focus === "lower" ? LOWER : focus === "upper" ? UPPER : focus === "core" ? (["core"] as Slot[]) : []).includes(slot);
  // One extra set on the first two exercises of the focus is enough.
  let boosts = p.focusGoal === "habit_routine" ? 0 : 2;
  return picked.map(({ slot, name }, i) => {
    const focused = boosts > 0 && inFocus(slot);
    if (focused) boosts -= 1;
    const { sets, reps } = setsAndReps(slot, name, p, focused);
    const bodyweight = isBodyweightExercise(name);
    return {
      id: `${key}-${i + 1}`,
      name,
      defaultSets: sets,
      defaultReps: reps,
      defaultWeight: bodyweight ? 0 : startingWeight(name, p)?.kg ?? 0,
      defaultUnit: bodyweight ? "bodyweight" : "kg",
    };
  });
}

/** Share of body weight for a man new to lifting, kept low on purpose. */
type Load = [share: number, kind: "bar" | "pair" | "single" | "stack", region: "upper" | "lower"];
const LOADS: Record<string, Load> = {
  "Leg Press": [0.8, "stack", "lower"], "Hack Squat": [0.4, "stack", "lower"], "Smith Machine Squat": [0.4, "bar", "lower"],
  "Barbell Squat": [0.5, "bar", "lower"], "Barbell Front Squat": [0.4, "bar", "lower"], "Deadlift": [0.6, "bar", "lower"],
  "Barbell Romanian Deadlift": [0.45, "bar", "lower"], "Hip Thrust": [0.5, "bar", "lower"], "Hip Thrust Machine": [0.4, "stack", "lower"],
  "Glute Kickback Machine": [0.15, "stack", "lower"], "Cable Pull-Through": [0.2, "stack", "lower"],
  "Seated Leg Curl Machine": [0.25, "stack", "lower"], "Lying Hamstring Curls": [0.2, "stack", "lower"], "Leg Extensions": [0.25, "stack", "lower"],
  "Seated Calf Raise": [0.25, "stack", "lower"], "Leg Press Calf Raise": [0.6, "stack", "lower"], "Standing Calf Raises": [0.3, "stack", "lower"],
  "Dumbbell Goblet Squat": [0.15, "single", "lower"], "Dumbbell Sumo Squat": [0.18, "single", "lower"], "Dumbbell Squats": [0.12, "pair", "lower"],
  "Dumbbell Romanian Deadlift": [0.15, "pair", "lower"], "Dumbbell Single-Leg Romanian Deadlift": [0.12, "single", "lower"],
  "Dumbbell Hip Thrust": [0.2, "single", "lower"], "Dumbbell Glute Bridge": [0.2, "single", "lower"], "Dumbbell Calf Raises": [0.12, "pair", "lower"],
  "Step-ups": [0.08, "pair", "lower"], "Dumbbell Split Squat": [0.08, "pair", "lower"], "Dumbbell Lunges": [0.08, "pair", "lower"],
  "Reverse Lunges": [0.08, "pair", "lower"], "Dumbbell Side Lunges": [0.12, "single", "lower"],
  "Barbell Bench Press": [0.4, "bar", "upper"], "Chest Press Machine": [0.3, "stack", "upper"], "Incline Chest Press Machine": [0.25, "stack", "upper"],
  "Dumbbell Bench Press": [0.14, "pair", "upper"], "Dumbbell Incline Press": [0.12, "pair", "upper"], "Dumbbell Floor Press": [0.14, "pair", "upper"],
  "Overhead Press": [0.25, "bar", "upper"], "Machine Shoulder Press": [0.2, "stack", "upper"], "Dumbbell Overhead Press": [0.1, "pair", "upper"],
  "Dumbbell Seated Overhead Press": [0.1, "pair", "upper"], "Arnold Press": [0.08, "pair", "upper"],
  "Barbell Row": [0.35, "bar", "upper"], "Cable Seated Row": [0.35, "stack", "upper"], "Seated Row Machine": [0.3, "stack", "upper"],
  "Dumbbell Single-Arm Row": [0.15, "single", "upper"], "Dumbbell Chest-Supported Row": [0.1, "pair", "upper"], "Dumbbell Bent-Over Row": [0.12, "pair", "upper"],
  "Lat Pulldown": [0.35, "stack", "upper"], "Close Grip Lat Pulldown": [0.35, "stack", "upper"], "Dumbbell Pullover": [0.12, "single", "upper"],
  "Renegade Rows": [0.08, "pair", "upper"], "Dumbbell Lateral Raise": [0.05, "pair", "upper"], "Reverse Fly": [0.04, "pair", "upper"],
  "Cable Face Pulls": [0.12, "stack", "upper"], "Cable Lateral Raise": [0.05, "stack", "upper"],
  "Dumbbell Bicep Curls": [0.08, "pair", "upper"], "Dumbbell Hammer Curls": [0.08, "pair", "upper"], "Cable Bicep Curls": [0.15, "stack", "upper"],
  "Barbell Bicep Curls": [0.2, "bar", "upper"], "Cable Tricep Pushdown": [0.15, "stack", "upper"], "Overhead Tricep Extension": [0.12, "stack", "upper"],
  "Dumbbell Overhead Tricep Extension": [0.12, "single", "upper"], "Skull Crushers": [0.15, "bar", "upper"], "Tricep Kickback": [0.05, "pair", "upper"],
  "Cable Crunch": [0.2, "stack", "upper"],
};
const LOAD_BY_ID = new Map(Object.entries(LOADS).map(([name, load]) => [findExerciseGuide(name)?.id ?? name, load] as const));
/** Barbells that start at the empty 20 kg bar; curls and extensions use a lighter one. */
const LIGHT_BAR = new Set(["barbell-curl", "lying-triceps-press"]);

/**
 * A light weight to try first, for someone who has never logged this exercise.
 * Null when it needs no weight, we do not know it, or we do not know theirs.
 */
export function startingWeight(name: string, p: Partial<PlanProfile>): { kg: number; each: boolean } | null {
  const guide = findExerciseGuide(name);
  const load = guide && LOAD_BY_ID.get(guide.id);
  if (!load || !p.weightKg) return null;
  const [share, kind, region] = load;
  // Heavier people are not stronger in step with their weight.
  const body = Math.min(p.weightKg, 90);
  const level = p.trainingExperience === "advanced" ? 1.7 : p.trainingExperience === "intermediate" ? 1.35 : 1;
  const sex = p.biologicalSex === "male" ? 1 : region === "lower" ? 0.75 : 0.6;
  const age = (p.age ?? 0) >= 55 ? 0.85 : 1;
  const kg = body * share * level * sex * age;
  const step = kind === "stack" ? 5 : 2.5;
  const least = kind === "bar" ? (LIGHT_BAR.has(guide.id) ? 10 : 20) : kind === "stack" ? 5 : 2.5;
  return { kg: Math.max(least, Math.floor(kg / step) * step), each: kind === "pair" };
}
