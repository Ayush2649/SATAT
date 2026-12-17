import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { VoiceWorkoutLooseSchema, normaliseVoiceWorkout } from "@/lib/workouts/voiceParse";

const run = (raw: unknown) => normaliseVoiceWorkout(VoiceWorkoutLooseSchema.parse(raw));

describe("voice workout parsing", () => {
  it("keeps a complete log as it is", () => {
    const out = run({
      exercises: [{ name: "Bench Press", sets: [{ reps: 10, weight: 60, unit: "kg" }] }],
      cardio: [{ activity: "running", durationMinutes: 30, distanceKm: 5 }],
    });
    expect(out.exercises).toEqual([{ name: "Bench Press", sets: [{ reps: 10, weight: 60, unit: "kg" }] }]);
    expect(out.cardio).toEqual([{ activity: "running", durationMinutes: 30, distanceKm: 5 }]);
    expect(out.skipped).toEqual([]);
  });

  it("cardio with no duration no longer fails the whole log; it is skipped with a reason", () => {
    const out = run({
      exercises: [{ name: "Squat", sets: [{ reps: 5, weight: 100, unit: "kg" }] }],
      cardio: [{ activity: "running" }],
    });
    expect(out.exercises).toHaveLength(1);
    expect(out.cardio).toEqual([]);
    expect(out.skipped).toEqual(["Running: say how long it lasted, for example \"running for 20 minutes\"."]);
  });

  it("never invents a duration", () => {
    for (const durationMinutes of [undefined, null, 0, -5, "abc"]) {
      expect(run({ exercises: [], cardio: [{ activity: "cycling", durationMinutes }] }).cardio).toEqual([]);
    }
  });

  it("accepts numbers the model sent as text, and null optional fields", () => {
    const out = run({
      exercises: [{ name: " Curl ", sets: [{ reps: "12", weight: "15", unit: "kg" }, { reps: 10, weight: null, unit: "bodyweight" }] }],
      cardio: [{ activity: "walking", durationMinutes: "45", distanceKm: null }],
    });
    expect(out.exercises).toEqual([{ name: "Curl", sets: [{ reps: 12, weight: 15, unit: "kg" }, { reps: 10, unit: "bodyweight" }] }]);
    expect(out.cardio).toEqual([{ activity: "walking", durationMinutes: 45 }]);
  });

  it("drops broken sets and unknown activities without failing", () => {
    const out = run({
      exercises: [
        { name: "Row", sets: [{ weight: 40, unit: "kg" }, { reps: 8, weight: 40, unit: "stone" }] },
        { name: "Mystery", sets: [] },
        { sets: [{ reps: 5, unit: "kg" }] },
      ],
      cardio: [{ activity: "skydiving", durationMinutes: 10 }, "nonsense"],
    });
    expect(out.exercises).toEqual([{ name: "Row", sets: [{ reps: 8, weight: 40, unit: "kg" }] }]);
    expect(out.cardio).toEqual([]);
    expect(out.skipped).toEqual(["Mystery: say the reps, for example \"3 sets of 10\"."]);
  });

  it("missing or malformed sections become empty lists", () => {
    expect(run({})).toEqual({ exercises: [], cardio: [], skipped: [] });
    expect(run({ exercises: "none", cardio: null })).toEqual({ exercises: [], cardio: [], skipped: [] });
  });

  it("the route never shows a technical error to the user, and the screen shows what was skipped", () => {
    const route = fs.readFileSync("app/api/voice-workout/route.ts", "utf8");
    expect(route).toContain("VoiceWorkoutLooseSchema");
    expect(route).toContain("normaliseVoiceWorkout");
    expect(route).not.toMatch(/error:\s*err\.message/);
    const modal = fs.readFileSync("components/workout/VoiceLogModal.tsx", "utf8");
    expect(modal).toContain("data.skipped");
    expect(modal).toContain("Not added");
  });
});
