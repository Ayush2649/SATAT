import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "fs";
import path from "path";
import { OrbitMark, type OrbitState } from "@/components/orbit/OrbitMark";
import { OrbitHalo, ORBIT_MOODS, moodForState } from "@/components/orbit/OrbitHalo";
import { Orbit3DCore } from "@/components/orbit/Orbit3DCore";

const render = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("Orbit character", () => {
  it("draws a face: two eyes with irises and pupils, brows and a mouth", () => {
    const html = render(React.createElement(OrbitHalo, { size: 160 }));
    expect((html.match(/class="orbit-eye /g) || []).length).toBe(2);
    expect((html.match(/class="orbit-pupil"/g) || []).length).toBe(2);
    expect(html).toContain("orbit-brow-l");
    expect(html).toContain("orbit-brow-r");
    expect(html).toContain("orbit-mouth");
  });

  it("has no sprout on its head", () => {
    expect(render(React.createElement(OrbitHalo, { size: 160 }))).not.toMatch(/sprout|leaf/i);
  });

  it("offers nine moods", () => {
    expect(ORBIT_MOODS).toEqual(["idle", "listening", "thinking", "insight", "happy", "celebrating", "encouraging", "breathe", "sleepy"]);
  });

  it("maps every lifecycle state to a mood", () => {
    const expected: Record<OrbitState, string> = { idle: "idle", active: "idle", thinking: "thinking", responding: "listening", success: "happy", error: "encouraging" };
    for (const [state, mood] of Object.entries(expected)) {
      expect(moodForState(state as OrbitState)).toBe(mood);
      expect(render(React.createElement(OrbitMark, { state: state as OrbitState }))).toContain(`orbit-mood--${mood}`);
    }
  });

  it("lets an explicit mood override the state", () => {
    const html = render(React.createElement(OrbitHalo, { state: "thinking", mood: "celebrating", size: 120 }));
    expect(html).toContain("orbit-mood--celebrating");
    expect(html).toContain("orbit-halo--thinking");
    expect(html).toContain('aria-label="Orbit AI (celebrating)"');
  });

  it("forwards mood through Orbit3DCore", () => {
    expect(render(React.createElement(Orbit3DCore, { size: 184, mood: "breathe" }))).toContain("orbit-mood--breathe");
  });

  it("strips fine detail and orbiting moons at compact sizes", () => {
    const small = render(React.createElement(OrbitHalo, { size: 24 }));
    expect(small).toContain("orbit-halo--compact");
    expect(small).not.toContain("animateMotion");
    expect(small).not.toContain("orbit-detail");
    expect(small).not.toContain("feTurbulence");
    expect(small).toContain("orbit-eye ");
  });

  it("orbits a water drop and a heart when animated at normal sizes, and holds them still when not", () => {
    const moving = render(React.createElement(OrbitHalo, { size: 120 }));
    expect((moving.match(/<animateMotion /g) || []).length).toBe(4);
    expect(moving).toContain("orbit-moon-drop");
    expect(moving).toContain("orbit-moon-heart");
    const still = render(React.createElement(OrbitHalo, { size: 120, animated: false }));
    expect(still).not.toContain("animateMotion");
    expect(still).toContain("orbit-moon-drop");
  });

  it("adds grain texture only at large sizes", () => {
    expect(render(React.createElement(OrbitHalo, { size: 120 }))).toContain("feTurbulence");
    expect(render(React.createElement(OrbitHalo, { size: 64 }))).not.toContain("feTurbulence");
  });

  it("keeps every referenced id defined and unique across instances", () => {
    const html = render(React.createElement("div", null,
      React.createElement(OrbitHalo, { size: 24 }), React.createElement(OrbitHalo, { size: 160 })));
    const ids = Array.from(html.matchAll(/id="([^"]+)"/g), m => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of Array.from(html.matchAll(/url\(#([^\)]+)\)/g))) expect(ids).toContain(m[1]);
  });

  it("marks itself as pointer-watching only when asked", () => {
    expect(render(React.createElement(OrbitHalo, { size: 120, watchPointer: true }))).toContain('data-watch-pointer="true"');
    expect(render(React.createElement(OrbitHalo, { size: 120 }))).not.toContain("data-watch-pointer");
  });

  it("styles every mood and turns motion off for reduced motion", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../../styles/orbit-halo.css"), "utf8");
    for (const mood of ORBIT_MOODS) expect(css).toContain(`.orbit-mood--${mood}`);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
  });

  it("watches the pointer on Orbit's start screen", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../components/orbit/OrbitView.tsx"), "utf8");
    expect(src).toMatch(/<Orbit3DCore size=\{184\} state=\{orbitState\} watchPointer \/>/);
  });
});
