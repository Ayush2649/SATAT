import React from "react";
import fs from "fs";
import path from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }), signOut: vi.fn() }));

import {
  getStepPosition,
  getVisibleSteps,
  heightRangeError,
  stepValue,
  weightRangeError,
  wrongAgeReturnUrl,
} from "@/components/onboarding/fieldRules";
import { resolveBack, under18Url } from "@/components/onboarding/useOnboardingWizard";
import { StepHealth } from "@/components/onboarding/StepHealth";
import { StepPhysical } from "@/components/onboarding/StepPhysical";
import { StepReveal } from "@/components/onboarding/StepReveal";
import type { OnboardingFormValues } from "@/components/onboarding/types";

// Some step components rely on the automatic JSX runtime; vitest compiles classic JSX.
(globalThis as unknown as { React: typeof React }).React = React;

const read = (p: string) => fs.readFileSync(path.resolve(__dirname, "../..", p), "utf8");

const base: OnboardingFormValues = {
  consentGivenAt: 1760000000000,
  consentVersion: "2026-10-v1",
  confirmedAge18Plus: true,
  focusGoal: null,
  heightCm: null,
  weightKg: null,
  age: null,
  biologicalSex: null,
  targetWeightKg: null,
  paceTier: null,
  activityLevel: null,
  includeWorkouts: null,
  workoutDaysPerWeek: null,
  availableTrainingTimeMinutes: null,
  preferredTrainingWindow: null,
  equipmentAccess: null,
  trainingExperience: null,
  dietaryPattern: null,
  foodAvoidances: [],
};

