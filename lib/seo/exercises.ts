import guideDetails from "@/lib/workouts/data/exercise-guide-details.json";
import { EXERCISE_LIST, findExerciseGuide, type ExerciseGuideDetails, type ExerciseGuideMatch } from "@/lib/workouts/exerciseGuides";

/** The public "how to do ..." pages, built from the same guides the app shows during a workout. */
const DETAILS = guideDetails as unknown as Record<string, ExerciseGuideDetails>;

export interface ExercisePage {
  id: string;
  name: string;
  /** Main muscle in plain words, or "warm-up and cardio" / "stretching". */
  group: string;
  muscles: string[];
  secondary: string[];
  /** "No equipment", "Barbell", ...; empty when the guide doesn't say what is needed. */
  equipment: string;
  home: boolean;
  level: string;
  steps: string[];
  guide: ExerciseGuideMatch;
  /** Short guides stay out of search results: a page with two lines doesn't help anyone searching. */
  index: boolean;
}

const EQUIPMENT: Record<string, string> = {
  "body only": "Bodyweight",
  kettlebells: "Kettlebell",
  bands: "Resistance band",
  "e-z curl bar": "EZ curl bar",
  other: "",
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const equipmentName = (raw: string | null, home: boolean) =>
  home ? "No equipment" : raw === null ? "" : raw in EQUIPMENT ? EQUIPMENT[raw] : capital(raw);
const PLAIN_MUSCLE: Record<string, string> = { lats: "lats (back)", abdominals: "abs", quadriceps: "quads (front of thighs)", traps: "traps (upper back)", abductors: "outer thighs", adductors: "inner thighs" };
export const muscleName = (m: string) => PLAIN_MUSCLE[m] ?? m;

const words = (steps: string[]) => steps.join(" ").split(/\s+/).length;

export const EXERCISE_PAGES: ExercisePage[] = EXERCISE_LIST.flatMap((e) => {
  const d = DETAILS[e.id];
  const guide = findExerciseGuide(e.name);
  if (!d || !guide || guide.id !== e.id) return [];
  return [{
    id: e.id,
    name: e.name,
    group: e.kind === "cardio" ? "warm-up and cardio" : e.kind === "stretch" ? "stretching" : e.muscle,
    muscles: d.muscles,
    secondary: d.secondary,
    equipment: equipmentName(d.equipment, e.home),
    home: e.home,
    level: d.level === "expert" ? "advanced" : d.level,
    steps: d.steps,
    guide,
    index: d.steps.length >= 3 && words(d.steps) >= 40,
  }];
});

const ORDER = ["chest", "shoulders", "triceps", "biceps", "forearms", "lats", "middle back", "lower back", "traps", "abdominals", "glutes", "quadriceps", "hamstrings", "calves", "abductors", "adductors", "full body", "warm-up and cardio", "stretching"];

export const EXERCISE_GROUPS = Array.from(new Set(EXERCISE_PAGES.map((e) => e.group)))
  .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99))
  .map((name) => ({ name, exercises: EXERCISE_PAGES.filter((e) => e.group === name) }));

export const findExercisePage = (id: string) => EXERCISE_PAGES.find((e) => e.id === id) ?? null;

/** Others for the same muscle: ones that can be done at home first, then the rest. */
export function similarExercises(page: ExercisePage, limit = 6): ExercisePage[] {
  const same = EXERCISE_PAGES.filter((e) => e.group === page.group && e.id !== page.id && e.index);
  return [...same.filter((e) => e.home), ...same.filter((e) => !e.home)].slice(0, limit);
}
