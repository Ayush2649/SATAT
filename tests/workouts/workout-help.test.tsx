import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
(globalThis as any).React = React;
import { renderToStaticMarkup } from "react-dom/server";
import { MAX_TIPS, askOrbitHref, nextTip, tipClosed, tipShown } from "@/lib/workouts/orbitTips";
import ExerciseCard from "@/components/workout/ExerciseCard";
import PlanSheet from "@/components/workout/PlanSheet";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/ui/Sheet", () => ({ default: ({ children, footer, description }: any) => <div><p>{description}</p>{children}{footer}</div>, useSheetControls: () => ({ releaseHistory: () => {} }) }));

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("window", { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
});

describe("tips from Orbit", () => {
  it("come once a day, then stop", () => {
    expect(nextTip("u", "2026-12-01")).not.toBeNull();
    tipShown("u", "2026-12-01");
    expect(nextTip("u", "2026-12-01")).toBeNull();
    expect(nextTip("other", "2026-12-01")).not.toBeNull();
    const first = nextTip("u", "2026-12-02");
    for (let d = 2; d <= MAX_TIPS; d++) { expect(nextTip("u", `2026-12-0${d}`)).not.toBeNull(); tipShown("u", `2026-12-0${d}`); }
    expect(first).not.toEqual(nextTip("other", "2026-12-02"));
    expect(nextTip("u", "2026-12-20")).toBeNull();
  });
  it("stay away after being closed twice, and survive a broken record", () => {
    tipClosed("u"); tipClosed("u");
    expect(nextTip("u", "2026-12-20")).toBeNull();
    store.set("satat:orbit-tips:v1:b", "{oops");
    expect(nextTip("b", "2026-12-20")).not.toBeNull();
  });
  it("carry the question to Orbit", () => {
    expect(askOrbitHref("Is 5 kg & 10 reps OK?")).toBe("/dashboard/orbit?q=Is%205%20kg%20%26%2010%20reps%20OK%3F");
  });
});

const card = (over: any = {}) => renderToStaticMarkup(
  <ExerciseCard
    exercise={{ id: "e", name: "Dumbbell Bench Press", sets: [{ id: "s", reps: 8, weight: 0, unit: "kg", completed: false }] } as any}
    advice={{ goal: null, why: null, fewerSets: 0, load: 1, stepUp: null }}
    firstWeight={{ kg: 10, each: true }} activeSetId="s" autoFold onStepUp={() => {}}
    onChangeSet={() => {}} onToggleSet={() => {}} onAddSet={() => {}} onRemoveSet={() => {}} onAddWeight={() => {}} onRename={() => {}} onRemove={() => {}} {...over}
  />,
);

describe("help on the exercise card", () => {
  it("suggests a first weight without filling it in, and offers Orbit", () => {
    const html = card();
    expect(html).toContain("Try 10 kg in each hand first");
    expect(html).toContain("New to this? Ask Orbit");
    expect(html).not.toContain('value="10"');
    expect(card({ activeSetId: null })).not.toContain("Ask Orbit");
  });
  it("shows the target and its reason once there is history", () => {
    const lastSets = [{ id: "x", reps: 10, weight: 12, unit: "kg", completed: true }];
    const html = card({ lastSets, advice: { goal: "11 kg × 10 reps", why: "It has been 20 days, so start a little easier.", fewerSets: 1, load: 0.9, stepUp: null } });
    expect(html).toContain("Target 11 kg × 10 reps");
    expect(html).toContain("It has been 20 days");
    expect(html).not.toContain("Ask Orbit");
    expect(html).not.toContain("in each hand");
  });
  it("offers the harder version only before the first set", () => {
    const advice = { goal: null, why: "You did 15 or more in every set.", fewerSets: 0, load: 1, stepUp: "Push-ups" };
    const ex = (completed: boolean) => ({ id: "e", name: "Knee Push-ups", sets: [{ id: "s", reps: 15, unit: "bodyweight", completed }, { id: "t", reps: 15, unit: "bodyweight", completed: false }] });
    expect(card({ exercise: ex(false), advice })).toContain("Try Push-ups");
    expect(card({ exercise: ex(true), advice })).not.toContain("Try Push-ups");
  });
});

describe("your workout plan", () => {
  it("opens on the user's own answers", () => {
    const html = renderToStaticMarkup(<PlanSheet baseline={{ focusGoal: "fat_loss", biologicalSex: "female", age: 60, weightKg: 60, equipmentAccess: "home_dumbbells", trainingExperience: "beginner", availableTrainingTimeMinutes: "20-30" }} daysPerWeek={4} onSaved={() => {}} onClose={() => {}} />);
    const on = Array.from(html.matchAll(/aria-pressed="true"[^>]*>([^<]+)</g)).map((m) => m[1]);
    expect(on).toEqual(["Legs and glutes", "4 days", "20–30 min", "Home, with dumbbells", "New to it"]);
    expect(html).toContain("Built from your goal of losing fat and your body details.");
    expect(html).toContain("no jumping");
  });
});