describe("O4 steppers and range errors", () => {
  it("first tap on an empty field fills in the placeholder, not placeholder ± 1", () => {
    expect(stepValue(null, 175, 1, 120, 230)).toBe(175);
    expect(stepValue(null, 28, -1, 18, 100)).toBe(28);
    expect(stepValue(175, 175, 1, 120, 230)).toBe(176);
    expect(stepValue(230, 175, 1, 120, 230)).toBe(230);
  });

  it("reports height/weight outside the accepted range in the unit being typed", () => {
    expect(heightRangeError(175, "metric")).toBeNull();
    expect(heightRangeError(null, "metric")).toBeNull();
    expect(heightRangeError(90, "metric")).toMatch(/120 and 230 cm/);
    expect(heightRangeError(260, "imperial")).toMatch(/ft .* in/);
    expect(weightRangeError(70, "metric")).toBeNull();
    expect(weightRangeError(20, "metric")).toMatch(/kg/);
    expect(weightRangeError(400, "imperial")).toMatch(/lbs/);
  });

  it("marks an out-of-range height invalid and blocks Continue with a reason", () => {
    const html = renderToStaticMarkup(
      React.createElement(StepPhysical, {
        formValues: { ...base, heightCm: 300 },
        updateFormField: vi.fn(),
        onNext: vi.fn(),
        onBack: vi.fn(),
        onSkip: vi.fn(),
        isSaving: false,
      })
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-describedby="physical-continue-reason"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Continue"/);
  });

  it("uses plain sex options with aria-pressed and no 'Neutral'/'Metabolism' jargon", () => {
    const html = renderToStaticMarkup(
      React.createElement(StepPhysical, {
        formValues: { ...base, biologicalSex: "prefer_not_to_say" },
        updateFormField: vi.fn(),
        onNext: vi.fn(),
        onBack: vi.fn(),
        onSkip: vi.fn(),
        isSaving: false,
      })
    );
    expect(html).toContain("Prefer not to say");
    expect(html).not.toContain("Neutral");
    expect(html).not.toContain("METABOLISM");
    expect(html).toContain('aria-pressed="true"');
  });
});

describe("O3/O5 health step requires an explicit choice", () => {
  const render = (conditions: string[]) =>
    renderToStaticMarkup(
      React.createElement(StepHealth, {
        healthConditions: conditions as never,
        setHealthConditions: vi.fn(),
        onNext: vi.fn(),
        onBack: vi.fn(),
        isSaving: false,
      })
    );

  it("does not pre-tick 'None' and disables Continue with a visible reason", () => {
    const html = render([]);
    expect(html).not.toContain("checked");
    expect(html).toContain('aria-describedby="health-continue-reason"');
    expect(html).toContain('id="health-continue-reason"');
  });

  it("enables Continue once the user has chosen", () => {
    const html = render(["none"]);
    expect(html).toContain("checked");
    expect(html).not.toContain("health-continue-reason");
  });

  it("the wizard starts with no health answer (none stored by the server)", () => {
    expect(read("components/onboarding/useOnboardingWizard.ts")).toMatch(/healthConditions: \[\],/);
  });
});

describe("O13 counter counts only visible steps", () => {
  it("skips pace and equipment when they don't apply", () => {
    const values = { ...base, focusGoal: "habit_routine" as const, includeWorkouts: false };
    expect(getVisibleSteps(values)).toHaveLength(7);
    expect(getStepPosition("step_4_activity", values)).toEqual({ position: 4, total: 7 });
  });

  it("includes them when they apply, and drops consent in update mode", () => {
    const values = { ...base, focusGoal: "fat_loss" as const, includeWorkouts: true };
    expect(getStepPosition("step_8_health", values)).toEqual({ position: 9, total: 9 });
    expect(getStepPosition("step_1_focus", values, true)).toEqual({ position: 1, total: 8 });
  });
});

describe("O9/O14 back behaviour", () => {
  it("blocks Back on the reveal screen outside update mode (no double completion)", () => {
    expect(resolveBack("step_9_reveal", base, false).result).toBe("blocked");
    expect(resolveBack("step_9_reveal", base, true)).toEqual({ result: "moved", step: "step_8_health" });
  });

  it("goes to the previous visible step, and exits from the first step", () => {
    expect(resolveBack("step_4_activity", { ...base, focusGoal: "habit_routine" }, false)).toEqual({
      result: "moved",
      step: "step_2_physical",
    });
    expect(resolveBack("step_0_consent", base, false).result).toBe("exit");
    expect(resolveBack("step_1_focus", base, true).result).toBe("navigated");
  });

  it("pushes a history entry and handles popstate", () => {
    const src = read("components/onboarding/useOnboardingWizard.ts");
    expect(src).toContain("window.history.pushState");
    expect(src).toContain('addEventListener("popstate"');
  });
});

describe("O6 status load failure", () => {
  it("sets a load error (not an empty wizard) and the page offers Retry", () => {
    expect(read("components/onboarding/useOnboardingWizard.ts")).toContain("loadError:");
    const page = read("app/onboarding/page.tsx");
    expect(page).toContain("Couldn&apos;t load your setup");
    expect(page).toContain("onClick={retryLoad}");
  });
});

describe("O7 under-18 way back", () => {
  it("keeps update mode on the way to and from the under-18 page", () => {
    expect(under18Url(false)).toBe("/onboarding/under-18");
    expect(under18Url(true)).toBe("/onboarding/under-18?mode=update");
    expect(wrongAgeReturnUrl("")).toBe("/onboarding?resume=age");
    expect(wrongAgeReturnUrl("?mode=update")).toBe("/onboarding?mode=update&resume=age");
    expect(read("app/onboarding/under-18/page.tsx")).toContain("I entered the wrong age");
  });
});

describe("O10/O15 errors and progress semantics", () => {
  it("shows one error, as an alert, and a real progressbar", () => {
    const page = read("app/onboarding/page.tsx");
    expect(page.match(/\{state\.error && \(/g)).toHaveLength(1);
    expect(page).toContain('role="progressbar"');
    expect(page).toContain("aria-valuenow={position}");
    expect(read("components/onboarding/StepHealth.tsx")).not.toMatch(/\{error && \(/);
  });
});

describe("G24/O16/O18 reveal screen", () => {
  const renderReveal = () => renderToStaticMarkup(
    React.createElement(StepReveal, {
      formValues: base,
      completedResult: {
        systemRhythm: { nutritionStatus: "calculated", targetCalories: 2000, proteinGrams: null },
        starterRoutine: null,
      },
    })
  );

  it("has no made-up name and uses plain copy", () => {
    const html = renderReveal();
    expect(html).not.toContain("Ayush");
    expect(html).toContain("Go to dashboard");
    expect(html).not.toContain("BLUEPRINT");
    expect(html).not.toContain("135g"); // no invented protein fallback
  });

  it("finishing onboarding does not mark the product tour as seen", () => {
    expect(read("components/onboarding/StepReveal.tsx")).not.toContain("tour_v1");
  });
});
