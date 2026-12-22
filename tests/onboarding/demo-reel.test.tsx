import { describe, it, expect } from "vitest";
import React from "react";
import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { REEL_SCENES, REEL_SEEN_KEY, REEL_TOTAL_MS, reelPosition, sceneStartMs } from "@/lib/onboarding/demoReel";
import { DemoReel, swipeDirection } from "@/components/ui/ProductTour";

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("demo reel timing", () => {
  it("walks Today, Fuel, Train and Orbit in 20 seconds", () => {
    expect(REEL_SCENES.map(s => s.id)).toEqual(["today", "fuel", "train", "orbit"]);
    expect(REEL_TOTAL_MS).toBe(20000);
  });
  it("gives every scene a two-part headline, an Orbit line and a mood", () => {
    for (const s of REEL_SCENES) {
      expect(s.title).toHaveLength(2);
      expect(s.line.length).toBeGreaterThan(10);
      expect(s.mood).toBeTruthy();
    }
  });
  it("maps elapsed time to a scene and its progress", () => {
    expect(reelPosition(0)).toEqual({ index: 0, progress: 0, done: false });
    expect(reelPosition(2500)).toEqual({ index: 0, progress: 0.5, done: false });
    expect(reelPosition(5000)).toEqual({ index: 1, progress: 0, done: false });
    expect(reelPosition(19999).index).toBe(3);
    expect(reelPosition(20000)).toEqual({ index: 3, progress: 1, done: true });
    expect(reelPosition(-50)).toEqual({ index: 0, progress: 0, done: false });
  });
  it("knows where each scene starts", () => {
    expect([0, 1, 2, 3].map(sceneStartMs)).toEqual([0, 5000, 10000, 15000]);
  });
});

describe("demo reel screen", () => {
  const html = renderToStaticMarkup(React.createElement(DemoReel, { onClose: () => {} }));
  it("is a labelled dialog with four progress segments and a Skip button", () => {
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="SATAT in 20 seconds"');
    expect((html.match(/class="reel-seg"/g) || []).length).toBe(4);
    expect(html).toMatch(/>Skip</);
  });
  it("opens on the Today scene with Orbit narrating", () => {
    expect(html).toContain('data-scene="today"');
    expect(html).toContain("Your plan, meals and workouts live right here.");
    expect(html).toContain("in one glance.");
    expect(html).toContain("orbit-halo");
  });
  it("never lets a button label wrap", () => {
    for (const m of Array.from(html.matchAll(/<button[^>]*class="([^"]*)"/g))) expect(m[1]).toContain("whitespace-nowrap");
  });
  it("sets each scene on a backdrop with its own brand colour", () => {
    expect(html).toContain('data-theme="today"');
    expect(html).toContain("reel-panel--photo");
    expect(html).toContain("/reel/sunrise.webp");
    const src = read("components/ui/ProductTour.tsx");
    expect(src).not.toMatch(/text-gray-\d/);
  });
  it("scans a sharp, real thali photo", () => {
    expect(read("components/ui/ProductTour.tsx")).toContain("/reel/thali.webp");
    expect(fs.existsSync("public/reel/thali.webp")).toBe(true);
  });
  it("uses its own seen-flag, so everyone (old-tour users too) sees the reel once", () => {
    expect(REEL_SEEN_KEY).toBe("satat_reel_v1");
    for (const f of ["components/ui/ProductTour.tsx", "components/ui/LazyProductTour.tsx", "components/ReminderPrompt.tsx",
      "components/onboarding/useOnboardingWizard.ts", "components/settings/OnboardingSetupSettings.tsx"]) {
      const src = read(f);
      expect(src, f).toContain("REEL_SEEN_KEY");
      expect(src, f).not.toContain("satat_tour_v1");
    }
  });
});

describe("demo reel motion", () => {
  const css = read("styles/demo-reel.css");
  it("is loaded by the app", () => {
    expect(read("app/globals.css")).toContain('@import "../styles/demo-reel.css";');
  });
  it("gives each scene its own colours", () => {
    for (const id of ["today", "fuel", "train", "orbit", "finale"]) expect(css).toContain(`.reel[data-theme="${id}"]`);
  });
  it("uses SATAT's own palette and follows the app theme", () => {
    expect(css).toContain("--r-coral: #E05A47");
    expect(css).toContain("--r-sage: #2D6A4F");
    expect(css).toContain("background: var(--surface-1)");
    expect(css).toContain("html.dark .reel");
    expect(css).not.toMatch(/background-clip: text[^}]*var\(--a2\)/);
    expect(css).not.toMatch(/#8B6CFF|#2ED3F0|#9BE15D/i);
  });
  it("credits the sunrise photo", () => {
    expect(read("app/credits/page.tsx")).toContain("The Sunrise of Yoga at Goa");
  });
  it("counts numbers up with an animatable property", () => {
    expect(css).toContain("@property --n");
  });
  it("pauses every animation while the reel is held or hidden", () => {
    expect(css).toMatch(/\.reel\[data-paused="true"\] \*[^{]*\{[^}]*animation-play-state: paused/);
  });
  it("shows finished, still scenes for reduced motion", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
  });
  it("drops the old tour styles", () => {
    expect(read("app/globals.css")).not.toContain(".tour-panel {");
  });
});

describe("swipe", () => {
  it("a clear leftward swipe goes forward, rightward goes back, small or vertical drags do nothing", () => {
    expect(swipeDirection(-80, 5)).toBe(1);
    expect(swipeDirection(90, -10)).toBe(-1);
    expect(swipeDirection(-40, 0)).toBe(0);
    expect(swipeDirection(-70, 60)).toBe(0);
  });
});
