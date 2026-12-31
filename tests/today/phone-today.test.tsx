import fs from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

(globalThis as any).React = React;
vi.mock("@/lib/firestore", () => ({ getProjects: vi.fn(async () => []), historyStartDate: () => "2025-11-26", saved: { projects: () => undefined } }));
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: any) => <a href={href} {...p}>{children}</a> }));

import PhoneToday from "@/components/dashboard/today/PhoneToday";
import { WaterCardView } from "@/components/dashboard/WaterCard";
import { todayUnknowns } from "@/components/dashboard/todayData";
import { DEFAULT_MACRO_GOALS } from "@/lib/nutrition/goals";

const base = {
  date: "2026-12-31", today: "2026-12-31", greeting: "Good morning", firstName: "Asha", streakDays: 3, meals: [], tasks: [],
  totals: { cal: 0, p: 0, c: 0, f: 0 }, goals: DEFAULT_MACRO_GOALS, goalIsDefault: true, showTargets: true, unknown: todayUnknowns([], true),
  upNext: null, openWorkout: null, workoutTitle: "Choose a workout", workoutCover: null, allMeals: [], allSessions: [], allTasks: [],
  onPickDate: () => {}, onToggleTask: () => {}, taskToggleLabel: (t: string) => `Mark "${t}" as done`,
} as React.ComponentProps<typeof PhoneToday>;
const html = (over: Partial<typeof base> = {}) => renderToStaticMarkup(<PhoneToday {...base} {...over} />);
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("phone Today", () => {
  it("an empty day is honest: nothing eaten, nothing planned, full target left", () => {
    const t = text(html());
    expect(t).toContain("0 of 3 meals");
    expect(t).toContain("No tasks");
    expect(t).toContain("2,000 kcal left");
    expect(t).toContain("Using default goals");
  });
  it("shows no target to someone who should not see one", () => {
    const t = text(html({ showTargets: false, totals: { cal: 640, p: 30, c: 80, f: 20 } }));
    expect(t).toContain("640 kcal eaten");
    expect(t).not.toMatch(/kcal left|of 150 g|default goals/);
  });
  it("shows a dash, never a zero, for what failed to load, and offers no next step", () => {
    const h = html({ unknown: todayUnknowns(["meals", "allMeals", "tasks", "sessions"], true) });
    expect(text(h)).not.toMatch(/0 of 3 meals|No tasks|kcal left/);
    expect(text(h)).toContain("couldn’t load all of this day");
    expect(h).not.toContain('class="td-next"');
  });
  it("an earlier day can be left again and is not told what to do next", () => {
    const h = html({ date: "2026-12-30" });
    expect(h).toContain("Back to today");
    expect(h).not.toContain('class="td-next"');
  });
  const plan = { kind: "next", title: "Upper body A", subtitle: "Push · 6 exercises", cta: "Start workout", href: "/dashboard/workout?start=t1", exercises: [] } as any;
  it("today's workout stays on screen with its photo and Start workout, at every hour", () => {
    vi.useFakeTimers();
    try {
      for (const hour of [2, 8, 13, 17, 20]) {
        vi.setSystemTime(new Date(2026, 11, 31, hour));
        const h = html({ upNext: plan, workoutTitle: plan.title, workoutCover: "/photos/template-push-lg.webp" });
        const card = h.match(/<section class="td-next" aria-label="Today’s workout">.*?<\/section>/)?.[0] ?? "";
        expect(card).toContain('src="/photos/template-push-lg.webp"');
        expect(card).toContain("Upper body A");
        expect(card).toMatch(/href="\/dashboard\/workout\?start=t1"[^>]*>Start workout</);
        expect(h.split("Start workout").length - 1).toBe(1);
      }
    } finally { vi.useRealTimers(); }
  });
  it("without a plan the card still has a photo and Start workout; once done or on an earlier day it goes", () => {
    const card = html().match(/aria-label="Today’s workout">.*?<\/section>/)?.[0] ?? "";
    expect(card).toContain("<img");
    expect(card).toContain("Choose a workout");
    expect(card).toContain("Start workout");
    expect(html({ session: { id: "s", date: base.date, exercises: [], createdAt: 1 } as any })).not.toContain('aria-label="Today’s workout"');
    expect(html({ date: "2026-12-30" })).not.toContain('aria-label="Today’s workout"');
  });
  it("water and steps come after To do and the month", () => {
    const src = fs.readFileSync("components/dashboard/today/PhoneToday.tsx", "utf8");
    const at = ["<TaskList ", "<Month ", "<WaterCard ", "<StepsCard "].map((t) => src.indexOf(t));
    expect(at).toEqual([...at].sort((x, y) => x - y));
  });
  it("every day so far can be opened from the month, later ones cannot", () => {
    const h = html({ date: "2026-12-10", today: "2026-12-20" });
    const days = h.match(/<button[^>]*aria-label="\w+, Dec \d+: [^"]*"[^>]*>/g) ?? [];
    expect(days).toHaveLength(31);
    expect(days.filter((b) => b.includes("disabled"))).toHaveLength(11);
    expect(days.filter((b) => b.includes('aria-pressed="true"'))).toHaveLength(1);
  });
});

describe("water as glasses", () => {
  it("fills one glass for every 250 ml and can take one back", () => {
    const h = renderToStaticMarkup(<WaterCardView look="glasses" isToday state={{ status: "ready", ml: 750, goal: 3000 }} onChange={() => {}} onRetry={() => {}} />);
    expect(h.match(/data-on="true"/g)).toHaveLength(3);
    expect(h.match(/data-on=/g)).toHaveLength(12);
    expect(h).toContain("Remove 250 ml");
  });
});

describe("telling Orbit", () => {
  it("the message is not put in the address, where a link could send one", () => {
    const sheet = fs.readFileSync("components/navigation/TellOrbitSheet.tsx", "utf8");
    expect(sheet).toContain("handToOrbit(message)");
    expect(sheet).not.toContain("?q=");
    expect(sheet).toContain("releaseHistory();");
  });
  it("the chat sends it only after the saved conversation is loaded", () => {
    expect(fs.readFileSync("components/orbit/OrbitView.tsx", "utf8")).toMatch(/historyFor !== storageKey\) return;\s*const message = takeForOrbit\(\);/);
  });
});
