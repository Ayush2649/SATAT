import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import BottomBar from "@/components/navigation/BottomBar";

(globalThis as any).React = React;
const src = readFileSync("components/Navigation.tsx", "utf8");
const phone = renderToStaticMarkup(React.createElement(BottomBar, { pathname: "/dashboard/diet", hidden: false, onOrbit: () => {} }));
const sidebar = src.slice(src.indexOf("const navItems"), src.indexOf("];", src.indexOf("const navItems")));

describe("menu order", () => {
  it("puts Fuel straight after Today on phones, Orbit in the middle and Plan last", () => {
    expect(Array.from(phone.matchAll(/>(Today|Fuel|Orbit|Train|Plan)<\/(?:a|button)>/g), m => m[1]))
      .toEqual(["Today", "Fuel", "Orbit", "Train", "Plan"]);
  });
  it("marks only the page that is open", () => {
    expect(phone.match(/aria-current="page"/g)?.length).toBe(1);
    expect(phone).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/dashboard\/diet"|<a[^>]*href="\/dashboard\/diet"[^>]*aria-current="page"/);
  });
  it("the bar replaces the old plus button and the header's Orbit badge", () => {
    expect(src).toContain("<BottomBar");
    expect(src).toContain("<TellOrbitSheet");
    expect(src).not.toContain('aria-label="Quick track"');
    expect(src.match(/<OrbitLauncherBadge/g)?.length).toBe(1);
  });
  it("uses the same order in the sidebar", () => {
    expect(Array.from(sidebar.matchAll(/href: "([^"]+)"/g), m => m[1]))
      .toEqual(["/dashboard", "/dashboard/diet", "/dashboard/workout", "/dashboard/tasks", "/dashboard/orbit"]);
  });
});
