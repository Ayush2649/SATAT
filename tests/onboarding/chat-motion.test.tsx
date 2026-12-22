import { describe, it, expect, vi } from "vitest";
import React from "react";
import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { revealPause } from "@/lib/onboarding/chatScript";
import { OnboardingThread } from "@/components/onboarding/chat/OnboardingChat";
import type { OnboardingFormValues } from "@/components/onboarding/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const css = read("styles/onboarding-chat.css");
const chat = read("components/onboarding/chat/OnboardingChat.tsx");

const values = {
  consentGivenAt: 1, consentVersion: "v", confirmedAge18Plus: true,
  focusGoal: "fat_loss", heightCm: null, weightKg: null, age: null, biologicalSex: null,
  targetWeightKg: null, paceTier: null, activityLevel: null,
  includeWorkouts: null, workoutDaysPerWeek: null, availableTrainingTimeMinutes: null, preferredTrainingWindow: null,
  equipmentAccess: null, trainingExperience: null, dietaryPattern: null, foodAvoidances: [], heardFrom: "friend", setupRating: null,
} as OnboardingFormValues;
const thread = (extra: Record<string, unknown>) => renderToStaticMarkup(
  <OnboardingThread currentStep="step_2_physical" values={values} health={[]} isUpdateMode={false} typing={false} onJump={() => {}} {...extra} />
);
// Body details has two lines: a reaction to the goal, then the ask.
const FIRST = "Leaner it is.";
const SECOND = "A few numbers so my maths is right.";

describe("Orbit talks at a human pace", () => {
  it("pauses longer for longer lines, within limits", () => {
    expect(revealPause(0, "Hi!")).toBe(520);
    expect(revealPause(0, "x".repeat(200))).toBe(950);
    expect(revealPause(1, "Ok.")).toBe(380);
    expect(revealPause(1, "x".repeat(200))).toBe(800);
    expect(revealPause(0, "x".repeat(40))).toBeGreaterThan(revealPause(0, "x".repeat(10)));
  });

  it("shows only the lines said so far, with typing dots for the next one", () => {
    const one = thread({ revealed: 1, typing: true });
    expect(one).toContain(FIRST);
    expect(one).not.toContain(SECOND);
    expect(one).toContain("Orbit is typing");
    const all = thread({ revealed: 2 });
    expect(all).toContain(SECOND);
    expect(all).not.toContain("Orbit is typing");
  });

  it("reveals line by line on each new question, and all at once on first load or Reduce Motion", () => {
    expect(chat).toContain("revealPause(");
    expect(chat).toContain("setRevealed(Infinity)");
    expect(chat).toMatch(/prefersReducedMotion\(\)\) \{ setRevealed\(Infinity\)/);
  });
});

describe("Orbit reacts while typing", () => {
  it("looks up at your answer and nods before speaking", () => {
    expect(thread({ revealed: 0, typing: true })).toContain("obc-avatar obc-avatar--react");
    expect(css).toMatch(/\.obc-avatar--react \{[^}]*--orbit-lx:[^}]*--orbit-ly:/);
    expect(css).toMatch(/\.obc-avatar--react \.orbit-react \{[^}]*animation: obc-nod/);
    expect(css).toContain("@keyframes obc-nod");
  });
});

describe("your answer flies into the chat", () => {
  it("starts from the control you tapped and lands as the coral bubble", () => {
    expect(chat).toContain("onPointerDownCapture");
    expect(chat).toContain("flyFrom");
    expect(chat).toMatch(/\.animate\(\s*\[/);
    expect(chat).toContain('transformOrigin = "top left"');
  });
  it("does nothing under Reduce Motion", () => {
    expect(chat).toMatch(/if \(!from \|\| prefersReducedMotion\(\)\) return;/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*\.obc-avatar--react \.orbit-react \{ animation: none/);
  });
});
