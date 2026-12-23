import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeFakeDb } from "../health/fakeDb";

const holder = vi.hoisted(() => ({ fake: null as any }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: {
    collection: (name: string) => holder.fake.db.collection(name),
    runTransaction: (work: any) => holder.fake.db.runTransaction(work),
  },
}));

import { log_ritual_entry, ritualNote } from "@/lib/orbit/mutationEngine";
import { mergeStepsIntoHabits } from "@/lib/orbit/contextEngine";
import { serializeOrbitContext } from "@/lib/orbit/contextSerializer";

const U = "user_1";
const D = "2026-12-16";
const id = `${U}_${D}`;
const watchDay = () => makeFakeDb({ healthActivity: { [id]: { userId: U, date: D, steps: 7000, source: "watch", updatedAt: 5 } } });

describe("Orbit step logging uses the shared store", () => {
  beforeEach(() => { holder.fake = makeFakeDb(); });

  it("log 3000 steps on an empty day stores 3000 as manual", async () => {
    const res = await log_ritual_entry({ userId: U, ritualType: "steps", steps: 3000, date: D });
    expect(res.currentTotalSteps).toBe(3000);
    expect(res.stepsFromWatch).toBeFalsy();
    expect(holder.fake.data.healthActivity[id]).toMatchObject({ steps: 3000, source: "manual", userId: U });
  });

  it("log 2000 more adds to the manual total", async () => {
    await log_ritual_entry({ userId: U, ritualType: "steps", steps: 3000, date: D });
    const res = await log_ritual_entry({ userId: U, ritualType: "steps", steps: 2000, date: D });
    expect(res.currentTotalSteps).toBe(5000);
    expect(ritualNote(res)).toBe("Logged 2,000 steps (Total: 5,000).");
  });

  it("on a watch day the store is unchanged and the reply does not say Logged", async () => {
    holder.fake = watchDay();
    const res = await log_ritual_entry({ userId: U, ritualType: "steps", steps: 3000, date: D });
    expect(res.stepsFromWatch).toBe(true);
    expect(res.currentTotalSteps).toBe(7000);
    expect(holder.fake.data.healthActivity[id].steps).toBe(7000);
    const note = ritualNote(res);
    expect(note).toBe("Your steps today come from your watch (7,000 so far), so I didn't add to them.");
    expect(note).not.toMatch(/Logged/);
  });

  it("hydration_and_steps on a watch day still logs the water", async () => {
    holder.fake = watchDay();
    const res = await log_ritual_entry({ userId: U, ritualType: "hydration_and_steps", amountMl: 500, steps: 3000, date: D });
    expect(res.currentTotalMl).toBe(500);
    expect(Object.values(holder.fake.data.habits as Record<string, any>)[0].waterMl).toBe(500);
    expect(ritualNote(res)).toBe("Logged 500ml water. Your steps today come from your watch (7,000 so far), so I didn't add to them.");
  });

  it("habits.steps is not written, and a steps-only log writes no habits record", async () => {
    await log_ritual_entry({ userId: U, ritualType: "steps", steps: 3000, date: D });
    expect(holder.fake.data.habits).toBeUndefined();
    await log_ritual_entry({ userId: U, ritualType: "hydration_and_steps", amountMl: 250, steps: 100, date: D });
    for (const w of holder.fake.writes.filter((w: any) => w.collection === "habits")) expect(w.data).not.toHaveProperty("steps");
  });

  it("nonsense step counts change nothing", async () => {
    for (const steps of [-500, 0, NaN, Infinity]) {
      await log_ritual_entry({ userId: U, ritualType: "steps", steps, date: D });
    }
    expect(holder.fake.data.healthActivity).toBeUndefined();
  });
});

describe("Orbit context carries the shared step number", () => {
  it("a habits entry gets steps and stepsSource from healthActivity", () => {
    const merged = mergeStepsIntoHabits(
      [{ id: "h1", date: D, waterMl: 500, steps: 99 }],
      [{ date: D, steps: 6240, source: "watch", updatedAt: 1 }],
    );
    expect(merged).toEqual([{ id: "h1", date: D, waterMl: 500, steps: 6240, stepsSource: "watch" }]);
  });

  it("a stale habits.steps with no stored day is dropped", () => {
    expect(mergeStepsIntoHabits([{ id: "h1", date: D, steps: 99 }], [])).toEqual([{ id: "h1", date: D }]);
  });

  it("a day with steps and no habits entry still appears", () => {
    const merged = mergeStepsIntoHabits([], [{ date: D, steps: 3000, source: "manual", updatedAt: 1 }]);
    expect(merged).toEqual([{ id: `steps_${D}`, name: "Steps", date: D, steps: 3000, stepsSource: "manual" }]);
  });

  it("the serialized context includes steps for the model", () => {
    const out: any = serializeOrbitContext({
      habits: { all: [], today: [{ id: "s", name: "Steps", date: D, steps: 3000, stepsSource: "manual" }] },
    } as any);
    expect(JSON.stringify(out)).toContain('"steps":3000');
    expect(JSON.stringify(out)).toContain('"stepsSource":"manual"');
  });
});

import { formatStepsBlock } from "@/lib/orbit/contextSerializer";
import fs from "node:fs";

describe("Orbit's prompt includes the step count", () => {
  it("lists each day's steps with where they came from, newest first", () => {
    const block = formatStepsBlock([
      { id: "a", date: "2026-12-15", steps: 3000, stepsSource: "manual" },
      { id: "b", date: "2026-12-16", steps: 7500, stepsSource: "watch", waterMl: 500 },
      { id: "c", date: "2026-12-14", waterMl: 250 },
    ]);
    expect(block).toContain("=== STEPS (daily goal 8,000) ===");
    expect(block).toContain("2026-12-16: 7,500 steps (from the user's watch)");
    expect(block).toContain("2026-12-15: 3,000 steps (typed in by the user)");
    expect(block).not.toContain("2026-12-14");
    expect(block.indexOf("2026-12-16")).toBeLessThan(block.indexOf("2026-12-15"));
  });

  it("says plainly when no steps are recorded, and caps the list at 7 days", () => {
    expect(formatStepsBlock([])).toContain("No steps are recorded for this period.");
    const many = Array.from({ length: 12 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, steps: 100 + i, stepsSource: "watch" }));
    expect(formatStepsBlock(many).split("\n").filter((l) => /^\d{4}-/.test(l))).toHaveLength(7);
  });

  it("the Orbit route adds the block when habits were loaded", () => {
    const src = fs.readFileSync("app/api/aria/route.ts", "utf8");
    expect(src).toContain("formatStepsBlock(orbitContext.habits.today)");
    expect(src.indexOf("formatStepsBlock(orbitContext.habits.today)")).toBeLessThan(src.indexOf("const contextBlock = system;"));
  });
});
