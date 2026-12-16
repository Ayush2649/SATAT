import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";

vi.mock("@/components/orbit/OrbitMark", () => ({ OrbitMark: () => null }));
import { swipeDirection } from "@/components/ui/ProductTour";

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const css = read("app/globals.css");
const shell = read("styles/app-shell.css");
const tour = read("components/ui/ProductTour.tsx");

describe("welcome tour swipe", () => {
  it("a clear leftward swipe goes forward, rightward goes back", () => {
    expect(swipeDirection(-80, 5)).toBe(1);
    expect(swipeDirection(90, -10)).toBe(-1);
  });
  it("short drags and mostly vertical scrolls do nothing", () => {
    expect(swipeDirection(-40, 0)).toBe(0);
    expect(swipeDirection(-70, 60)).toBe(0);
    expect(swipeDirection(0, 200)).toBe(0);
  });
});

describe("welcome tour motion", () => {
  it("each step is keyed so it animates in from the side it was reached from", () => {
    expect(tour).toContain('<div key={step} className="tour-step"');
    expect(tour).not.toContain("setAnimating");
  });
  it("uses the tour animation classes that the stylesheet defines", () => {
    for (const c of ["tour-backdrop", "tour-panel", "tour-step", "tour-item", "tour-bar", "tour-ring", "tour-float"]) {
      expect(tour).toContain(c);
      expect(css).toContain(`.${c} {`);
    }
  });
  it("turns all of it off for people who ask for reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\n  \.tour-backdrop, \.tour-panel, \.tour-step, \.tour-item, \.tour-bar, \.tour-ring, \.tour-float \{ animation: none !important; \}/);
  });
  it("shows which step you are on in words as well as dots", () => {
    expect(tour).toContain("{step + 1} of 5");
  });
});

describe("onboarding in dark mode", () => {
  it("mint pills and banners become a dark green tint with light text", () => {
    expect(shell).toMatch(/html\.dark \.bg-\\\[\\#B7F0D0\\\],\nhtml\.dark \.bg-\\\[\\#B7F0D0\\\]\\\/80 \{\n  background-color: rgba\(45, 106, 79, 0\.30\) !important;\n  color: #A7F3D0 !important;/);
  });
  it("eating-style cards use a dark overlay instead of a white one", () => {
    expect(read("components/onboarding/StepDiet.tsx")).toContain("dark:from-[#141916]/95 dark:via-[#141916]/90 dark:to-[#141916]/75");
  });
  it("the back button is not a white disc", () => {
    expect(read("app/onboarding/page.tsx")).toContain("bg-white/70 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20");
  });
  it("content cannot scroll up underneath the phone's status bar", () => {
    const page = read("app/onboarding/page.tsx");
    expect(page).toContain("onboarding-statusbar-scrim fixed top-0 inset-x-0 z-30");
    expect(page).toContain("pt-[max(1.25rem,calc(env(safe-area-inset-top)+0.5rem))]");
  });
});

import { countUpValue } from "@/lib/countUp";
import { stepSlideDirection } from "@/lib/onboarding/motion";

describe("onboarding motion", () => {
  it("a later step slides in from the right, an earlier one from the left", () => {
    expect(stepSlideDirection(2, 3)).toBe(1);
    expect(stepSlideDirection(3, 2)).toBe(-1);
    expect(stepSlideDirection(4, 4)).toBe(1);
  });
  it("the step container is keyed by step and carries the direction", () => {
    const page = read("app/onboarding/page.tsx");
    expect(page).toContain("key={state.currentStep}");
    expect(page).toContain('className="ob-step w-full flex-1 flex flex-col justify-between"');
    expect(page).toContain('["--ob-dir" as string]: slideDirRef.current');
  });
  it("defines the step, section, tick and progress animations, all off under reduced motion", () => {
    for (const k of ["ob-step-in", "ob-rise", "ob-pop", "ob-seg"]) expect(css).toContain(`@keyframes ${k} {`);
    expect(css).toContain(".ob-step :is(div, span):has(> svg.lucide-check) { animation: ob-pop");
    expect(css).toMatch(/\.ob-step, \.ob-step > div > \*, [^{]*\.ob-seg-current \{ animation: none !important; \}/);
  });
});

describe("plan reveal count-up", () => {
  it("starts at 0 and ends exactly on the target", () => {
    expect(countUpValue(2665, 0)).toBe(0);
    expect(countUpValue(2665, 1)).toBe(2665);
    expect(countUpValue(2665, 5)).toBe(2665);
  });
  it("never overshoots and only rises", () => {
    let last = 0;
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const v = countUpValue(135, p);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v).toBeLessThanOrEqual(135);
      last = v;
    }
  });
  it("copes with bad input", () => {
    expect(countUpValue(NaN, 0.5)).toBe(0);
    expect(countUpValue(100, NaN)).toBe(100);
    expect(countUpValue(100, -1)).toBe(0);
  });
  it("the reveal shows the counted numbers but tells screen readers the real total", () => {
    const reveal = read("components/onboarding/StepReveal.tsx");
    expect(reveal).toContain("const shownCalories = useCountUp(rhythm?.targetCalories);");
    expect(reveal).toContain("aria-label={rhythm?.targetCalories?.toLocaleString()}");
    expect(reveal).toContain("`${shownProtein ?? rhythm.proteinGrams}g`");
  });
});
