import { describe, it, expect } from "vitest";
import { showCalorieTargets, loggedProteinNote, trendFuelLabel, goalsFormStart, goalsIntro, HEALTH_GOALS_NOTE } from "@/lib/nutrition/goalDisplay";
import { DEFAULT_MACRO_GOALS } from "@/lib/nutrition/goals";
import { goalsProblem } from "@/lib/nutrition/fuel-ui";

const goals = { calories: 1900, proteinG: 90, carbsG: 210, fatG: 60 };

describe("Home: when a calorie target is shown", () => {
  it.each([
    ["sensitive, no goals", { goals: null, healthSensitive: true }, false],
    ["sensitive, saved goals", { goals, healthSensitive: true }, true],
    ["not sensitive, no goals", { goals: null, healthSensitive: false }, true],
    ["not sensitive, saved goals", { goals, healthSensitive: false }, true],
    ["profile failed, no goals", { goals: null, healthSensitive: false, profileFailed: true }, false],
    ["profile failed, saved goals", { goals, healthSensitive: false, profileFailed: true }, true],
  ])("%s", (_name, input, expected) => expect(showCalorieTargets(input)).toBe(expected));

  it("the note without a target states only what was logged", () => {
    expect(loggedProteinNote(42, true)).toBe("You've logged 42g protein so far today.");
    expect(loggedProteinNote(42, false)).toBe("You logged 42g protein that day.");
    expect(loggedProteinNote(0, true)).toBeNull();
  });
});

describe("Trend chart fuel label", () => {
  it("compares with the target when targets are shown (unchanged)", () => {
    expect(trendFuelLabel(0, 2000, true)).toBe("No meals yet");
    expect(trendFuelLabel(1000, 2000, true)).toBe("Under goal");
    expect(trendFuelLabel(2000, 2000, true)).toBe("On goal");
    expect(trendFuelLabel(2500, 2000, true)).toBe("Over goal");
  });
  it("shows only the logged average when they are not", () => {
    expect(trendFuelLabel(0, 2000, false)).toBe("No meals yet");
    expect(trendFuelLabel(1240.4, 2000, false)).toBe("1,240 kcal avg");
  });
});

describe("Goals window", () => {
  it("sensitive with no goals: blank fields and the doctor note, and saving a filled form is allowed", () => {
    expect(goalsFormStart(null, false, true)).toEqual({ calories: "", proteinG: "", carbsG: "", fatG: "" });
    expect(goalsFormStart(DEFAULT_MACRO_GOALS, false, true).calories).toBe("");
    expect(goalsIntro(false, true)).not.toMatch(/suggestion/i);
    expect(HEALTH_GOALS_NOTE).toBe("Set these with your doctor or dietitian.");
    expect(goalsProblem({ calories: "1900", proteinG: "90", carbsG: "210", fatG: "60" })).toBeNull();
  });
  it("sensitive with goals keeps the user's numbers", () => {
    expect(goalsFormStart(goals, true, true)).toEqual({ calories: "1900", proteinG: "90", carbsG: "210", fatG: "60" });
  });
  it("everyone else sees what they saw before", () => {
    expect(goalsFormStart(null, false, false).calories).toBe("2000");
    expect(goalsIntro(false, false)).toBe("You haven’t set goals yet. These are starting suggestions; change them to suit you.");
    expect(goalsIntro(true, false)).toBe("Your daily targets for calories and macros.");
    expect(goalsIntro(true, true)).toBe("Your daily targets for calories and macros.");
  });
});
