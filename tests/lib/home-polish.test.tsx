import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

vi.mock("next/dynamic", () => ({ default: (loader: any, opts: any) => ({ loader, opts }) }));
vi.mock("@/components/ui/Sheet", () => ({ default: ({ title, children }: any) => <div role="dialog"><h2>{title}</h2>{children}</div> }));

import { longestRun, readBestStreak, rememberBestStreak } from "@/lib/bestStreak";
import { greetingName, readCachedName, rememberName } from "@/lib/greetingName";
import { lazySafe, OpeningOverlay } from "@/lib/lazySafe";

function fakeStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}

describe("longestRun", () => {
  it("finds the longest run of consecutive days, in any order, ignoring repeats and bad dates", () => {
    expect(longestRun(["2026-03-03", "2026-03-01", "2026-03-02", "2026-03-02", "2026-03-10", "nope", ""])).toBe(3);
  });
  it("crosses month and year ends", () => {
    expect(longestRun(["2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02"])).toBe(4);
  });
  it("is 0 for nothing", () => { expect(longestRun([])).toBe(0); });
});

describe("best streak memory", () => {
  let store: ReturnType<typeof fakeStorage>;
  beforeEach(() => { store = fakeStorage(); });
  it("starts empty and not yet checked against full history", () => {
    expect(readBestStreak("u1", store)).toEqual({ best: 0, checked: false });
  });
  it("only ever goes up, and keeps the checked flag once set", () => {
    rememberBestStreak("u1", 60, true, store);
    rememberBestStreak("u1", 12, false, store);
    expect(readBestStreak("u1", store)).toEqual({ best: 60, checked: true });
  });
  it("is separate per user and survives broken stored data", () => {
    rememberBestStreak("u1", 60, true, store);
    expect(readBestStreak("u2", store)).toEqual({ best: 0, checked: false });
    store.setItem("satat_best_streak_v1:u3", "{oops");
    expect(readBestStreak("u3", store)).toEqual({ best: 0, checked: false });
  });
  it("does not throw when storage is unavailable", () => {
    const broken = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(readBestStreak("u1", broken as any)).toEqual({ best: 0, checked: false });
    expect(() => rememberBestStreak("u1", 5, true, broken as any)).not.toThrow();
  });
});

describe("greetingName", () => {
  it("uses the session name once the session has answered", () => {
    expect(greetingName({ status: "authenticated", sessionName: "Asha Rao", cached: "Old" })).toBe("Asha");
  });
  it("uses the remembered name while the session is still loading", () => {
    expect(greetingName({ status: "loading", sessionName: null, cached: "Asha" })).toBe("Asha");
  });
  it("never shows a remembered name after the session says there is none", () => {
    expect(greetingName({ status: "authenticated", sessionName: "", cached: "Asha" })).toBe("");
    expect(greetingName({ status: "unauthenticated", sessionName: null, cached: "Asha" })).toBe("");
  });
  it("remembers a name per user only", () => {
    const store = fakeStorage();
    rememberName("u1", "Asha", store);
    expect(readCachedName("u1", store)).toBe("Asha");
    expect(readCachedName("u2", store)).toBe("");
  });
});

describe("opening feedback", () => {
  it("shows an Opening message to screen readers and sighted users", () => {
    const html = renderToStaticMarkup(<OpeningOverlay />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Opening");
  });
  it("is used while a dialog downloads, but not for the silent tour", () => {
    const Fallback = () => null;
    expect((lazySafe(async () => ({ default: Fallback }), Fallback) as any).opts.loading).toBe(OpeningOverlay);
    expect((lazySafe(async () => ({ default: Fallback })) as any).opts.loading).toBeUndefined();
  });
});

describe("wiring", () => {
  const home = fs.readFileSync("components/dashboard/HomeView.tsx", "utf8");
  it("Home greets with the resolved name and passes the remembered best streak to the heatmap", () => {
    expect(home).toContain("greetingName({ status: sessionStatus, sessionName: session?.user?.name, cached: cachedName })");
    expect(home.match(/bestEver=\{bestEver\}/g)?.length).toBe(2);
  });
  it("the one-off full-history check is skipped once done and when history failed to load", () => {
    expect(home).toContain("if (stored.checked || unknown.history) return;");
  });
  it("the heatmap never shows less than the remembered best", () => {
    expect(fs.readFileSync("components/dashboard/ConsistencyHeatmap.tsx", "utf8")).toContain("return Math.max(streakDays, maxS, bestEver);");
  });
});

describe("next/dynamic options", () => {
  it("are written as object literals at each call (Next refuses anything else at build time)", () => {
    const src = fs.readFileSync("lib/lazySafe.tsx", "utf8");
    const calls = src.match(/dynamic\(safeLoader\([^\n]*\n?/g) ?? [];
    expect(calls.length).toBe(2);
    for (const c of calls) expect(c).toMatch(/, \{ ssr: false[^?]*\}\);/);
  });
});
