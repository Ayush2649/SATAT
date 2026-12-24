import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import type { ExerciseLog, SetLog } from "@/types";
import {
  clampWeight,
  clampReps,
  clampDuration,
  parseBodyWeightKg,
  nextSetAfter,
  countSets,
  selectSetsToSave,
  untickedMessage,
  cloneExercisesAsDraft,
  formatVolume,
  voiceSetToKg,
  sanitizeSessionDate,
  canApplyRefreshToLogger,
} from "@/lib/workouts/logging";
import { parseWorkoutDraft } from "@/lib/workouts/draft";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");

const set = (over: Partial<SetLog> = {}): SetLog => ({
  id: Math.random().toString(36).slice(2),
  reps: 0,
  weight: 0,
  unit: "kg",
  completed: false,
  ...over,
});
const ex = (name: string, sets: SetLog[]): ExerciseLog => ({ id: name, name, sets });

describe("W1/W5 finishing never drops typed sets silently", () => {
  // 24 sets: 1 ticked, 3 unticked with reps, 20 blank
  const workout = [
    ex("Bench", [set({ completed: true, reps: 8, weight: 60 }), set({ reps: 8, weight: 60 }), set({ reps: 8 })]),
    ex("Row", [set({ reps: 10, weight: 40 }), ...Array.from({ length: 20 }, () => set())]),
  ];

  it("counts ticked, unticked-with-reps and total sets", () => {
    expect(countSets(workout)).toEqual({ total: 24, ticked: 1, untickedWithReps: 3 });
  });

  it("says how many sets aren't ticked", () => {
    expect(untickedMessage(countSets(workout))).toBe("3 of 24 sets aren't ticked.");
    expect(untickedMessage({ total: 24, ticked: 0, untickedWithReps: 1 })).toBe("1 of 24 sets isn't ticked.");
  });

  it("'Save only ticked' keeps only ticked sets", () => {
    const saved = selectSetsToSave(workout, "ticked");
    expect(saved).toHaveLength(1);
    expect(saved[0].sets).toHaveLength(1);
  });

  it("never saves a set ticked Done with no reps as a 0-rep set", () => {
    const saved = selectSetsToSave([{ id: "e", name: "Squat", sets: [set({ reps: 0 as any, completed: true }), set({ reps: "" as any, completed: true })] } as any], "ticked");
    expect(saved).toEqual([]);
  });

  it("'Save all sets with reps' keeps typed sets, marks them done, drops blank ones", () => {
    const saved = selectSetsToSave(workout, "all-with-reps");
    expect(saved.map((e) => e.sets.length)).toEqual([3, 1]);
    expect(saved.every((e) => e.sets.every((s) => s.completed))).toBe(true);
  });

  it("the page asks with a confirm instead of filtering silently", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toContain("setFinishConfirm(counts)");
    expect(src).toContain('plural(finishConfirm.ticked, "ticked set")');
    expect(src).toContain("I did them all, save");
    expect(src).toContain("Keep editing");
    expect(src).not.toContain("sets.filter((s) => Boolean(s.completed))");
  });
});

describe("W2 summary shows no invented volume", () => {
  it("formats zero volume as a dash", () => {
    expect(formatVolume(0)).toBe("—");
    expect(formatVolume(3240)).toBe("3,240");
  });

  it("the page no longer has the 3,240 placeholder or a made-up Volume PR", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).not.toContain('"3,240"');
    expect(src).not.toContain("Volume PR");
  });
});

describe("W3 loading a past session makes a new draft", () => {
  it("gives new ids and unticks every set", () => {
    let i = 0;
    const past = [ex("Squat", [set({ id: "old-s", completed: true, reps: 5, weight: 100 })])];
    const draft = cloneExercisesAsDraft(past, () => `new-${i++}`);
    expect(draft[0].id).not.toBe("Squat");
    expect(draft[0].sets[0].id).not.toBe("old-s");
    expect(draft[0].sets[0].completed).toBe(false);
    expect(draft[0].sets[0].weight).toBe(100);
    expect(past[0].sets[0].completed).toBe(true); // original untouched
  });

  it("the page asks before replacing and saves to the record being edited only", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toContain("confirmReplace(");
    expect(src).toContain("setPendingLoad({ name, apply })");
    expect(src).toContain("editingSessionId");
    expect(src).not.toContain("if (isEditingSession && todaySession) {");
  });
});

