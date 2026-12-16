import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeFakeDb } from "./fakeDb";

const holder = vi.hoisted(() => ({ fake: null as any }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: { collection: (name: string) => holder.fake.db.collection(name) },
}));

import {
  readDaySteps, saveWatchSteps, saveManualSteps, addManualSteps, lastWatchSync,
} from "@/lib/health/stepsStore";

const U = "user_1";
const D = "2026-12-16";
const id = `${U}_${D}`;

describe("step store", () => {
  beforeEach(() => { holder.fake = makeFakeDb(); });

  it("readDaySteps returns zero and null source when nothing is stored", async () => {
    expect(await readDaySteps(U, D)).toEqual({ date: D, steps: 0, source: null, updatedAt: null });
  });

  it("saveManualSteps replaces a manual total", async () => {
    await saveManualSteps(U, D, 3000, 1);
    const res = await saveManualSteps(U, D, 5000, 2);
    expect(res).toEqual({ ok: true, day: { date: D, steps: 5000, source: "manual", updatedAt: 2 } });
    expect(holder.fake.data.healthActivity[id]).toEqual({ userId: U, date: D, steps: 5000, source: "manual", updatedAt: 2 });
  });

  it("saveManualSteps refuses a watch day and writes nothing", async () => {
    holder.fake = makeFakeDb({ healthActivity: { [id]: { userId: U, date: D, steps: 7000, source: "watch", updatedAt: 5 } } });
    const res = await saveManualSteps(U, D, 100, 9);
    expect(res).toEqual({ ok: false, code: "WATCH_SOURCE", day: { date: D, steps: 7000, source: "watch", updatedAt: 5 } });
    expect(holder.fake.writes).toHaveLength(0);
  });

  it("saveManualSteps refuses a legacy record with no source", async () => {
    holder.fake = makeFakeDb({ healthActivity: { [id]: { userId: U, date: D, steps: 7000, updatedAt: 5 } } });
    const res = await saveManualSteps(U, D, 100, 9);
    expect(res.ok).toBe(false);
    expect(holder.fake.writes).toHaveLength(0);
  });

  it("addManualSteps adds to a manual day and caps at 200000", async () => {
    await addManualSteps(U, D, 3000, 1);
    const second = await addManualSteps(U, D, 2000, 2);
    expect(second.ok && second.day.steps).toBe(5000);
    await saveManualSteps(U, D, 199000, 3);
    const capped = await addManualSteps(U, D, 5000, 4);
    expect(capped.ok && capped.day.steps).toBe(200000);
  });

  it("addManualSteps refuses a watch day", async () => {
    holder.fake = makeFakeDb({ healthActivity: { [id]: { userId: U, date: D, steps: 7000, source: "watch", updatedAt: 5 } } });
    const res = await addManualSteps(U, D, 1000, 9);
    expect(res.ok).toBe(false);
    expect(holder.fake.data.healthActivity[id].steps).toBe(7000);
  });

  it("saveWatchSteps overwrites a manual day and sets source watch", async () => {
    await saveManualSteps(U, D, 3000, 1);
    await saveWatchSteps(U, D, 6240, 2);
    expect(holder.fake.data.healthActivity[id]).toEqual({ userId: U, date: D, steps: 6240, source: "watch", updatedAt: 2 });
  });

  it("a record owned by another user is never returned", async () => {
    holder.fake = makeFakeDb({ healthActivity: { [id]: { userId: "someone_else", date: D, steps: 7000, source: "watch", updatedAt: 5 } } });
    expect((await readDaySteps(U, D)).steps).toBe(0);
  });

  it("lastWatchSync returns the newest watch day and skips manual days", async () => {
    holder.fake = makeFakeDb({ healthActivity: {
      a: { userId: U, date: "2026-12-14", steps: 4000, source: "watch", updatedAt: 1 },
      b: { userId: U, date: "2026-12-15", steps: 5000, updatedAt: 2 },
      c: { userId: U, date: "2026-12-16", steps: 900, source: "manual", updatedAt: 3 },
      d: { userId: "other", date: "2026-12-17", steps: 1, source: "watch", updatedAt: 4 },
    } });
    expect(await lastWatchSync(U)).toEqual({ date: "2026-12-15", steps: 5000, source: "watch", updatedAt: 2 });
    expect(await lastWatchSync("nobody")).toBeNull();
  });
});
