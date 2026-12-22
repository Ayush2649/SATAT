import { describe, it, expect, vi } from "vitest";
import React from "react";
import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { OnboardingCompletePayloadSchema, OnboardingProgressPayloadSchema } from "@/lib/onboarding/validation";
import { SOURCE_CHOICES, sourceLines, sourceSummary, SKIPPED } from "@/lib/onboarding/chatScript";
import { SourceComposer } from "@/components/onboarding/chat/Composers";
import { OnboardingThread } from "@/components/onboarding/chat/OnboardingChat";
import type { OnboardingFormValues } from "@/components/onboarding/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

const blank: OnboardingFormValues = {
  consentGivenAt: null, consentVersion: null, confirmedAge18Plus: false,
  focusGoal: null, heightCm: null, weightKg: null, age: null, biologicalSex: null,
  targetWeightKg: null, paceTier: null, activityLevel: null,
  includeWorkouts: null, workoutDaysPerWeek: null, availableTrainingTimeMinutes: null, preferredTrainingWindow: null,
  equipmentAccess: null, trainingExperience: null, dietaryPattern: null, foodAvoidances: [], heardFrom: null, setupRating: null,
};
const v = (o: Partial<OnboardingFormValues>) => ({ ...blank, ...o });

describe("where did you hear about us: the choices", () => {
  it("offers the six sources, in this order", () => {
    expect(SOURCE_CHOICES.map((c) => c.id)).toEqual(["instagram", "youtube", "friend", "google", "whatsapp", "other"]);
  });
  it("Orbit asks it as a quick, optional one", () => {
    expect(sourceLines().lines.join(" ")).toMatch(/hear about SATAT/);
  });
  it("reads back the answer, or Skipped", () => {
    expect(sourceSummary(v({ heardFrom: "friend" }))).toBe("From a friend");
    expect(sourceSummary(v({ heardFrom: "instagram" }))).toBe("Instagram");
    expect(sourceSummary(blank)).toBe(SKIPPED);
  });
});

describe("saving the answer", () => {
  const draft = (heardFrom: unknown) => OnboardingProgressPayloadSchema.safeParse({ currentStep: "step_2_physical", draft: { heardFrom } });
  it("drafts accept a known source and keep it", () => {
    const r = draft("youtube");
    expect(r.success).toBe(true);
    expect(r.success && r.data.draft.heardFrom).toBe("youtube");
    expect(draft(null).success).toBe(true);
    expect(draft("tiktok-ad-campaign").success).toBe(false);
  });
  it("finishing setup accepts it too, and it stays optional", () => {
    const base = {
      consentGivenAt: 1, consentVersion: "v", confirmedAge18Plus: true,
      healthScreening: { selectedConditions: ["none"] },
    };
    expect(OnboardingCompletePayloadSchema.safeParse({ ...base, baseline: { focusGoal: "fat_loss", includeWorkouts: false, heardFrom: "google" } }).success).toBe(true);
    expect(OnboardingCompletePayloadSchema.safeParse({ ...base, baseline: { focusGoal: "fat_loss", includeWorkouts: false } }).success).toBe(true);
    expect(OnboardingCompletePayloadSchema.safeParse({ ...base, baseline: { focusGoal: "fat_loss", includeWorkouts: false, heardFrom: "x" } }).success).toBe(false);
  });
  it("the wizard sends it in drafts and on finish", () => {
    const src = read("components/onboarding/useOnboardingWizard.ts");
    expect(src).toContain("heardFrom: updatedValues.heardFrom ?? undefined,");
    expect(src).toContain("heardFrom: formValues.heardFrom ?? null,");
  });
  it("the server stores it with the setup, without wiping an earlier answer on update", () => {
    const route = read("app/api/onboarding/complete/route.ts");
    expect(route).toContain("...(baseline.heardFrom ? { heardFrom: baseline.heardFrom } : {})");
  });
});

describe("in the chat", () => {
  const props = { health: [], typing: false, onJump: () => {} };
  it("is asked right after the goal, while answering", () => {
    const html = renderToStaticMarkup(
      <OnboardingThread {...props} currentStep="step_1_focus" askingSource values={v({ confirmedAge18Plus: true, focusGoal: "fat_loss" })} isUpdateMode={false} />
    );
    expect(html).toContain("Build a leaner body");
    expect(html).toContain("hear about SATAT");
  });
  it("then shows in the history with a tappable answer", () => {
    const html = renderToStaticMarkup(
      <OnboardingThread {...props} currentStep="step_2_physical" values={v({ confirmedAge18Plus: true, focusGoal: "fat_loss", heardFrom: "whatsapp" })} isUpdateMode={false} />
    );
    expect(html.indexOf("Build a leaner body")).toBeLessThan(html.indexOf("WhatsApp"));
    expect(html).toContain('aria-label="Change your answer: WhatsApp"');
  });
  it("is not asked when someone edits their setup later", () => {
    const html = renderToStaticMarkup(
      <OnboardingThread {...props} currentStep="step_2_physical" values={v({ focusGoal: "fat_loss" })} isUpdateMode />
    );
    expect(html).not.toContain("hear about SATAT");
  });
  it("the answer card has the six sources and a Skip", () => {
    const html = renderToStaticMarkup(<SourceComposer values={blank} onPick={() => {}} onSkip={() => {}} isSaving={false} />);
    for (const c of SOURCE_CHOICES) expect(html).toContain(c.label);
    expect(html).toContain("Skip for now");
  });
});
