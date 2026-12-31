import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import PhoneTrain from "@/components/workout/train/PhoneTrain";
import WeekSteps from "@/components/workout/train/WeekSteps";
import { cheerFor, rewardText } from "@/lib/workouts/live";
import { phoneScreenFor } from "@/lib/workouts/phoneScreen";
import type { ExerciseLog } from "@/types";

(globalThis as any).React = React;

const none = vi.fn();
const base: React.ComponentProps<typeof PhoneTrain> = {
  today: "2026-12-31", weight: "72 kg", onWeight: none,
  next: { name: "Lower A", muscles: "Thighs and glutes", photo: "/a.jpg", why: null, exercises: 4, minutes: 35, planned: true },
  open: null, finished: null, saving: false, short: null,
  week: { done: 1, target: 2, steps: [{ label: "Upper A", state: "done" }, { label: "Lower A", state: "today" }] },
  last: null, others: [], planButton: "Change my plan",
  onStart: none, onContinue: none, onFinish: none, onDiscard: none, onReview: none, onOpenLast: none, onHistory: none,
  onAllWorkouts: none, onPick: none, onPast: none, onWalk: none, onBuild: none, onSay: none, onPlan: none,
};
const text = (over: Partial<typeof base> = {}) => renderToStaticMarkup(<PhoneTrain {...base} {...over} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("the phone's Train home", () => {
  it("shows the workout to start, its length and the week", () => {
    const t = text();
    for (const words of ["Lower A", "Thighs and glutes", "4 exercises , about 35 min", "Start workout", "1 of 2 done"]) expect(t.replace(/ ,/g, " ,")).toContain(words.replace(" ,", ","));
  });
  it("an open workout is continued, not started twice, and nothing else competes with it", () => {
    const t = text({ open: { name: "Lower A", photo: "/a.jpg", progress: "3 of 12 sets done", editing: false } });
    for (const words of ["In progress", "3 of 12 sets done", "Continue", "Finish now", "Discard"]) expect(t).toContain(words);
    for (const words of ["Start workout", "Log a past workout", "Other workouts"]) expect(t).not.toContain(words);
  });
  it("a finished day says so and names what is next", () => {
    const t = text({ finished: { name: "Lower A", photo: "/a.jpg", facts: "42 min, 12 sets", muscles: "Thighs", next: "Upper B" } });
    for (const words of ["Done for today", "42 min, 12 sets", "Next: Upper B", "See how it went"]) expect(t).toContain(words);
    expect(t).not.toContain("Start workout");
  });
  it("more workouts than planned never reads as '5 of 4'", () => {
    expect(text({ week: { ...base.week!, done: 3 } })).toContain("3 done");
  });
  it("each step says its state in words, not only by colour", () => {
    const html = renderToStaticMarkup(<WeekSteps steps={[...base.week!.steps, { label: "Upper B", state: "ahead" }]} />);
    for (const words of ["done", "today", "still to come"]) expect(html).toContain(`<span class="sr-only">${words}</span>`);
  });
});

describe("which Train screen a phone shows", () => {
  const at = { showingTodaySummary: false, hasAnything: true, canLive: true };
  it.each([
    ["live", {}, "live"], ["live", { canLive: false }, "list"], ["live", { canLive: false, hasAnything: false }, "home"],
    ["list", { hasAnything: false }, "list"], ["summary", {}, "home"], ["home", {}, "home"],
    ["home", { showingTodaySummary: true }, "home"], ["live", { showingTodaySummary: true }, "home"], ["summary", { showingTodaySummary: true }, "summary"],
  ] as const)("%s with %o is %s", (mode, over, screen) => {
    expect(phoneScreenFor(mode, { ...at, ...over })).toBe(screen);
  });
});

describe("what the live workout says", () => {
  const ex = (id: string, name: string, reps: number[], ticked: boolean): ExerciseLog =>
    ({ id, name, sets: reps.map((r, i) => ({ id: `${id}${i}`, reps: r, unit: "bodyweight", completed: ticked })) } as ExerciseLog);
  it("a set is worth its reps, a hold its seconds", () => {
    const squats = ex("a", "Bodyweight Squats", [12, 1, 0], true);
    expect(squats.sets.map((s) => rewardText(s, squats))).toEqual(["+12 reps", "+1 rep", "Done"]);
    const plank = ex("b", "Plank", [40], true);
    expect(rewardText(plank.sets[0], plank)).toBe("+40 sec");
  });
  it("cheers only when an exercise is finished and another is left", () => {
    const a = ex("a", "Bodyweight Squats", [12, 10], true), b = ex("b", "Plank", [40], false);
    expect(cheerFor([a, b], "a")).toEqual({ title: "Bodyweight Squats done", text: "22 reps. Plank is next.", done: 1, total: 2 });
    expect(cheerFor([a, b], "b")).toBeNull();
    expect(cheerFor([a], "a")).toBeNull(); // the last one goes to the finish screen
  });
});
