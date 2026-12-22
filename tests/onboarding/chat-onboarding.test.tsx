import { describe, it, expect, vi } from "vitest";
import React from "react";
import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { answerSummary, orbitLines, restingEnergy, SKIPPED } from "@/lib/onboarding/chatScript";
import { canJumpTo } from "@/components/onboarding/fieldRules";
import { ConsentComposer, DietComposer, EquipmentComposer, FocusComposer, HealthComposer, PhysicalComposer, RhythmComposer } from "@/components/onboarding/chat/Composers";
import { DIET_CHOICES, EQUIPMENT_CHOICES, FOCUS_CHOICES } from "@/lib/onboarding/chatScript";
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
const v = (over: Partial<OnboardingFormValues>) => ({ ...blank, ...over });

describe("what Orbit says", () => {
  it("estimates resting energy only from full measurements", () => {
    expect(restingEnergy(v({ heightCm: 175, weightKg: 75, age: 28, biologicalSex: "male" }))).toBe(1709);
    expect(restingEnergy(v({ heightCm: 175, weightKg: 75, age: 28, biologicalSex: "female" }))).toBe(1543);
    expect(restingEnergy(v({ heightCm: 175, weightKg: 75, age: 28, biologicalSex: "prefer_not_to_say" }))).toBeNull();
    expect(restingEnergy(v({ heightCm: 175, weightKg: 75 }))).toBeNull();
  });

  it("introduces itself first, and reacts to the goal before asking for numbers", () => {
    expect(orbitLines("step_0_consent", blank).lines.join(" ")).toContain("I'm Orbit");
    expect(orbitLines("step_2_physical", v({ focusGoal: "fat_loss" })).lines[0]).toContain("Leaner");
    expect(orbitLines("step_2_physical", v({ focusGoal: "muscle_gain" })).lines[0]).toContain("Strength");
  });

  it("shares the resting-energy number once it knows it", () => {
    const known = v({ focusGoal: "fat_loss", heightCm: 175, weightKg: 75, age: 28, biologicalSex: "male" });
    expect(orbitLines("step_3_pace", known).lines.join(" ")).toContain("1,709 kcal");
    expect(orbitLines("step_3_pace", known).mood).toBe("insight");
    // Habit goals skip the pace question, so the number moves to the activity question.
    expect(orbitLines("step_4_activity", { ...known, focusGoal: "habit_routine" }).lines.join(" ")).toContain("1,709 kcal");
  });

  it("opens update mode differently", () => {
    expect(orbitLines("step_1_focus", blank, { isUpdateMode: true }).lines[0]).toMatch(/update/i);
  });

  it("every step has short, non-empty lines and a mood", () => {
    const steps = ["step_0_consent", "step_1_focus", "step_2_physical", "step_3_pace", "step_4_activity",
      "step_5_workout_rhythm", "step_6_workout_env", "step_7_diet", "step_8_health"] as const;
    for (const s of steps) {
      const { lines, mood } = orbitLines(s, v({ focusGoal: "fat_loss", includeWorkouts: true }));
      expect(lines.length, s).toBeGreaterThan(0);
      expect(mood, s).toBeTruthy();
      for (const l of lines) { expect(l.trim().length, s).toBeGreaterThan(0); expect(l.length, s).toBeLessThanOrEqual(110); }
    }
  });
});

