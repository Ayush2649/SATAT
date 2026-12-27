import React from "react";
import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
(globalThis as any).React = React;

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
const db = vi.hoisted(() => ({ log: [] as string[], fail: "" }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: { collection: (name: string) => ({ doc: () => ({ get: async () => {
    db.log.push(`start ${name}`);
    await new Promise((r) => setTimeout(r, 5));
    db.log.push(`end ${name}`);
    if (db.fail === name) throw new Error("offline");
    return { exists: false, data: () => undefined };
  } }) }) },
}));

import { getPlanSummary } from "@/lib/ai/planSummaryServer";
import { clearSavedCopies, keepOnlyCopiesOf } from "@/lib/savedCopy";
import { readSavedDay, saveDay } from "@/lib/health/savedDay";

const read = (p: string) => fs.readFileSync(p, "utf8");
const session = { user: { id: "u1", email: "a@example.com" } } as any;

describe("Settings opens without waiting for the plan", () => {
  beforeEach(() => { db.log.length = 0; db.fail = ""; vi.stubEnv("NEXTAUTH_SECRET", "test-secret"); });
  it("reads the plan and the usage at the same time", async () => {
    await getPlanSummary(session);
    expect(db.log.slice(0, 2).every((l) => l.startsWith("start"))).toBe(true);
  });
  it.each(["billing", "aiUsage"])("still answers when %s cannot be read", async (name) => {
    db.fail = name;
    const summary = await getPlanSummary(session);
    expect(summary.plan).toBe("free");
    expect(summary.features.length).toBeGreaterThan(0);
  });
  it("loads the plan card on its own, behind a placeholder", () => {
    const page = read("app/dashboard/settings/page.tsx");
    expect(page).toMatch(/<Suspense fallback=\{<PlanSettingsSkeleton \/>\}>\s*<PlanSection session=\{session\} \/>/);
    expect(page.split("export default async function SettingsPage")[1]).not.toContain("getPlanSummary");
  });
});

describe("Today opens with the last steps and water", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      get length() { return m.size; }, key: (i: number) => Array.from(m.keys())[i] ?? null,
      getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k),
    } });
    keepOnlyCopiesOf("u1");
  });
  it("gives back only the same day and the same person", () => {
    saveDay("steps", "u1", "2026-12-23", { steps: 4000 });
    expect(readSavedDay("steps", "u1", "2026-12-23")).toEqual({ steps: 4000 });
    expect(readSavedDay("steps", "u1", "2026-12-24")).toBeUndefined();
    expect(readSavedDay("steps", "u2", "2026-12-23")).toBeUndefined();
    expect(readSavedDay("water", "u1", "2026-12-23")).toBeUndefined();
    expect(readSavedDay("steps", undefined, "2026-12-23")).toBeUndefined();
  });
  it("is removed at sign-out", () => {
    saveDay("water", "u1", "2026-12-23", { ml: 500 });
    clearSavedCopies();
    expect(readSavedDay("water", "u1", "2026-12-23")).toBeUndefined();
  });
});

it("the Under 18 page has a main landmark", () => {
  expect(read("app/onboarding/under-18/page.tsx")).toMatch(/<main\b[\s\S]*<\/main>/);
});
