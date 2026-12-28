import { describe, it, expect } from "vitest";
import { EXERCISE_LIST, findExerciseGuide, loadExerciseGuideDetails, normalizeExerciseName } from "@/lib/workouts/exerciseGuides";
import { EXERCISE_FILTERS, buildExercise, isBodyweightExercise, suggestExercises } from "@/lib/workouts/exerciseSearch";
import { isTimedExercise } from "@/lib/workouts/sets";

const first = (q: string) => suggestExercises(q, [])[0]?.name;

describe("the exercise list covers beginners", () => {
  it("finds knee push-ups however they are written", () => {
    for (const q of ["Knee Pushups", "knee push ups", "Knee Push-up", "knee push u", "kneeling pushups"]) {
      expect(first(q), q).toBe("Knee Push-ups");
    }
    const guide = findExerciseGuide("Knee Pushups")!;
    expect(guide.similar).toBe(false);
    expect(guide.name).toBe("Knee Push-ups");
  });

  it("knows the common home, beginner and Indian names", () => {
    const wanted: Record<string, string> = {
      "wall push ups": "Wall Push-ups", "diamond pushups": "Close-Grip Push-ups", dand: "Hindu Push-ups", baithak: "Hindu Squats",
      "sit to stand": "Chair Squats", "surya namaskar": "Sun Salutation", skipping: "Jump Rope", "jumping jacks": "Jumping Jacks",
      burpee: "Burpees", "donkey kick": "Donkey Kicks", "fire hydrant": "Fire Hydrants", clamshell: "Clamshells",
      "assisted pull up": "Assisted Pull-ups", "bicycle crunch": "Bicycle Crunches", "child pose": "Child's Pose", "cobra": "Cobra Stretch",
      "sumo squat": "Bodyweight Sumo Squats", "hex bar deadlift": "Trap Bar Deadlift", "reverse pec deck": "Reverse Pec Deck",
    };
    for (const [q, name] of Object.entries(wanted)) expect(first(q), q).toBe(name);
  });

  it("has well over 200 exercises, each with a unique name", () => {
    expect(EXERCISE_LIST.length).toBeGreaterThan(230);
    expect(new Set(EXERCISE_LIST.map((e) => normalizeExerciseName(e.name))).size).toBe(EXERCISE_LIST.length);
  });

  it("gives every exercise plain steps", async () => {
    for (const e of EXERCISE_LIST) {
      const d = await loadExerciseGuideDetails(e.id);
      expect(d?.steps.length, e.name).toBeGreaterThan(0);
      for (const s of d!.steps) expect(s.length, e.name).toBeGreaterThan(8);
    }
  });

  it("asks for reps on bodyweight moves, seconds on stretches, kg on weights", () => {
    expect(isBodyweightExercise("Knee Push-ups")).toBe(true);
    expect(isBodyweightExercise("Jumping Jacks")).toBe(true);
    expect(isBodyweightExercise("Weighted Dips")).toBe(false);
    expect(isBodyweightExercise("Dumbbell Hip Thrust")).toBe(false);
    for (const n of ["Hip Flexor Stretch", "Child's Pose", "Cobra Stretch", "Downward Dog", "Knee Plank", "Hollow Hold", "Dead Hang", "L-Sit"]) {
      expect(isTimedExercise({ name: n }), n).toBe(true);
      expect(buildExercise(n, undefined).sets[0].durationSeconds, n).toBe(30);
    }
    for (const n of ["Plank Jacks", "Plank Shoulder Taps", "Side Plank Hip Dips", "Cat-Cow", "Arm Circles"]) {
      expect(isTimedExercise({ name: n }), n).toBe(false);
    }
  });
});

describe("browsing the list", () => {
  it("every filter finds at least six exercises", () => {
    for (const f of EXERCISE_FILTERS) expect(suggestExercises("", [], 100, f).length, f).toBeGreaterThanOrEqual(6);
  });

  it("No equipment never offers something that needs a bar, band or weight", () => {
    const names = suggestExercises("", [], 300, "No equipment").map((s) => s.name);
    expect(names).toContain("Knee Push-ups");
    for (const n of ["Pull-ups", "Banded Squats", "Goblet Squat", "Tricep Dips", "Hanging Knee Raises", "TRX Rows"]) expect(names).not.toContain(n);
  });

  it("keeps the user's own exercises first, inside the filter too", () => {
    expect(suggestExercises("", ["Bench Press", "Squats"], 5, "Legs")[0]).toEqual({ name: "Squats", mine: true });
    expect(suggestExercises("", ["Bench Press", "Squats"], 100, "Legs").map((s) => s.name)).not.toContain("Bench Press");
  });

  it("typing a muscle finds its exercises after any name matches", () => {
    const glutes = suggestExercises("glutes", [], 40).map((s) => s.name);
    expect(glutes[0]).toMatch(/glute/i);
    expect(glutes).toContain("Donkey Kicks");
  });
});