describe("how answers read in the thread", () => {
  it("summarises each answer in plain words", () => {
    expect(answerSummary("step_0_consent", v({ confirmedAge18Plus: true }), [])).toBe("I'm 18+ and I agree");
    expect(answerSummary("step_1_focus", v({ focusGoal: "muscle_gain" }), [])).toBe("Build strength and muscle");
    expect(answerSummary("step_2_physical", v({ biologicalSex: "male", age: 28, heightCm: 175, weightKg: 75 }), [])).toBe("Male · 28 yrs · 175 cm · 75 kg");
    expect(answerSummary("step_3_pace", v({ paceTier: "steady", targetWeightKg: 68 }), [])).toBe("Steady pace · target 68 kg");
    expect(answerSummary("step_5_workout_rhythm", v({ includeWorkouts: false }), [])).toBe("No workouts for now");
    expect(answerSummary("step_5_workout_rhythm", v({ includeWorkouts: true, workoutDaysPerWeek: 3, availableTrainingTimeMinutes: "30-45", preferredTrainingWindow: "morning", trainingExperience: "beginner" }), []))
      .toBe("3 days a week · 30–45 min · Mornings · Beginner");
    expect(answerSummary("step_7_diet", v({ dietaryPattern: "vegetarian", foodAvoidances: ["Gluten", "Nuts"] }), [])).toBe("Vegetarian · no gluten, nuts");
    expect(answerSummary("step_8_health", blank, ["none"])).toBe("None of these");
    expect(answerSummary("step_8_health", blank, ["diabetes", "physical_injury"])).toBe("Diabetes, an injury");
  });

  it("says Skipped for steps left blank", () => {
    expect(answerSummary("step_2_physical", blank, [])).toBe(SKIPPED);
    expect(answerSummary("step_4_activity", blank, [])).toBe(SKIPPED);
    expect(answerSummary("step_7_diet", blank, [])).toBe(SKIPPED);
  });
});

describe("changing an earlier answer", () => {
  const values = v({ focusGoal: "habit_routine", includeWorkouts: false });
  it("allows only steps already passed", () => {
    expect(canJumpTo("step_4_activity", "step_1_focus", values)).toBe(true);
    expect(canJumpTo("step_4_activity", "step_7_diet", values)).toBe(false);
    expect(canJumpTo("step_4_activity", "step_4_activity", values)).toBe(false);
  });
  it("never to a hidden step, the reveal, or consent in update mode", () => {
    expect(canJumpTo("step_7_diet", "step_3_pace", values)).toBe(false);
    expect(canJumpTo("step_7_diet", "step_6_workout_env", values)).toBe(false);
    expect(canJumpTo("step_9_reveal", "step_1_focus", values)).toBe(false);
    expect(canJumpTo("step_4_activity", "step_0_consent", values, true)).toBe(false);
  });
});

describe("the thread", () => {
  const html = renderToStaticMarkup(
    <OnboardingThread
      currentStep="step_4_activity"
      values={v({ confirmedAge18Plus: true, focusGoal: "habit_routine", biologicalSex: "female", age: 30, heightCm: 160, weightKg: 58 })}
      health={[]}
      isUpdateMode={false}
      typing={false}
      onJump={() => {}}
    />
  );
  it("shows earlier questions with the answers as tappable bubbles", () => {
    expect(html).toContain("Build consistent habits");
    expect(html).toContain('aria-label="Change your answer: Build consistent habits"');
    expect(html).toContain("Female · 30 yrs · 160 cm · 58 kg");
  });
  it("asks the current question and is a live log for screen readers", () => {
    expect(html).toContain("How active is a normal day");
    expect(html).toContain('role="log"');
  });
  it("shows a typing indicator instead of the question while Orbit types", () => {
    const typing = renderToStaticMarkup(
      <OnboardingThread currentStep="step_1_focus" values={v({ confirmedAge18Plus: true })} health={[]} isUpdateMode={false} typing onJump={() => {}} />
    );
    expect(typing).toContain("obc-typing");
    expect(typing).not.toContain("12 weeks");
  });
});

