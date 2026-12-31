import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import webpush from "web-push";

const m = vi.hoisted(() => ({ store: {} as Record<string, Record<string, any>>, failReads: "" }));
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification: vi.fn() } }));
vi.mock("@/lib/firebaseAdmin", () => {
  const ref = (col: string, id: string) => ({
    get: async () => ({ id, exists: !!m.store[col]?.[id], data: () => m.store[col]?.[id] }),
    set: async (data: any, opts?: { merge?: boolean }) => { (m.store[col] ??= {})[id] = opts?.merge ? { ...m.store[col][id], ...data } : data; },
    delete: async () => { delete m.store[col]?.[id]; },
  });
  const query = (col: string, tests: ((d: any) => boolean)[]): any => ({
    where: (f: string, op: string, v: any) => query(col, [...tests, (d) => (op === "<=" ? d[f] !== undefined && d[f] <= v : d[f] === v)]),
    limit: () => query(col, tests),
    doc: (id: string) => ref(col, id),
    get: async () => {
      if (m.failReads === col) throw new Error("down");
      return { docs: Object.entries(m.store[col] ?? {}).filter(([, d]) => tests.every((t) => t(d))).map(([id, d]) => ({ id, data: () => d })) };
    },
  });
  return {
    adminDb: {
      collection: (col: string) => query(col, []),
      runTransaction: async (work: any) => work({ get: (r: any) => r.get(), set: (r: any, d: any) => r.set(d) }),
    },
  };
});

import { GET } from "@/app/api/push/cron/route";
import { toDoc } from "@/lib/orbit/memoryStore";
import { momentIn, readPromises } from "@/lib/orbit/promises";

const TZ = "Asia/Kolkata";
const at = (time: string, day = "2026-12-31") => momentIn(day, time, TZ);
const sub = (userId: string, n = 1) => ({ userId, subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${userId}-${n}`, keys: { p256dh: "k", auth: "a" } } });
const plan = (said = "I'll train at 7", id = "p1") => ({ id, ...readPromises(said, [], at("10:00"), TZ).add[0] });
const record = (...promises: ReturnType<typeof plan>[]) => toDoc({ items: [{ id: "k", text: "Left knee hurts", savedAt: 1 }], promises }, 1);
const run = async (time: string, day?: string) => {
  vi.setSystemTime(at(time, day));
  return (await GET(new NextRequest("http://localhost/api/push/cron", { headers: { authorization: "Bearer s3cret" } }))).json();
};
const asked = () => vi.mocked(webpush.sendNotification).mock.calls.map((c) => JSON.parse(c[1] as string)).filter((b) => b.tag.startsWith("orbit-follow-up"));

describe("the reminder job asks how a plan went", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(webpush.sendNotification).mockResolvedValue({ statusCode: 201 } as any);
    vi.useFakeTimers({ toFake: ["Date"] });
    Object.assign(process.env, { CRON_SECRET: "s3cret", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.failReads = "";
    m.store = {
      push_subscriptions: { a1: sub("a", 1), a2: sub("a", 2), b1: sub("b") },
      notificationPrefs: Object.fromEntries(["a", "b"].map((u) => [u, { timezone: TZ, breakfastTime: "01:00", lunchTime: "01:00", dinnerTime: "01:00", workoutTime: "01:00", taskReminderTime: "01:00" }])),
      orbitMemory: { a: record(plan()) },
    };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("waits until eight, asks once on each of that person's devices, and opens Orbit", async () => {
    await run("19:59");
    expect(asked()).toHaveLength(0);
    expect((await run("20:00")).asked).toBe(2);
    expect(asked()[0]).toMatchObject({ title: "Orbit", body: "You said you’d train at 7 PM. How did it go?", url: "/dashboard/orbit" });
    await run("20:01");
    await run("20:05");
    expect(asked()).toHaveLength(2);
    // The plan itself stays, so Orbit can still ask inside the app, and nothing it remembers is lost.
    expect(m.store.orbitMemory.a.promises).toHaveLength(1);
    expect(m.store.orbitMemory.a.items).toHaveLength(1);
    expect(m.store.orbitMemory.a.nextAskAt).toBeUndefined();
  });

  it("praises when the workout was logged, and still asks when the log can't be read", async () => {
    m.store.workouts = { w: { userId: "a", date: "2026-12-31", status: "completed", createdAt: at("19:45") } };
    await run("20:00");
    expect(asked()[0]).toMatchObject({ title: "You did it", url: "/dashboard" });
    vi.clearAllMocks();
    m.store.orbitMemory.a = record(plan());
    m.failReads = "workouts";
    await run("20:00");
    expect(asked()[0].body).toContain("How did it go?");
  });

  it("never counts someone else's workout", async () => {
    m.store.workouts = { w: { userId: "b", date: "2026-12-31", status: "completed", createdAt: at("19:45") } };
    await run("20:00");
    expect(asked()[0].title).toBe("Orbit");
  });

  it("stays quiet when the job was down for hours, and keeps the next plan", async () => {
    m.store.orbitMemory.a = record(plan(), plan("I'll run tomorrow at 6 pm", "p2"));
    await run("09:00", "2027-01-01");
    expect(asked()).toHaveLength(0);
    expect(m.store.orbitMemory.a.nextAskAt).toBe(at("19:00", "2027-01-01"));
  });

  it("does not stop the ordinary reminders when it fails, and one person's bad record stops nobody", async () => {
    m.store.notificationPrefs.b.lunchTime = "20:00";
    m.failReads = "orbitMemory";
    expect(await run("20:00")).toMatchObject({ ok: true, sent: 1, asked: 0 });
    vi.clearAllMocks();
    m.failReads = "";
    m.store.orbitMemory = { c: { nextAskAt: 1, promises: "broken" }, a: record(plan()) };
    expect((await run("20:00")).asked).toBe(2);
  });

  it("removes a device that is gone and still reaches the other", async () => {
    vi.mocked(webpush.sendNotification).mockRejectedValueOnce({ statusCode: 410 });
    expect(await run("20:00")).toMatchObject({ removed: 1, asked: 1 });
    expect(Object.keys(m.store.push_subscriptions)).toHaveLength(2);
  });
});
