import { describe, it, expect } from "vitest";
import {
  STEP_GOAL, MAX_STEPS, WATCH_DAY_MESSAGE,
  todayIST, isIsoDate, cleanDate, parseSteps, sourceOf, canEditManually, stepProgress,
} from "@/lib/health/steps";

describe("step rules", () => {
  it("pins the goal, the cap and the watch message", () => {
    expect(STEP_GOAL).toBe(8000);
    expect(MAX_STEPS).toBe(200000);
    expect(WATCH_DAY_MESSAGE).toBe("Today's steps come from your watch.");
  });

  it("todayIST rolls over at 18:30 UTC", () => {
    expect(todayIST(Date.UTC(2026, 11, 16, 18, 29))).toBe("2026-12-16");
    expect(todayIST(Date.UTC(2026, 11, 16, 18, 30))).toBe("2026-12-17");
  });

  it("isIsoDate accepts only real YYYY-MM-DD dates", () => {
    expect(isIsoDate("2026-12-16")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-30", "2026-13-01", "16-12-2026", "2026-12-16T10:00", "", null, 20261216]) {
      expect(isIsoDate(bad)).toBe(false);
    }
  });

  it("cleanDate keeps ISO dates and falls back otherwise", () => {
    const now = Date.UTC(2026, 11, 16, 6);
    expect(cleanDate("2026-12-10", now)).toBe("2026-12-10");
    expect(cleanDate("2026-12-16T23:00", now)).toBe("2026-12-16");
    expect(cleanDate("2026-12-10 08:00:00 +0530", now)).toBe("2026-12-10");
    expect(cleanDate("16/12/2026", now)).toBe("2026-12-16");
    expect(cleanDate("2026-13-40", now)).toBe("2026-12-16");
    expect(cleanDate(undefined, now)).toBe("2026-12-16");
  });

  it("parseSteps accepts whole numbers in range only", () => {
    expect(parseSteps(0)).toBe(0);
    expect(parseSteps("6240")).toBe(6240);
    expect(parseSteps(" 6240 ")).toBe(6240);
    expect(parseSteps(200000)).toBe(200000);
    for (const bad of ["", " ", "12.7", 12.7, "-5", -1, 200001, "1e9", "abc", null, undefined, NaN, true, [], {}]) {
      expect(parseSteps(bad)).toBeNull();
    }
  });

  it("sourceOf treats a legacy record with steps as watch", () => {
    expect(sourceOf(undefined)).toBeNull();
    expect(sourceOf({})).toBeNull();
    expect(sourceOf({ steps: 500 })).toBe("watch");
    expect(sourceOf({ steps: 500, source: "manual" })).toBe("manual");
    expect(sourceOf({ steps: 500, source: "watch" })).toBe("watch");
  });

  it("canEditManually is false only on watch days", () => {
    expect(canEditManually(null)).toBe(true);
    expect(canEditManually("manual")).toBe(true);
    expect(canEditManually("watch")).toBe(false);
  });

  it("stepProgress caps at 100 and reports the goal", () => {
    expect(stepProgress(0)).toEqual({ percent: 0, reached: false });
    expect(stepProgress(6240)).toEqual({ percent: 78, reached: false });
    expect(stepProgress(7999)).toEqual({ percent: 99, reached: false });
    expect(stepProgress(8000)).toEqual({ percent: 100, reached: true });
    expect(stepProgress(15000)).toEqual({ percent: 100, reached: true });
  });
});
