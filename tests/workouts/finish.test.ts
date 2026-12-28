import { describe, expect, it } from "vitest";
import type { WorkoutSession, WorkoutTemplate } from "@/types";
import { finishSummary, workoutDaysThisWeek } from "@/lib/workouts/finish";
import { editedWorkout, newestFirst, starterChoices } from "@/lib/workouts/savedWorkouts";
import { buildLastSetsByExercise } from "@/lib/workouts/history";
import { isBestYet, compareWithLastTime } from "@/lib/workouts/progress";
import { homeWorkout } from "@/lib/workouts/homeWorkout";
import { WORKOUT_PRESETS } from "@/lib/workoutPresets";

const TODAY = "2026-12-24"; // a Thursday
type SetIn = [weight: number, reps: number];
const session = (id: string, date: string, exercises: Record<string, SetIn[]>, over: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id, userId: "u", date, durationMinutes: 45, createdAt: Number(date.replace(/-/g, "")),
  exercises: Object.entries(exercises).map(([name, sets]) => ({
    id: `${id}-${name}`, name,
    sets: sets.map(([weight, reps], i) => ({ id: `${id}${i}`, reps, unit: weight ? "kg" : "bodyweight", ...(weight ? { weight } : {}), completed: true })),
  })),
  ...over,
} as WorkoutSession);
const plan = (...names: string[]) => names.map((name, i) => ({ id: `p${i}`, userId: "u", name, exercises: [], createdAt: 0 })) as unknown as WorkoutTemplate[];
const finish = (s: WorkoutSession, history: WorkoutSession[] = [], over = {}) =>
  finishSummary({ session: s, history, today: TODAY, plan: [], ...over });

describe("finish screen", () => {
  it("counts training days from Monday, once each, and only finished ones", () => {
    const days = ["2026-12-20", "2026-12-21", "2026-12-21", "2026-12-23", "2026-12-24"].map((d, i) => session(`s${i}`, d, {}));
    expect(workoutDaysThisWeek(days, TODAY)).toBe(3);
    expect(workoutDaysThisWeek([session("x", TODAY, {}, { status: "in-progress" } as any)], TODAY)).toBe(0);
    expect(workoutDaysThisWeek([session("x", "2026-12-21", {})], "2026-12-27")).toBe(1); // Sunday ends the week
  });

  it("shows the real numbers, and no time when it is only the default", () => {
    const s = session("a", TODAY, { "Bench Press": [[60, 10], [60, 8]], Plank: [[0, 40]] }, { name: "Push Day" });
    expect(finish(s)).toMatchObject({ title: "Push Day", minutes: 45, sets: 3, liftedKg: 1080, week: { done: 1, target: null } });
    expect(finish({ ...s, durationIsDefault: true } as any).minutes).toBeNull();
  });

  it("picks what beat last time, in plain words", () => {
    const now = session("now", TODAY, { "Bench Press": [[62.5, 10]] });
    const win = (before: SetIn) => finish(now, [session("old", "2026-12-17", { "Bench Press": [before] })]).win;
    expect(win([60, 10])).toEqual({ exercise: "Bench Press", text: "2.5 kg heavier than last time", best: false });
    expect(win([62.5, 8])?.text).toBe("2 more reps at 62.5 kg");
    expect(win([62.5, 9])?.text).toBe("1 more rep at 62.5 kg");
    expect(win([70, 10])).toBeNull();
  });

  it("puts a personal best before a bigger jump", () => {
    const history = [
      session("a", "2026-12-10", { Squats: [[80, 5]], "Bicep Curls": [[20, 12]] }),
      session("b", "2026-12-17", { Squats: [[80, 6]], "Bicep Curls": [[10, 8]] }),
    ];
    const now = session("now", TODAY, { Squats: [[80, 7]], "Bicep Curls": [[15, 8]] });
    expect(isBestYet("Squats", now, history)).toBe(true);
    expect(isBestYet("Bicep Curls", now, history)).toBe(false);
    expect(finish(now, history).win).toEqual({ exercise: "Squats", text: "1 more rep at 80 kg", best: true });
  });

  it("one earlier workout is not enough to call it a best", () => {
    expect(isBestYet("Squats", session("n", TODAY, { Squats: [[90, 5]] }), [session("a", "2026-12-10", { Squats: [[80, 5]] })])).toBe(false);
  });

  it("a first workout promises a comparison, and names the plan's next one", () => {
    const f = finish(session("a", TODAY, { Squats: [[80, 5]] }, { name: "Leg Day" }), [], { plan: plan("Push Day", "Leg Day", "Pull Day"), daysPerWeek: 3 });
    expect(f).toMatchObject({ win: null, next: "Pull Day", week: { done: 1, target: 3 } });
    expect(f.note).toContain("Next time");
  });

  it("cardio alone has no lifting to praise", () => {
    expect(finish(session("c", TODAY, {}))).toMatchObject({ sets: 0, liftedKg: 0, win: null, note: null, next: null });
  });
});

describe("past workouts", () => {
  const before = session("a", "2026-12-20", {}, { createdAt: 111, bodyWeightKg: 70, cardioLogs: [{ id: "c" }] } as any);
  it("an edit keeps when it was saved and the weight that day", () => {
    expect(editedWorkout(before, { createdAt: 999, bodyWeightKg: 75, durationMinutes: 50 })).toMatchObject({ createdAt: 111, bodyWeightKg: 70, durationMinutes: 50 });
  });
  it("cardio taken out is cleared, not left behind", () => {
    expect(editedWorkout<Partial<WorkoutSession>>(before, {}).cardioLogs).toEqual([]);
  });
  it("lists by day, then by time saved", () => {
    const ids = newestFirst([session("old", "2026-12-01", {}), session("am", TODAY, {}, { createdAt: 1 }), session("pm", TODAY, {}, { createdAt: 2 })]).map((s) => s.id);
    expect(ids).toEqual(["pm", "am", "old"]);
  });
  it("Home calls an unfinished edit an edit, not a workout to continue", () => {
    const draft = { exercises: before.exercises, title: "Pull Day" };
    expect(homeWorkout({ today: TODAY, plan: [], sessions: [], draft: { ...draft, editingSessionId: "a" } })).toMatchObject({ title: "Pull Day", cta: "Continue editing", subtitle: "Changes not saved yet" });
    expect(homeWorkout({ today: TODAY, plan: [], sessions: [], draft })?.cta).toBe("Continue workout");
  });
  it("'last time' for an earlier day never comes from a later one", () => {
    const all = [session("a", "2026-12-10", { Squats: [[80, 5]] }), session("b", "2026-12-20", { Squats: [[90, 5]] })];
    expect(buildLastSetsByExercise(all, "2026-12-15").get("squats")?.[0].weight).toBe(80);
    expect(buildLastSetsByExercise(all, TODAY).get("squats")?.[0].weight).toBe(90);
  });
  it("strength is described without jargon", () => {
    const [p] = compareWithLastTime(session("n", TODAY, { Squats: [[90, 5]] }), [session("a", "2026-12-17", { Squats: [[80, 5]] })], TODAY);
    expect(p.line).toContain("10 kg heavier for the same reps, up about 12.5% in strength");
    expect(p.line).not.toMatch(/estimated max|volume/i);
  });
});

describe("starter workouts", () => {
  it("leaves out the ones already in the plan", () => {
    const left = starterChoices(plan("Push Day", "pull day", "Leg Day"), WORKOUT_PRESETS).map((t) => t.name);
    expect(left).toHaveLength(2);
    expect(left).not.toContain("Pull Day");
    expect(starterChoices([], WORKOUT_PRESETS)).toHaveLength(5);
  });
});
