import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { WaterCardView, changeWater, fetchDayWater, type WaterState } from "@/components/dashboard/WaterCard";
import { applyWaterChange, formatWater, parseWaterChange, waterProgress } from "@/lib/health/water";

const noop = () => {};
const render = (state: WaterState, opts: { isToday?: boolean; isFuture?: boolean } = {}) =>
  renderToStaticMarkup(<WaterCardView state={state} isToday={opts.isToday ?? true} isFuture={opts.isFuture} onChange={noop} onRetry={noop} />);
const ready = (ml: number): WaterState => ({ status: "ready", ml, goal: 3000 });
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("water helpers", () => {
  it("accepts whole ml changes within limits, including removing a glass", () => {
    expect(parseWaterChange(250)).toBe(250);
    expect(parseWaterChange("500")).toBe(500);
    expect(parseWaterChange(-250)).toBe(-250);
    for (const bad of [0, 2001, -2001, 12.5, "abc", "", null, undefined, NaN, Infinity]) expect(parseWaterChange(bad)).toBeNull();
  });
  it("totals never go below zero or above the daily cap", () => {
    expect(applyWaterChange(500, 250)).toBe(750);
    expect(applyWaterChange(100, -250)).toBe(0);
    expect(applyWaterChange(9900, 2000)).toBe(10000);
    expect(applyWaterChange(NaN, 250)).toBe(250);
  });
  it("formats and measures progress", () => {
    expect(formatWater(750)).toBe("750 ml");
    expect(formatWater(1500)).toBe("1.5 L");
    expect(formatWater(3000)).toBe("3 L");
    expect(waterProgress(750, 3000)).toBe(25);
    expect(waterProgress(4000, 3000)).toBe(100);
    expect(waterProgress(0, 3000)).toBe(0);
  });
});

describe("WaterCardView", () => {
  it("shows the logged amount, the goal and what is left", () => {
    const html = render(ready(750));
    expect(html).toContain("750 ml");
    expect(html).toContain("of 3 L");
    expect(html).toContain("2.25 L to go.");
    expect(html).toContain('aria-valuenow="25"');
    expect(html).toContain("Remove 250 ml");
  });
  it("with nothing logged it says so and offers no remove button", () => {
    const html = render(ready(0));
    expect(html).toContain("No water logged yet today.");
    expect(html).not.toContain("Remove 250 ml");
    expect(render(ready(0), { isToday: false })).toContain("No water was logged for this day.");
  });
  it("the phone's glasses card can add a glass or a bottle", () => {
    const html = renderToStaticMarkup(<WaterCardView state={ready(1000)} isToday look="glasses" onChange={noop} onRetry={noop} />);
    expect(html).toContain(" 250 ml");
    expect(html).toContain(" 500 ml");
    expect(html).toContain("Remove 250 ml");
  });
  it("says when the goal is reached", () => {
    expect(render(ready(3250))).toContain("Goal reached.");
  });
  it("loading and error never show a number", () => {
    const loading = render({ status: "loading" });
    expect(loading).toContain('role="status"');
    expect(loading).not.toContain(" ml");
    const error = render({ status: "error" });
    expect(error).toContain("Couldn&#x27;t load water");
    expect(error).toContain("Retry");
    expect(error).not.toContain("0 ml");
  });
  it("a future day cannot be logged", () => {
    const html = render(ready(0), { isFuture: true });
    expect(html).toContain("This day hasn&#x27;t happened yet.");
    expect(html).not.toContain("<button");
  });
});

describe("water requests", () => {
  it("a failed load is an error, not zero", async () => {
    expect(await fetchDayWater("2026-12-01", reply(500, { error: "x" }))).toEqual({ status: "error" });
    expect(await fetchDayWater("2026-12-02", reply(200, { nope: true }))).toEqual({ status: "error" });
    expect(await fetchDayWater("2026-12-03", reply(200, { ml: 500, goal: 3000 }))).toEqual({ status: "ready", ml: 500, goal: 3000 });
  });
  it("a save returns the new total, or a message when it fails", async () => {
    expect(await changeWater("2026-12-17", 250, reply(200, { ml: 750, goal: 3000 }))).toEqual({ ok: true, ml: 750, goal: 3000 });
    expect(await changeWater("2026-12-17", 250, reply(500, {}))).toEqual({ ok: false, msg: "Couldn't save your water. Try again." });
  });
});

describe("wiring", () => {
  it("Today shows the water card in both layouts, and the route checks sign-in, date and amount", () => {
    const home = fs.readFileSync("components/dashboard/HomeView.tsx", "utf8");
    const phone = fs.readFileSync("components/dashboard/today/PhoneToday.tsx", "utf8");
    expect(home.split("<WaterCard ").length - 1).toBe(1);
    expect(phone.split("<WaterCard ").length - 1).toBe(1);
    const route = fs.readFileSync("app/api/health/water/route.ts", "utf8");
    expect(route).toContain("getServerSession");
    expect(route).toContain("parseWaterChange");
    expect(route).toContain("date > todayIST()");
  });
  it("Orbit and the card share one total", () => {
    expect(fs.readFileSync("lib/health/waterStore.ts", "utf8")).toContain('collection("habits")');
  });
  it("the Fuel page no longer claims no water was logged", () => {
    expect(fs.readFileSync("components/diet/DietPage.tsx", "utf8")).not.toContain("No water logged");
  });
});
