import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("components/Navigation.tsx", "utf8");
const phone = src.slice(src.indexOf('aria-label="Primary navigation"', src.indexOf("MOBILE BOTTOM")));
const sidebar = src.slice(src.indexOf("const navItems"), src.indexOf("];", src.indexOf("const navItems")));

describe("menu order", () => {
  it("puts Fuel straight after Today on phones, with Plan last", () => {
    expect(Array.from(phone.matchAll(/aria-label="(Today|Fuel|Quick track|Train|Plan)"/g), m => m[1]))
      .toEqual(["Today", "Fuel", "Quick track", "Train", "Plan"]);
  });
  it("uses the same order in the sidebar", () => {
    expect(Array.from(sidebar.matchAll(/href: "([^"]+)"/g), m => m[1]))
      .toEqual(["/dashboard", "/dashboard/diet", "/dashboard/workout", "/dashboard/tasks", "/dashboard/orbit"]);
  });
});
