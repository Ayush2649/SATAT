import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { detectPastPeriod, asksForLatestRecord, describePeriod } from "@/lib/orbit/periodPhrases";
import { inferContextRequirements } from "@/lib/orbit/contextRequirement";
import { resolveTemporalReference } from "@/lib/orbit/temporalResolver";
import { classifyOrbitIntentDetailed } from "@/lib/orbit/intentClassifier";
import { formatPeriodTasks } from "@/lib/orbit/periodRecords";
import { newestFirst } from "@/lib/orbit/contextEngine";

// Wednesday 16 December 2026, 10:00 in India.
const NOW = new Date("2026-12-16T04:30:00Z");
const TZ = "Asia/Kolkata";
const period = (q: string) => detectPastPeriod(q, TZ, NOW);

describe("Orbit understands a named past day", () => {
  it.each([
    ["What workout did I do 5 days ago?", "date:2026-12-11"],
    ["what did I eat three days ago", "date:2026-12-13"],
    ["Which workout did I do 10 days ago?", "date:2026-12-06"],
    ["what did i do the day before yesterday", "date:2026-12-14"],
    ["What did I eat on Monday?", "date:2026-12-14"],
    ["How was my workout last Friday?", "date:2026-12-11"],
    ["what did I train last Wednesday", "date:2026-12-09"],
    ["What did I eat on December 12?", "date:2026-12-12"],
    ["workout on 2nd Nov", "date:2026-11-02"],
    ["what did I eat on 25 December", "date:2025-12-25"],
    ["what did I lift a week ago", "date:2026-12-09"],
    ["tasks I finished 4 days ago", "date:2026-12-12"],
  ])("%s → %s", (q, want) => expect(period(q)).toBe(want));
});

describe("Orbit understands a named span", () => {
  it.each([
    ["How were my workouts in the last 10 days?", "range:2026-12-07..2026-12-16"],
    ["what did I eat over the past 3 weeks", "range:2026-11-26..2026-12-16"],
    ["review my training for the past month", "range:2026-11-17..2026-12-16"],
    ["how many workouts this month", "range:2026-12-01..2026-12-16"],
    ["my meals in the last fortnight", "range:2026-12-03..2026-12-16"],
    ["last 400 days of workouts", "range:2026-09-18..2026-12-16"],
  ])("%s → %s", (q, want) => expect(period(q)).toBe(want));
});

describe("what it leaves alone", () => {
  it.each([
    "What did I eat this week?", "how was my last week", "last 7 days of meals", "what did I eat today", "what did I eat yesterday",
    "two weeks ago I felt strong", "Plan my workout for Monday", "remind me on December 20", "What's due on Friday?",
    "I may skip leg day", "bench 100 kg for 12 reps", "should I train on Sunday", "dec 12 kg dumbbells",
  ])("%s", (q) => expect(period(q)).toBeUndefined());

  it("knows when the newest record is wanted", () => {
    expect(asksForLatestRecord("What was my last workout?")).toBe(true);
    expect(asksForLatestRecord("show my most recent meal")).toBe(true);
    expect(asksForLatestRecord("how was last week")).toBe(false);
  });
});

describe("the date reaches the data lookup", () => {
  it("a named day becomes that one day", () => {
    const req = inferContextRequirements("What workout did I do 5 days ago?", TZ, NOW);
    expect(req.temporalScope).toBe("date:2026-12-11");
    expect(req.domains).toContain("workouts");
    const r = resolveTemporalReference(req.temporalScope!, TZ, NOW)!;
    // Days are carried as UTC-midnight markers, the resolver's convention for every scope.
    expect(r.start.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-12-12T00:00:00.000Z");
  });
  it("a span covers its first and last day", () => {
    const r = resolveTemporalReference("range:2026-12-07..2026-12-16", TZ, NOW)!;
    expect((r.end.getTime() - r.start.getTime()) / 86_400_000).toBe(10);
  });
  it("the week phrases still mean the rolling week", () => {
    expect(inferContextRequirements("What did I eat this week?", TZ, NOW).temporalScope).toBe("thisWeek");
    expect(inferContextRequirements("what did I eat yesterday", TZ, NOW).temporalScope).toBe("yesterday");
    expect(inferContextRequirements("What was my last workout?", TZ, NOW).temporalScope).toBe("recent");
  });
  it("these questions are treated as questions about the user's own data", () => {
    for (const q of ["What workout did I do 5 days ago?", "how was training last Friday", "What was my last workout?", "meals on December 12"]) {
      expect(["PERSONAL_CONTEXT", "HISTORICAL_ANALYSIS"], q).toContain(classifyOrbitIntentDetailed(q).intent);
    }
  });
  it("describes the period for the prompt", () => {
    expect(describePeriod("date:2026-12-11", TZ, NOW)).toBe("11 December 2026 (Friday, 5 days ago)");
    expect(describePeriod("range:2026-12-07..2026-12-16", TZ, NOW)).toBe("7 December 2026 to 16 December 2026 (10 days)");
    expect(describePeriod("thisWeek", TZ, NOW)).toBeNull();
  });
});

describe("task names and record order", () => {
  it("lists every task by its real title with what happened to it", () => {
    const text = formatPeriodTasks([
      { title: "Prepare quarterly investor update deck", status: "completed", completedAt: 1796957470812, dueDate: "2026-12-11", priority: "high" },
      { title: "Book dentist", status: "pending", dueDate: "2026-12-15" },
      { title: "  ", status: "pending" },
    ], TZ);
    expect(text).toBe('- "Prepare quarterly investor update deck": completed on 2026-12-11, due 2026-12-11, high priority\n- "Book dentist": not done yet, due 2026-12-15');
    expect(formatPeriodTasks([], TZ)).toBe("No tasks in this period.");
  });
  it("puts the newest record first whatever order the database gave", () => {
    const out = newestFirst([{ date: "2026-11-02", createdAt: 1 }, { date: "2026-12-11", createdAt: 2 }, { date: "2026-12-11", createdAt: 9 }]);
    expect(out.map(r => `${r.date}:${r.createdAt}`)).toEqual(["2026-12-11:9", "2026-12-11:2", "2026-11-02:1"]);
  });
  it("Orbit's prompt carries task names and the named period", () => {
    const src = readFileSync("app/api/aria/route.ts", "utf8");
    expect(src).toContain("=== TASKS IN THIS PERIOD ===");
    expect(src).toContain("Never invent a task title.");
    expect(src).toContain("[THE USER IS ASKING ABOUT: ${namedPeriodLabel}]");
  });
});