describe("answer composers", () => {
  const noop = () => {};
  it("consent: links to the terms and privacy, and waits for both ticks", () => {
    const html = renderToStaticMarkup(<ConsentComposer values={blank} update={noop} onAnswer={noop} isSaving={false} />);
    expect(html).toMatch(/href="\/terms"[\s\S]*href="\/privacy"/);
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*Let&#x27;s begin/);
  });

  it("body details: an out-of-range height is flagged and blocks Continue with a reason", () => {
    const html = renderToStaticMarkup(<PhysicalComposer values={v({ heightCm: 300 })} update={noop} onAnswer={noop} onSkip={noop} isSaving={false} />);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-describedby="physical-continue-reason"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Continue"/);
  });

  it("body details: plain sex options with aria-pressed", () => {
    const html = renderToStaticMarkup(<PhysicalComposer values={v({ biologicalSex: "prefer_not_to_say" })} update={noop} onAnswer={noop} onSkip={noop} isSaving={false} />);
    expect(html).toContain("Prefer not to say");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Skip for now");
  });

  it("workouts: asks yes or no before the details", () => {
    const html = renderToStaticMarkup(<RhythmComposer values={blank} update={noop} onAnswer={noop} isSaving={false} />);
    expect(html).toContain("Yes, plan workouts");
    expect(html).toContain("Not now");
    expect(html).not.toContain("days a week");
  });

  it("health: nothing pre-ticked, Continue waits with a reason, then unlocks", () => {
    const empty = renderToStaticMarkup(<HealthComposer health={[]} setHealth={noop} onAnswer={noop} isSaving={false} />);
    expect(empty).not.toContain('aria-checked="true"');
    expect(empty).toContain('id="health-continue-reason"');
    const chosen = renderToStaticMarkup(<HealthComposer health={["none"]} setHealth={noop} onAnswer={noop} isSaving={false} />);
    expect(chosen).toContain('aria-checked="true"');
    expect(chosen).not.toContain("health-continue-reason");
  });

  it("goal, equipment and eating style use the onboarding photos, not icons", () => {
    for (const c of [...FOCUS_CHOICES, ...EQUIPMENT_CHOICES, ...DIET_CHOICES]) expect(c.image, c.id).toMatch(/^https:\/\/images\.unsplash\.com\/photo-/);
    const props = { values: blank, update: noop, onAnswer: noop, isSaving: false };
    for (const html of [renderToStaticMarkup(<FocusComposer {...props} />), renderToStaticMarkup(<EquipmentComposer {...props} />)]) {
      expect(html.match(/class="obc-option-photo"/g)?.length).toBeGreaterThanOrEqual(3);
      expect(html).not.toContain("obc-option-icon");
    }
    const diet = renderToStaticMarkup(<DietComposer {...props} onSkip={noop} />);
    expect(diet.match(/class="obc-photo-tile press"/g)).toHaveLength(5);
  });

  it("no button label ever wraps", () => {
    const src = read("components/onboarding/chat/Composers.tsx") + read("components/onboarding/chat/OnboardingChat.tsx");
    const css = read("styles/onboarding-chat.css");
    for (const cls of ["obc-chip", "obc-primary", "obc-skip", "obc-me"]) {
      expect(css).toMatch(new RegExp(`\\.${cls}[^{]*\\{[^}]*white-space: nowrap`));
    }
    expect(src).not.toMatch(/<button(?![^>]*className="[^"]*(obc-|whitespace-nowrap))[^>]*className=/);
  });
});

describe("the page", () => {
  const page = read("app/onboarding/page.tsx");
  it("is the Orbit chat, with the plan reveal kept as the finish", () => {
    expect(page).toContain("<OnboardingChat");
    expect(page).toContain("<StepReveal");
    expect(page).not.toContain("StepPhysical");
  });
  it("keeps a real progress bar, the status-bar scrim and a dark-safe back button", () => {
    expect(page).toContain('role="progressbar"');
    expect(page).toContain("aria-valuenow={position}");
    expect(page).toContain("onboarding-statusbar-scrim fixed top-0 inset-x-0 z-30");
    expect(page).toContain("bg-white/70 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20");
  });
  it("loads its own stylesheet, with motion off under reduced motion", () => {
    expect(read("app/globals.css")).toContain('@import "../styles/onboarding-chat.css";');
    expect(read("styles/onboarding-chat.css")).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none !important/);
  });
  it("shows the save error once, as an alert in the answer area", () => {
    const chat = read("components/onboarding/chat/OnboardingChat.tsx");
    expect(chat.match(/\{error && \(/g)).toHaveLength(1);
    expect(chat).toContain('role="alert"');
  });
});
