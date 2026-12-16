import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { makeFakeDb } from "../health/fakeDb";

const holder = vi.hoisted(() => ({ fake: null as any, session: null as any }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: { collection: (name: string) => holder.fake.db.collection(name) },
}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => holder.session) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

import { GET, PUT } from "@/app/api/health/activity/route";
import { POST as ingest } from "@/app/api/health/ingest/route";

const U = "user_1";
const NOW = Date.UTC(2026, 11, 16, 6); // 16 Dec, 11:30 am IST
const get = (qs = "") => GET(new NextRequest(`http://localhost/api/health/activity${qs}`));
const put = (body: unknown) => PUT(new NextRequest("http://localhost/api/health/activity", {
  method: "PUT", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body),
}));

describe("/api/health/activity", () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    holder.fake = makeFakeDb();
    holder.session = { user: { id: U, email: "u@example.com" } };
  });
  afterEach(() => vi.useRealTimers());

  it("GET 401 when signed out", async () => {
    holder.session = null;
    const res = await get();
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  it("GET returns today's steps, goal 8000 and lastSync", async () => {
    holder.fake = makeFakeDb({ healthActivity: {
      [`${U}_2026-12-16`]: { userId: U, date: "2026-12-16", steps: 6240, source: "watch", updatedAt: 5 },
    } });
    const res = await get("?lastSync=1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      date: "2026-12-16", steps: 6240, source: "watch", updatedAt: 5, goal: 8000,
      lastSync: { date: "2026-12-16", steps: 6240 },
    });
  });

  it("GET for an empty day returns zero, null source and null lastSync", async () => {
    const body = await (await get("?date=2026-12-10")).json();
    expect(body).toEqual({ date: "2026-12-10", steps: 0, source: null, updatedAt: null, goal: 8000 });
  });

  it("GET 400 on date=16-12-2026", async () => {
    expect((await get("?date=16-12-2026")).status).toBe(400);
  });

  it("PUT saves a manual value", async () => {
    const res = await put({ date: "2026-12-16", steps: 6240 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ date: "2026-12-16", steps: 6240, source: "manual", updatedAt: NOW, goal: 8000 });
    expect(holder.fake.data.healthActivity[`${U}_2026-12-16`].steps).toBe(6240);
  });

  it("PUT 400 for steps '12.7', -5, 200001, 'abc' and missing", async () => {
    for (const steps of ["12.7", 12.7, -5, 200001, "abc", null, undefined]) {
      const res = await put({ date: "2026-12-16", steps });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Enter a whole number of steps from 0 to 200,000.");
    }
    expect(holder.fake.writes).toHaveLength(0);
  });

  it("PUT 400 for a bad date, a date two days ahead and invalid JSON", async () => {
    expect((await put({ date: "16/12/2026", steps: 10 })).status).toBe(400);
    expect((await put({ date: "2026-12-18", steps: 10 })).status).toBe(400);
    expect((await put({ date: "2026-12-17", steps: 10 })).status).toBe(200);
    expect((await put("{nope")).status).toBe(400);
  });

  it("PUT 409 WATCH_SOURCE with the exact message on a watch day", async () => {
    holder.fake = makeFakeDb({ healthActivity: {
      [`${U}_2026-12-16`]: { userId: U, date: "2026-12-16", steps: 7000, source: "watch", updatedAt: 5 },
    } });
    const res = await put({ date: "2026-12-16", steps: 10 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Today's steps come from your watch.", code: "WATCH_SOURCE" });
    expect(holder.fake.data.healthActivity[`${U}_2026-12-16`].steps).toBe(7000);
  });

  it("PUT 401 when signed out, and never reads userId from the body", async () => {
    await put({ date: "2026-12-16", steps: 10, userId: "victim" });
    expect(Object.keys(holder.fake.data.healthActivity)).toEqual([`${U}_2026-12-16`]);
    expect(holder.fake.data.healthActivity[`${U}_2026-12-16`].userId).toBe(U);
    holder.session = null;
    expect((await put({ date: "2026-12-16", steps: 10 })).status).toBe(401);
  });
});

describe("/api/health/ingest step dates", () => {
  const send = (body: unknown) => ingest(new NextRequest("http://localhost/api/health/ingest", {
    method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  beforeEach(() => {
    vi.useFakeTimers();
    holder.fake = makeFakeDb({ healthTokens: { tok: { userId: U } } });
  });
  afterEach(() => vi.useRealTimers());

  it("steps land on the IST day when no date is sent", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 16, 19, 0)); // 12:30 am IST on the 17th
    await send({ steps: 1200 });
    expect(holder.fake.data.healthActivity[`${U}_2026-12-17`]).toMatchObject({ steps: 1200, source: "watch", userId: U });
  });

  it("a malformed date falls back to today in IST; a timestamp keeps its day", async () => {
    vi.setSystemTime(NOW);
    await send({ steps: 10, date: "16/12/2026" });
    expect(holder.fake.data.healthActivity[`${U}_2026-12-16`].steps).toBe(10);
    await send({ steps: 20, date: "2026-12-10T23:00" });
    expect(holder.fake.data.healthActivity[`${U}_2026-12-10`].steps).toBe(20);
  });

  it("a watch sync overwrites a manual day", async () => {
    vi.setSystemTime(NOW);
    holder.fake.data.healthActivity = { [`${U}_2026-12-16`]: { userId: U, date: "2026-12-16", steps: 50, source: "manual", updatedAt: 1 } };
    await send({ steps: 6240, date: "2026-12-16" });
    expect(holder.fake.data.healthActivity[`${U}_2026-12-16`]).toMatchObject({ steps: 6240, source: "watch" });
  });

  it("weight and workouts also land on the IST day", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 16, 19, 0));
    await send({ bodyWeightKg: 71.4, workouts: [{ type: "running", durationMin: 30 }] });
    const weights = Object.values(holder.fake.data.bodyweight) as any[];
    const workouts = Object.values(holder.fake.data.workouts) as any[];
    expect(weights[0].date).toBe("2026-12-17");
    expect(workouts[0].date).toBe("2026-12-17");
  });
});
