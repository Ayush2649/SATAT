import { describe, it, expect } from "vitest";
import { compareWithLastTime, whenLabel, formatTopSet, progressForPrompt } from "@/lib/workouts/progress";

const set = (weight: number, reps: number, unit = "kg") => ({ weight, reps, unit, completed: true });
const session = (id: string, date: string, name: string, sets: any[], createdAt = 1) => ({ id, date, createdAt, exercises: [{ name, sets }] });
const TODAY = "2026-12-16"; // a Wednesday

describe("workout progress since last time", () => {
  it("says last Monday 100 kg × 12, today 100 kg × 15, and the growth", () => {
    const past = session("a", "2026-12-14", "Bench Press", [set(100, 12), set(100, 12)]);
    const now = session("b", TODAY, "bench press", [set(100, 15), set(100, 15)], 5);
    const [p] = compareWithLastTime(now, [past, now], TODAY);
    expect(p.line).toContain("Last Monday you did 100 kg × 12 reps; today 100 kg × 15 reps.");
    expect(p.line).toContain("3 more reps at the same weight, up 7.1%");
    expect(p.line).toContain("Total volume up 25% (2,400 → 3,000 kg)");
    expect(p.trend).toBe("up");
    expect(p.volumePct).toBe(25);
    expect(p.next).toBe("Next target: 102.5 kg × 8–10 reps.");
  });

  it("uses the most recent earlier session, not an older or later one", () => {
    const old = session("a", "2026-11-02", "Squat", [set(80, 5)]);
    const recent = session("b", "2026-12-10", "Squat", [set(90, 5)]);
    const later = session("d", "2026-12-20", "Squat", [set(200, 5)]);
    const now = session("c", TODAY, "Squat", [set(95, 5)], 9);
    const [p] = compareWithLastTime(now, [later, old, now, recent], TODAY);
    expect(p.previous?.date).toBe("2026-12-10");
    expect(p.line).toContain("Last Thursday you did 90 kg × 5 reps");
    expect(p.line).toContain("5 kg heavier for the same reps");
    expect(p.next).toBe("Next target: 95 kg × 6 reps.");
  });

  it("reports a drop honestly", () => {
    const past = session("a", "2026-12-15", "Row", [set(60, 10)]);
    const now = session("b", TODAY, "Row", [set(60, 8)], 9);
    const [p] = compareWithLastTime(now, [past], TODAY);
    expect(p.trend).toBe("down");
    expect(p.line).toContain("Yesterday you did 60 kg × 10 reps");
    expect(p.line).toContain("2 fewer reps at the same weight, down");
  });

  it("marks a first-time exercise as new and never invents a past", () => {
    const now = session("b", TODAY, "Deadlift", [set(120, 5)]);
    const [p] = compareWithLastTime(now, [session("a", "2026-12-10", "Squat", [set(90, 5)])], TODAY);
    expect(p.trend).toBe("new");
    expect(p.previous).toBeNull();
    expect(p.line).toBe("First time you've logged this. 120 kg × 5 reps is your starting point.");
  });

  it("compares bodyweight work on reps", () => {
    const past = session("a", "2026-12-09", "Pull-ups", [set(0, 8, "bodyweight")]);
    const now = session("b", TODAY, "Pull Ups", [set(0, 10, "bodyweight")], 9);
    const [p] = compareWithLastTime(now, [past], TODAY);
    expect(p.strengthPct).toBe(25);
    expect(p.volumePct).toBeNull();
    expect(p.line).toContain("bodyweight × 8 reps; today bodyweight × 10 reps. That's 2 more reps, up 25%.");
  });

  it("ignores unticked and empty sets, and sessions with nothing done", () => {
    const past = session("a", "2026-12-10", "Curl", [{ weight: 50, reps: 10, unit: "kg", completed: false }, set(20, 10)]);
    const now = { id: "b", date: TODAY, createdAt: 9, exercises: [{ name: "Curl", sets: [set(22.5, 10), { weight: 30, reps: 0, unit: "kg" }] }, { name: "Empty", sets: [] }] };
    const out = compareWithLastTime(now, [past], TODAY);
    expect(out).toHaveLength(1);
    expect(out[0].previous?.top).toEqual({ weight: 20, reps: 10, unit: "kg" });
    expect(out[0].current.top.weight).toBe(22.5);
  });

  it("compares across pounds and kilograms", () => {
    const past = session("a", "2026-12-10", "Press", [set(100, 5, "lbs")]);
    const now = session("b", TODAY, "Press", [set(50, 5)], 9);
    const [p] = compareWithLastTime(now, [past], TODAY);
    expect(p.trend).toBe("up");
    expect(p.line).toContain("4.64 kg heavier");
  });

  it("labels dates and formats sets", () => {
    expect(whenLabel("2026-12-15", TODAY)).toBe("yesterday");
    expect(whenLabel("2026-12-09", TODAY)).toBe("last Wednesday");
    expect(whenLabel("2026-11-02", TODAY)).toBe("on 2 Nov (44 days ago)");
    expect(formatTopSet({ weight: 62.5, reps: 1, unit: "kg" })).toBe("62.5 kg × 1 rep");
    const now = session("b", TODAY, "Deadlift", [set(120, 5)]);
    expect(progressForPrompt(compareWithLastTime(now, [], TODAY))).toMatch(/^- Deadlift: First time/);
  });
});

import { parseCoachReport } from "@/lib/workouts/workoutMeta";
import { readFileSync } from "node:fs";

describe("the written review on the summary card", () => {
  const report = `Overall Performance – Bench went from 60 kg × 8 to 60 kg × 10.
**What You Did Well**
- Reps up from 8 → 10 at 60 kg.
- Volume up 25%.
Intensity Level – Moderate – well below your max.
Areas to Improve
- Only one lift today.
Next Session Tip
Bench Press: target 60 kg × 12 reps.`;

  it("drops heading words, keeps bullets on their own lines, and leaves intensity to the badge", () => {
    const r = parseCoachReport(report);
    expect(r.volumeHighlight).toBe("Bench went from 60 kg × 8 to 60 kg × 10.\nReps up from 8 → 10 at 60 kg.\nVolume up 25%.");
    expect(r.loadProgression).toBe("Only one lift today.");
    expect(r.nextSessionTip).toBe("Bench Press: target 60 kg × 12 reps.");
    expect(r.intensityBadge).toContain("Moderate");
  });

  it("the review is automatic: no button asks for it, and it starts after a save", () => {
    const src = readFileSync("components/workout/WorkoutPage.tsx", "utf8");
    expect(src).not.toContain("Review this workout");
    expect(src).not.toContain("onClick={handleSummarize}");
    expect(src).toContain("if (needsReview) void handleSummarize(saved, updatedSessions);");
    expect(src).toContain("PROGRESS SINCE LAST TIME");
    expect(src).toContain("const [showFullAnalysis, setShowFullAnalysis] = useState(true);");
  });

  it("the review prompt is built on the logged comparison and forbids invented history", () => {
    const src = readFileSync("app/api/summarize-workout/route.ts", "utf8");
    expect(src).toContain("COMPARISON WITH THE LAST TIME EACH EXERCISE WAS DONE");
    expect(src).toContain("Never invent a previous weight, rep count, date or percentage.");
    expect(src).toContain(".slice(0, 20)");
  });
});