describe("W6 add set copies only real values", () => {
  it("leaves weight blank when the last weight was 0", () => {
    const s = nextSetAfter(set({ weight: 0, reps: 0 }), "x");
    expect(s.weight).toBe(0);
    expect(s.reps).toBe(0);
    expect(s.completed).toBe(false);
  });

  it("copies a real previous weight and reps", () => {
    const s = nextSetAfter(set({ weight: 62.5, reps: 8, completed: true }), "x");
    expect(s).toMatchObject({ weight: 62.5, reps: 8, completed: false, unit: "kg" });
  });

  it("first set ever has nothing invented", () => {
    const s = nextSetAfter(undefined, "x");
    expect(s.weight).toBe(0);
    expect(s.reps).toBe(0);
  });
});

describe("W7/W8 ranges", () => {
  it("clamps weight 0–1000 with decimals", () => {
    expect(clampWeight("62.5")).toBe(62.5);
    expect(clampWeight("-5")).toBe(0);
    expect(clampWeight("5000")).toBe(1000);
    expect(clampWeight("")).toBe(0);
  });

  it("clamps reps to whole 0–999", () => {
    expect(clampReps("8")).toBe(8);
    expect(clampReps("8.7")).toBe(8);
    expect(clampReps("12345")).toBe(999);
    expect(clampReps("-1")).toBe(0);
  });

  it("accepts body weight only between 20 and 400 kg", () => {
    expect(parseBodyWeightKg("")).toBeNull();
    expect(parseBodyWeightKg("0")).toBeNull();
    expect(parseBodyWeightKg("500")).toBeNull();
    expect(parseBodyWeightKg("77.25")).toBe(77.3);
  });

  it("keeps duration within 5–240 min", () => {
    expect(clampDuration(0)).toBe(5);
    expect(clampDuration(300)).toBe(240);
    expect(clampDuration(50)).toBe(50);
  });

  it("body weight save has a double-tap guard and labelled input", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toContain("savingBodyWeightRef.current");
    expect(src).toContain('htmlFor="train-body-weight"');
    expect(src).toContain("durationIsDefault: !durationSet");
  });
});

describe("W9 failed loads show an error with Retry", () => {
  it("tracks load errors and renders Retry, not an empty state", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toContain("sessions: true");
    expect(src).toContain("templates: true");
    expect(src).toContain("bodyWeight: true");
    expect(src).toContain("Couldn't load your workouts. Check your connection.");
    expect(src).toContain("setReloadKey((k) => k + 1)");
  });
});

describe("W11/W12 nothing invented", () => {
  it("template from an empty log no longer invents exercises", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).not.toContain('name: "Incline DB Press"');
  });

  it("labels the 70 kg fallback and the suggested split", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toContain("usingFallbackWeight");
    expect(src).toContain('"SUGGESTED SPLIT"');
    expect(src).not.toContain('"4-Day Upper / Lower Split"');
    expect(src).not.toContain("45 min · ~340 kcal");
  });
});

describe("W14 voice lbs become kg", () => {
  it("converts lbs to kg and flags it", () => {
    expect(voiceSetToKg({ weight: 135, unit: "lbs" })).toEqual({ weight: 61.2, unit: "kg", convertedFromLbs: true });
    expect(voiceSetToKg({ weight: 60, unit: "kg" })).toEqual({ weight: 60, unit: "kg", convertedFromLbs: false });
    expect(voiceSetToKg({ unit: "bodyweight" })).toEqual({ unit: "bodyweight", convertedFromLbs: false });
  });

  it("the voice logger tells the user", () => {
    expect(read("components/workout/VoiceLogModal.tsx")).toContain("converted to kg");
  });
});

