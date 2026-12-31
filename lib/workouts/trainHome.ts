import type { TemplateExercise, WorkoutSession, WorkoutTemplate } from "@/types";
import { EXERCISE_LIST, findExerciseGuide } from "@/lib/workouts/exerciseGuides";
import { finishSummary } from "@/lib/workouts/finish";
import { whenLabel } from "@/lib/workouts/progress";
import { DEFAULT_HOLD_SECONDS, isTimedExercise, setSeconds } from "@/lib/workouts/sets";

/** What the phone's Train screen says. Pure rules on the plan and the logged workouts, no AI. */

const PLAIN: Record<string, string> = {
  quadriceps: "thighs", hamstrings: "hamstrings", lats: "back", "middle back": "back", "lower back": "lower back",
  abdominals: "core", abductors: "hips", adductors: "inner thighs", traps: "upper back",
};
const muscleOf = (name: string) => findExerciseGuide(name)?.muscle ?? "";
const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0] ?? "");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Thighs, glutes and calves": what a workout trains most. "" when none of it is known. */
export function musclesText(exercises: { name: string; defaultSets?: number; sets?: unknown[] }[]): string {
  const sets = new Map<string, number>();
  for (const ex of exercises) {
    const muscle = muscleOf(ex.name);
    if (!muscle) continue;
    const word = PLAIN[muscle] ?? muscle;
    sets.set(word, (sets.get(word) ?? 0) + (ex.defaultSets ?? ex.sets?.length ?? 1));
  }
  // Map keeps the order of the workout, so equals stay in the order they are done.
  return capital(listed(Array.from(sets).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([word]) => word)));
}

/** Seconds to do one rep, and to get ready for the next exercise. */
const REP_SECONDS = 4;
const SETUP_SECONDS = 60;
/** With the rest timer off, people still catch their breath. */
const SHORT_REST = 30;

function secondsFor(exercises: TemplateExercise[], restSeconds: number): number {
  const rest = restSeconds || SHORT_REST;
  return exercises.reduce((total, ex) => {
    const work = isTimedExercise({ name: ex.name }) ? setSeconds({ reps: ex.defaultReps }) || DEFAULT_HOLD_SECONDS : (ex.defaultReps || 10) * REP_SECONDS;
    return total + SETUP_SECONDS + ex.defaultSets * (work + rest);
  }, 0);
}

/** About how long a workout takes, to the nearest 5 minutes. */
export function workoutMinutes(exercises: TemplateExercise[], restSeconds: number): number {
  return Math.max(5, Math.round(secondsFor(exercises, restSeconds) / 300) * 5);
}

export const SHORT_MINUTES = 20;
const KINDS = new Map(EXERCISE_LIST.map((e) => [e.id, e.kind]));

/**
 * The same workout for a day with only 20 minutes: the exercises that matter
 * most, three sets at most. A plan opens with its biggest moves, so the first
 * one for each muscle is kept before a second for the same muscle, and warm-up,
 * stretch and core work go first. Null when there is nothing worth cutting.
 */
export function shortWorkout(tpl: WorkoutTemplate, restSeconds: number): WorkoutTemplate | null {
  const all = tpl.exercises;
  if (all.length < 3 || secondsFor(all, restSeconds) <= (SHORT_MINUTES + 5) * 60) return null;
  const seen = new Set<string>();
  const ranked = all.map((ex, i) => {
    const guide = findExerciseGuide(ex.name);
    const muscle = guide?.muscle ?? ex.name;
    const extra = Boolean(guide && KINDS.get(guide.id)) || muscle === "abdominals";
    const repeat = seen.has(muscle);
    seen.add(muscle);
    return { i, cost: (extra ? 200 : 0) + (repeat ? 100 : 0) + i, ex: { ...ex, defaultSets: Math.min(3, ex.defaultSets) } };
  }).sort((a, b) => a.cost - b.cost);

  let kept = ranked.slice(0, 2);
  for (const next of ranked.slice(2, all.length - 1)) {
    if (secondsFor([...kept, next].map((k) => k.ex), restSeconds) > SHORT_MINUTES * 60) break;
    kept = [...kept, next];
  }
  return { ...tpl, exercises: kept.sort((a, b) => a.i - b.i).map((k) => k.ex) };
}

const COUNT = ["", "one", "two", "three", "four", "five", "six"];
export const countWord = (n: number) => COUNT[n] ?? String(n);

/** "Squats and Push-ups", for what was kept. */
export const namesText = (exercises: { name: string }[]) => listed(exercises.map((ex) => ex.name));

export interface LastWorkout { id: string; name: string; when: string; win: string | null; session: WorkoutSession }

/** The last finished workout before today, and the best thing about it. */
export function lastWorkout(sessions: WorkoutSession[], today: string): LastWorkout | null {
  const last = sessions
    .filter((s) => s?.date && s.date < today && s.status !== "in-progress")
    .reduce<WorkoutSession | null>((best, s) => (!best || s.date > best.date || (s.date === best.date && (s.createdAt || 0) > (best.createdAt || 0)) ? s : best), null);
  if (!last) return null;
  const f = finishSummary({ session: last, history: sessions, today, plan: [] });
  return {
    id: last.id,
    name: f.title,
    when: [capital(whenLabel(last.date, today)), f.minutes ? `${f.minutes} min` : ""].filter(Boolean).join(", "),
    win: f.win ? `${f.win.exercise}: ${f.win.text}` : null,
    session: last,
  };
}
