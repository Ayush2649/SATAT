import { describe, expect, it } from "vitest";
import type { ExerciseLog } from "@/types";
import { renameExercise } from "@/lib/workouts/exerciseSearch";
import { setColumns } from "@/lib/workouts/sets";

const ex = (name: string, set: object, over: object = {}): ExerciseLog =>
  ({ id: "e1", name, sets: [{ id: "s1", completed: true, ...set }], ...over }) as ExerciseLog;
const press = ex("Benchpres", { reps: 8, weight: 60, unit: "kg" }, { notes: "slow" });

describe("renaming an exercise", () => {
  it("keeps the sets, numbers, ticks and notes", () => {
    expect(renameExercise(press, "  Bench   Press ")).toEqual({ ...press, name: "Bench Press" });
    expect(press.name).toBe("Benchpres");
  });
  it("allows a name we do not know, and a change of capitals only", () => {
    expect(renameExercise(press, "Garage Press")).toEqual({ ...press, name: "Garage Press" });
    expect(renameExercise(press, "benchpres").name).toBe("benchpres");
  });
  it("ignores an empty or unchanged name", () => {
    expect(renameExercise(press, "   ")).toBe(press);
    expect(renameExercise(press, "Benchpres")).toBe(press);
  });
  it("turns reps into seconds for a hold, and back again", () => {
    const plank = renameExercise(ex("Squats", { reps: 30, weight: 0, unit: "kg" }), "Plank");
    expect(setColumns(plank)).toEqual({ weight: false, amount: "seconds" });
    expect(plank.sets[0]).toMatchObject({ durationSeconds: 30, completed: true });
    const back = renameExercise(plank, "Squats");
    expect(setColumns(back)).toEqual({ weight: true, amount: "reps" });
    expect(back.sets[0]).toMatchObject({ reps: 30, unit: "kg", weight: 0 });
  });
  it("a hold keeps its seconds under a name we do not know", () => {
    const hold = ex("Plank", { reps: 40, durationSeconds: 40, unit: "bodyweight" });
    expect(setColumns(renameExercise(hold, "Core Thing"))).toEqual({ weight: false, amount: "seconds" });
  });
  it("asks for kg when the new exercise needs it, and never drops a weight", () => {
    const pulldown = renameExercise(ex("Pull-ups", { reps: 8, unit: "bodyweight" }), "Lat Pulldown");
    expect(setColumns(pulldown).weight).toBe(true);
    expect(renameExercise(ex("Lat Pulldown", { reps: 8, weight: 10, unit: "kg" }), "Pull-ups").sets[0]).toMatchObject({ weight: 10, unit: "kg" });
    expect(setColumns(renameExercise(ex("Lat Pulldown", { reps: 8, weight: 0, unit: "kg" }), "Pull-ups")).weight).toBe(false);
  });
});
