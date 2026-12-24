import type { WorkoutTemplate, ExerciseLog, SetLog, TemplateExercise } from "@/types";
import { generateId } from "@/lib/utils";
import { exerciseKey, previousSetFor } from "@/lib/workouts/history";
import { DEFAULT_HOLD_SECONDS, hasWork, isTimedExercise, setSeconds } from "@/lib/workouts/sets";

/**
 * Normalizes a WorkoutTemplate into canonical ExerciseLog[] for an active workout logger session.
 * Guarantees zero `undefined` properties (such as weight on bodyweight exercises),
 * producing the exact canonical shape expected by the workout logger and Firestore.
 */
export function normalizeTemplateToExercises(
  template: WorkoutTemplate,
  idGenerator: () => string = generateId,
  lastSetsByExercise?: Map<string, SetLog[]>
): ExerciseLog[] {
  // Built-in and onboarding templates carry generic weights that are not the
  // user's. Only prefill weights the user chose (custom templates) or lifted.
  const templateWeightsAreTheUsers =
    !template.isPreset && !template.isOnboarding && template.source !== "system" && template.source !== "onboarding";

  return template.exercises.map((te) => {
    const lastSets = lastSetsByExercise?.get(exerciseKey(te.name));
    // Plans keep a hold's seconds in defaultReps.
    const holdSeconds = isTimedExercise({ name: te.name })
      ? setSeconds({ reps: te.defaultReps }) || DEFAULT_HOLD_SECONDS
      : 0;
    const exercise: ExerciseLog = {
      id: idGenerator(),
      name: te.name,
      sets: Array.from({ length: te.defaultSets }, (_, setIndex) => {
        // The numbers done last time, set by set; the plan's own only without history.
        const previous = previousSetFor(lastSets, setIndex);
        const lastDone = previous && hasWork(previous) ? previous : undefined;
        const seconds = holdSeconds ? (lastDone && setSeconds(lastDone)) || holdSeconds : 0;
        const set: SetLog = {
          id: idGenerator(),
          reps: seconds || (lastDone && lastDone.reps > 0 ? lastDone.reps : te.defaultReps),
          unit: te.defaultUnit,
          completed: false,
          ...(seconds ? { durationSeconds: seconds } : {}),
        };

        // For bodyweight exercises, weight is not applicable and must NEVER be set to undefined.
        // For weighted movements (kg/lbs): last logged weight, else the user's own
        // template weight, else 0 (shown as an empty field).
        if (te.defaultUnit !== "bodyweight") {
          if (previous && previous.unit !== "bodyweight" && (previous.weight ?? 0) > 0) {
            set.weight = previous.weight;
          } else {
            set.weight = templateWeightsAreTheUsers ? te.defaultWeight ?? 0 : 0;
          }
        }

        return set;
      }),
    };

    return exercise;
  });
}

/**
 * Normalizes an active ExerciseLog[] into TemplateExercise[] when saving a custom template.
 * Guarantees zero `undefined` properties are saved to the workoutTemplates Firestore collection.
 */
export function normalizeExercisesToTemplateExercises(
  exercises: ExerciseLog[],
  idGenerator: () => string = generateId
): TemplateExercise[] {
  return exercises.map((ex) => {
    const firstSet = ex.sets[0];
    const isBw = firstSet?.unit === "bodyweight";

    const te: TemplateExercise = {
      id: idGenerator(),
      name: ex.name,
      defaultSets: ex.sets.length,
      defaultReps: (firstSet && isTimedExercise(ex) && setSeconds(firstSet)) || (firstSet?.reps ?? 8),
      defaultUnit: firstSet?.unit ?? "kg",
    };

    if (!isBw) {
      te.defaultWeight = firstSet?.weight ?? 0;
    }

    return te;
  });
}

/**
 * Recursively inspects an object for undefined values that would trigger
 * Firestore's `Unsupported field value: undefined` serialization failure.
 */
export function findUndefinedPaths(data: unknown, path = ""): string[] {
  if (data === undefined) {
    return [path || "<root>"];
  }

  if (data === null || typeof data !== "object") {
    return [];
  }

  const undefinedPaths: string[] = [];

  if (Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      const currentPath = `${path}[${i}]`;
      if (data[i] === undefined) {
        undefinedPaths.push(currentPath);
      } else {
        undefinedPaths.push(...findUndefinedPaths(data[i], currentPath));
      }
    }
  } else {
    for (const [key, val] of Object.entries(data)) {
      const currentPath = path ? `${path}.${key}` : key;
      if (val === undefined) {
        undefinedPaths.push(currentPath);
      } else {
        undefinedPaths.push(...findUndefinedPaths(val, currentPath));
      }
    }
  }

  return undefinedPaths;
}

