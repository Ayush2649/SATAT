import { describe, it, expect } from "vitest";
import React from "react";
import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { REEL_CUES, REEL_PACE, REEL_SCENES, REEL_SEEN_KEY, REEL_TOTAL_MS, reelCuesBetween, reelPosition, sceneStartMs } from "@/lib/onboarding/demoReel";
import { REEL_SOUND_KEY } from "@/lib/onboarding/reelSound";
import { DemoReel, swipeDirection } from "@/components/ui/ProductTour";

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("demo reel timing", () => {
  it("walks Today, Fuel, Train and Orbit in 28 seconds, slow enough to read", () => {
    expect(REEL_SCENES.map(s => s.id)).toEqual(["today", "fuel", "train", "orbit"]);
    expect(REEL_SCENES.every(s => s.durationMs === 7000)).toBe(true);
    expect(REEL_TOTAL_MS).toBe(28000);
  });
  it("plays every scene's moments 1.4x further apart, so they keep pace with the longer scenes", () => {
    expect(REEL_PACE).toBe(1.4);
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
    expect(reelPosition(3500)).toEqual({ index: 0, progress: 0.5, done: false });
    expect(reelPosition(7000)).toEqual({ index: 1, progress: 0, done: false });
    expect(reelPosition(27999).index).toBe(3);
    expect(reelPosition(28000)).toEqual({ index: 3, progress: 1, done: true });
    expect(reelPosition(-50)).toEqual({ index: 0, progress: 0, done: false });
  });
  it("knows where each scene starts", () => {
    expect([0, 1, 2, 3].map(sceneStartMs)).toEqual([0, 7000, 14000, 21000]);
  });
});

describe("demo reel sounds", () => {
  const kinds = (from: number, to: number) => reelCuesBetween(from, to).map(c => c.kind);
  it("gives each scene its own sounds: ticks and pencil strikes, a camera shutter, logged sets and a PR chime, a sent message", () => {
    const today = kinds(0, 7000);
    expect(today.filter(k => k === "tick")).toHaveLength(3);
    expect(today.filter(k => k === "strike")).toHaveLength(3);
    expect(kinds(7000, 14000)).toContain("shutter");
    expect(kinds(7000, 14000).filter(k => k === "blip")).toHaveLength(4);
    expect(kinds(14000, 21000).filter(k => k === "tap")).toHaveLength(3);
    expect(kinds(14000, 21000)).toContain("chime");
    expect(kinds(21000, 28000)).toEqual(expect.arrayContaining(["send", "receive"]));
  });
  it("swooshes as each scene slides in", () => {
    for (const start of [0, 7000, 14000, 21000]) expect(kinds(start, start + 200)).toEqual(["swoosh"]);
  });
  it("fires each sound once, when the clock passes it, and never when it jumps or stands still", () => {
    const all = reelCuesBetween(-1, REEL_TOTAL_MS);
    expect(all.length).toBe(REEL_CUES.length);
    expect(all.map(c => c.atMs)).toEqual([...all.map(c => c.atMs)].sort((a, b) => a - b));
    let fired = 0;
    for (let t = 0; t < REEL_TOTAL_MS; t += 16) fired += reelCuesBetween(t, t + 16).length;
    expect(fired).toBe(all.length);
    expect(reelCuesBetween(5000, 5000)).toEqual([]);
  });
  it("lines the shutter up with the on-screen shutter press", () => {
    const shutter = reelCuesBetween(7000, 14000).find(c => c.kind === "shutter")!;
    expect(shutter.atMs).toBe(7000 + Math.round((0.2 * REEL_PACE + 0.5) * 1000));
  });
  it("remembers a mute choice on this device", () => {
    expect(REEL_SOUND_KEY).toBe("satat_reel_sound_v1");
  });
});

describe("demo reel screen", () => {
  const html = renderToStaticMarkup(React.createElement(DemoReel, { onClose: () => {} }));
  it("is a labelled dialog with four progress segments and a Skip button", () => {
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="SATAT in 30 seconds"');
    expect((html.match(/class="reel-seg"/g) || []).length).toBe(4);
    expect(html).toMatch(/>Skip</);
  });
  it("opens on the Today scene with Orbit narrating", () => {
    expect(html).toContain('data-scene="today"');
    expect(html).toContain("Your plan, meals and workouts live right here.");
    expect(html).toContain("in one glance.");
    expect(html).toContain("orbit-halo");
  });
  it("has a sound switch next to Skip", () => {
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-label="Sound"/);
  });
  it("spaces moments out with the pace", () => {
    expect(html).toContain("--d:0.14s");
    expect(html).not.toMatch(/--d:\d+\.\d{4,}s/);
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
  it("scans a sharp, real oatmeal bowl and names what's in it", () => {
    const src = read("components/ui/ProductTour.tsx");
    expect(src).toContain("/reel/oatmeal.webp");
    expect(src).not.toMatch(/thali/i);
    for (const item of ["Banana", "Peanut butter", "Dark chocolate", "Rolled oats", "Banana PB oatmeal", "Added to breakfast"]) expect(src).toContain(item);
    expect(fs.existsSync("public/reel/oatmeal.webp")).toBe(true);
    expect(fs.existsSync("public/reel/thali.webp")).toBe(false);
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
  it("credits the sunrise photo, and no longer the old Commons oatmeal", () => {
    const credits = read("app/credits/page.tsx");
    expect(credits).toContain("The Sunrise of Yoga at Goa");
    expect(credits).not.toContain("Healthy Oatmeal with Berries");
    expect(credits).not.toMatch(/thali in the tour/i);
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

describe("the reel fits the space it is given", () => {
  it("lays out at 390px wide and scales to fit, never cropping the height it needs", async () => {
    const { fitReel, REEL_DESIGN_W, REEL_MIN_H } = await import("@/lib/onboarding/demoReel");
    expect(REEL_DESIGN_W).toBe(390);
    // A standard phone: drawn at its own size.
    expect(fitReel(390, 844)).toEqual({ scale: 1, width: 390, height: 844 });
    // A small phone is width-bound: everything shrinks together, nothing is cut.
    const se = fitReel(320, 568);
    expect(se.scale).toBeCloseTo(Math.min(320 / 390, 568 / REEL_MIN_H), 5);
    expect(se.width * se.scale).toBeCloseTo(320, 5);
    expect(se.height * se.scale).toBeCloseTo(568, 5);
    expect(se.height).toBeGreaterThanOrEqual(REEL_MIN_H - 1e-9);
    expect(se.width).toBeGreaterThanOrEqual(REEL_DESIGN_W - 1e-9);
    // A short, wide window is height-bound.
    const short = fitReel(1000, 500);
    expect(short.scale).toBeCloseTo(500 / REEL_MIN_H, 5);
    // Big screens grow it a little, not without limit.
    expect(fitReel(2000, 2000).scale).toBe(1.2);
    // A zero-size box (not laid out yet) never divides by zero.
    expect(fitReel(0, 0)).toEqual({ scale: 1, width: 390, height: REEL_MIN_H });
  });

  it("draws every scene inside a canvas scaled to the dialog", () => {
    const src = fs.readFileSync("components/ui/ProductTour.tsx", "utf8");
    expect(src).toContain('className="reel-canvas');
    expect(src).toMatch(/transform: `scale\(\$\{fit\.scale\}\)`/);
    expect(src).toContain("new ResizeObserver");
  });
});
