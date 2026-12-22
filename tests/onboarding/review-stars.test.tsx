import { describe, it, expect, vi } from "vitest";
import React from "react";
import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { OnboardingCompletePayloadSchema, OnboardingProgressPayloadSchema } from "@/lib/onboarding/validation";
import { orbitLines, ratingLines, ratingSummary, SKIPPED } from "@/lib/onboarding/chatScript";
import { RatingComposer } from "@/components/onboarding/chat/Composers";
import { OnboardingThread } from "@/components/onboarding/chat/OnboardingChat";
import { StepReveal, shouldOfferShare } from "@/components/onboarding/StepReveal";
import type { OnboardingFormValues } from "@/components/onboarding/types";
(globalThis as any).React = React;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }) }));

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

const blank: OnboardingFormValues = {
  consentGivenAt: null, consentVersion: null, confirmedAge18Plus: false,
  focusGoal: null, heightCm: null, weightKg: null, age: null, biologicalSex: null,
  targetWeightKg: null, paceTier: null, activityLevel: null,
  includeWorkouts: null, workoutDaysPerWeek: null, availableTrainingTimeMinutes: null, preferredTrainingWindow: null,
  equipmentAccess: null, trainingExperience: null, dietaryPattern: null, foodAvoidances: [], heardFrom: null, setupRating: null,
};
const v = (o: Partial<OnboardingFormValues>) => ({ ...blank, ...o });

describe("how's this going: the script", () => {
  it("Orbit asks a quick check-in", () => {
    expect(ratingLines().lines.join(" ")).toMatch(/How's this going so far\?/);
  });
  it("reads the answer back, or Skipped", () => {
    expect(ratingSummary(v({ setupRating: 5 }))).toBe("5 out of 5 stars");
    expect(ratingSummary(v({ setupRating: 1 }))).toBe("1 out of 5 stars");
    expect(ratingSummary(blank)).toBe(SKIPPED);
  });
  it("Orbit reacts on the next question, warmly or briefly", () => {
    const happy = orbitLines("step_6_workout_env", v({ includeWorkouts: true, setupRating: 5 }), { isUpdateMode: false }).lines;
    expect(happy[0]).toMatch(/Glad/);
    const meh = orbitLines("step_6_workout_env", v({ includeWorkouts: true, setupRating: 2 }), { isUpdateMode: false }).lines;
    expect(meh[0]).toMatch(/keep the rest quick/);
    // No workouts: diet is the next question, so it reacts there instead.
    const diet = orbitLines("step_7_diet", v({ includeWorkouts: false, setupRating: 4 }), { isUpdateMode: false }).lines;
    expect(diet[0]).toMatch(/Glad/);
    const dietAfterGym = orbitLines("step_7_diet", v({ includeWorkouts: true, setupRating: 4 }), { isUpdateMode: false }).lines;
    expect(dietAfterGym.join(" ")).not.toMatch(/Glad/);
    // Editing the setup later never reacts to an old rating.
    const update = orbitLines("step_6_workout_env", v({ includeWorkouts: true, setupRating: 5 }), { isUpdateMode: true }).lines;
    expect(update.join(" ")).not.toMatch(/Glad/);
  });
});

describe("saving the rating", () => {
  it("drafts and finishing setup accept 1 to 5 only", () => {
    const draft = (setupRating: unknown) => OnboardingProgressPayloadSchema.safeParse({ currentStep: "step_6_workout_env", draft: { setupRating } });
    expect(draft(4).success).toBe(true);
    expect(draft(null).success).toBe(true);
    expect(draft(0).success).toBe(false);
    expect(draft(6).success).toBe(false);
    expect(draft(3.5).success).toBe(false);
    const base = { consentGivenAt: 1, consentVersion: "v", confirmedAge18Plus: true, healthScreening: { selectedConditions: ["none"] } };
    expect(OnboardingCompletePayloadSchema.safeParse({ ...base, baseline: { focusGoal: "fat_loss", includeWorkouts: false, setupRating: 5 } }).success).toBe(true);
  });
  it("the wizard sends it and the server stores it without wiping an earlier one", () => {
    const src = read("components/onboarding/useOnboardingWizard.ts");
    expect(src).toContain("setupRating: updatedValues.setupRating ?? undefined,");
    expect(src).toContain("setupRating: formValues.setupRating ?? null,");
    expect(read("app/api/onboarding/complete/route.ts")).toContain("...(baseline.setupRating ? { setupRating: baseline.setupRating } : {})");
  });
});

describe("in the chat", () => {
  const props = { health: [], typing: false, onJump: () => {} };
  const answered = v({ confirmedAge18Plus: true, focusGoal: "habit_routine", includeWorkouts: false });
  it("is asked right after the workouts question", () => {
    const html = renderToStaticMarkup(
      <OnboardingThread {...props} currentStep="step_5_workout_rhythm" askingRating values={answered} isUpdateMode={false} />
    );
    expect(html).toContain("No workouts for now");
    expect(html).toContain("How&#x27;s this going so far?");
  });
  it("then shows in the history with a tappable answer", () => {
    const html = renderToStaticMarkup(
      <OnboardingThread {...props} currentStep="step_7_diet" values={{ ...answered, setupRating: 4 }} isUpdateMode={false} />
    );
    expect(html.indexOf("No workouts for now")).toBeLessThan(html.indexOf("4 out of 5 stars"));
    expect(html).toContain('aria-label="Change your answer: 4 out of 5 stars"');
  });
  it("is not asked when someone edits their setup later", () => {
    const html = renderToStaticMarkup(
      <OnboardingThread {...props} currentStep="step_7_diet" values={answered} isUpdateMode />
    );
    expect(html).not.toContain("going so far");
  });
  it("the answer card has five labelled stars and a Skip", () => {
    const html = renderToStaticMarkup(<RatingComposer values={blank} onPick={() => {}} onSkip={() => {}} isSaving={false} />);
    for (let n = 1; n <= 5; n++) expect(html).toContain(`aria-label="${n} out of 5 stars"`);
    expect(html).toContain("Skip for now");
  });
});

describe("share on the plan screen", () => {
  it("only for 4 or 5 stars on first setup", () => {
    expect(shouldOfferShare(v({ setupRating: 5 }), false)).toBe(true);
    expect(shouldOfferShare(v({ setupRating: 4 }), false)).toBe(true);
    expect(shouldOfferShare(v({ setupRating: 3 }), false)).toBe(false);
    expect(shouldOfferShare(blank, false)).toBe(false);
    expect(shouldOfferShare(v({ setupRating: 5 }), true)).toBe(false);
  });
  it("shows a Share SATAT button that uses the phone's share sheet", () => {
    const result = { systemRhythm: { targetCalories: 2000, proteinGrams: 120, carbGrams: 200, fatGrams: 60 } };
    const html = renderToStaticMarkup(<StepReveal formValues={v({ focusGoal: "fat_loss", setupRating: 5 })} completedResult={result} />);
    expect(html).toContain("Share SATAT");
    expect(renderToStaticMarkup(<StepReveal formValues={v({ focusGoal: "fat_loss", setupRating: 2 })} completedResult={result} />)).not.toContain("Share SATAT");
    const src = read("components/onboarding/StepReveal.tsx");
    expect(src).toContain("navigator.share");
    expect(src).toContain("clipboard");
  });
});