describe("W15 refresh and draft date", () => {
  it("a refresh may only replace the logger when nothing is unsaved", () => {
    expect(canApplyRefreshToLogger({ hasUnsavedWork: true })).toBe(false);
    expect(canApplyRefreshToLogger({ hasUnsavedWork: false })).toBe(true);
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toContain("canApplyRefreshToLogger({ hasUnsavedWork: hasUnsavedWorkRef.current })");
    expect(src).toContain('label: "Discard"');
  });

  const ctx = { userId: "u1", today: "2026-12-11", now: 1_000_000 };
  const raw = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      v: 1, userId: "u1", day: "2026-12-11", savedAt: 999_000,
      exercises: [{ id: "e", name: "Bench", sets: [{ id: "s", reps: 8, weight: 60, unit: "kg", completed: false }] }],
      cardioLogs: [], duration: 45, title: "", isEditingSession: true, ...over,
    });

  it("restores the draft's own session date", () => {
    expect(parseWorkoutDraft(raw({ date: "2026-12-09" }), ctx)!.date).toBe("2026-12-09");
  });

  it("falls back to today for old drafts or a future/garbage date", () => {
    expect(parseWorkoutDraft(raw(), ctx)!.date).toBe("2026-12-11");
    expect(parseWorkoutDraft(raw({ date: "2026-12-25" }), ctx)!.date).toBe("2026-12-11");
    expect(parseWorkoutDraft(raw({ date: "nope" }), ctx)!.date).toBe("2026-12-11");
  });
});

describe("W16/W17/W18/W20 small fixes", () => {
  const src = read("components/workout/WorkoutPage.tsx");

  it("exercise remove and template delete offer Undo", () => {
    expect(src.match(/runUndoable\(/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain('label: "Undo"');
  });

  it("uses plural() instead of hand-built counts", () => {
    expect(src).not.toMatch(/\} mvts/);
    expect(src).not.toContain("{exercises.length} Exercises");
    expect(src).toContain('plural(exercises.length, "exercise")');
  });

  it("drops jargon and the dead RPE column", () => {
    expect(src).not.toContain("Complete & Analyze Session");
    expect(src).not.toContain("Computed telemetry locally");
    expect(src).not.toContain(">RPE<");
    expect(src).toContain('"Finish workout"');
  });

  it("session date ignores blanks and future days", () => {
    expect(sanitizeSessionDate("", "2026-12-11")).toBeNull();
    expect(sanitizeSessionDate("2026-12-20", "2026-12-11")).toBe("2026-12-11");
    expect(sanitizeSessionDate("2026-12-01", "2026-12-11")).toBe("2026-12-01");
    expect(src).toContain("max={today}");
  });
});

describe("Quick Track opens the logger on Train", () => {
  it("switches an open Train page to the logger", () => {
    expect(read("components/navigation/TrackSheet.tsx")).toContain("window.dispatchEvent(new CustomEvent(OPEN_WORKOUT_LOGGER_EVENT)); handleAction(\"/dashboard/workout\");");
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toMatch(/addEventListener\(OPEN_WORKOUT_LOGGER_EVENT, open\)/);
    expect(src).toContain('const open = () => { setView("log");');
  });
});

describe("A saved workout can be deleted", () => {
  it("offers Delete while editing a saved workout, even after removing every exercise, with Undo", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(read("lib/firestore.ts")).toContain('export const deleteWorkoutSession = writes(["workouts"], deleteWorkoutSessionDirect);');
    expect(src).toContain("commit: () => deleteWorkoutSession(id),");
    expect(src).toMatch(/: editingSaved \? \(\s*<div className="pt-2">[\s\S]{0,400}\{deleteSavedButton\}/);
    expect(src).toContain('action: { label: "Undo", onClick: () => handle.undo() }');
    expect(src).toMatch(/onClick=\{handleDeleteSession\}[\s\S]{0,600}Delete this workout/);
  });
});
