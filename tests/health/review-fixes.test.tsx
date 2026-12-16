import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import fs from "node:fs";
import { makeFakeDb } from "./fakeDb";
(globalThis as any).React = React;

const holder = vi.hoisted(() => ({ fake: null as any, session: null as any }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: { collection: (name: string) => holder.fake.db.collection(name) },
}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => holder.session) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { POST as ingest } from "@/app/api/health/ingest/route";
import { GET } from "@/app/api/health/activity/route";
import { saveWatchSteps } from "@/lib/health/stepsStore";
import { forcedReply } from "@/lib/orbit/mutationEngine";
import { renderToStaticMarkup } from "react-dom/server";
import { StepsCardView, fetchDaySteps } from "@/components/dashboard/StepsCard";

const U = "user_1";
const D = "2026-12-16";
const id = `${U}_${D}`;
const NOW = Date.UTC(2026, 11, 16, 6);
const send = (body: unknown) => ingest(new NextRequest("http://localhost/api/health/ingest", {
  method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify(body),
}));
const seed = (row: Record<string, unknown>) => makeFakeDb({
  healthTokens: { tok: { userId: U } },
  healthActivity: { [id]: { userId: U, date: D, updatedAt: 1, ...row } },
});

describe("a watch sync can't wipe a day", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); holder.fake = makeFakeDb({ healthTokens: { tok: { userId: U } } }); });
  afterEach(() => vi.useRealTimers());

  it("a zero from the watch does not replace an earlier watch value", async () => {
    holder.fake = seed({ steps: 6240, source: "watch" });
    const res = await (await send({ date: D, steps: 0 })).json();
    expect(res.steps).toBe(0);
    expect(holder.fake.data.healthActivity[id].steps).toBe(6240);
  });

  it("a zero from the watch does not replace or lock a typed value", async () => {
    holder.fake = seed({ steps: 3000, source: "manual" });
    await send({ date: D, steps: 0 });
    expect(holder.fake.data.healthActivity[id]).toMatchObject({ steps: 3000, source: "manual" });
  });

  it("a lower watch value does not replace a higher watch value for the same day", async () => {
    holder.fake = seed({ steps: 6240, source: "watch" });
    await send({ date: D, steps: 4000 });
    expect(holder.fake.data.healthActivity[id].steps).toBe(6240);
    await send({ date: D, steps: 7000 });
    expect(holder.fake.data.healthActivity[id].steps).toBe(7000);
  });

  it("a positive watch value still replaces a typed value, even a higher one", async () => {
    holder.fake = seed({ steps: 9000, source: "manual" });
    await send({ date: D, steps: 6240 });
    expect(holder.fake.data.healthActivity[id]).toMatchObject({ steps: 6240, source: "watch" });
  });

  it("a zero on an empty day is stored (the watch really saw nothing yet)", async () => {
    expect(await saveWatchSteps(U, D, 0, 5)).toBe(true);
    expect(holder.fake.data.healthActivity[id]).toMatchObject({ steps: 0, source: "watch" });
  });

  it("empty, boolean and list values are not treated as zero steps", async () => {
    holder.fake = seed({ steps: 6240, source: "watch" });
    for (const steps of ["", " ", false, true, [], {}]) {
      const res = await (await send({ date: D, steps })).json();
      expect(res.steps).toBe(0);
    }
    expect(holder.fake.data.healthActivity[id].steps).toBe(6240);
    expect((await (await send({ date: D, steps: "7000.4" })).json()).steps).toBe(1);
    expect(holder.fake.data.healthActivity[id].steps).toBe(7000);
  });

  it("a date far in the future is stored on today instead", async () => {
    await send({ date: "2569-12-16", steps: 500 });
    expect(Object.keys(holder.fake.data.healthActivity)).toEqual([id]);
  });
});

describe("Home does not scan the whole step history", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); holder.session = { user: { id: U } }; });
  afterEach(() => vi.useRealTimers());

  it("GET reads one document unless lastSync is asked for", async () => {
    holder.fake = seed({ steps: 6240, source: "watch" });
    const spy = vi.spyOn(holder.fake.db, "collection");
    const plain = await (await GET(new NextRequest(`http://localhost/api/health/activity?date=${D}`))).json();
    expect(plain).not.toHaveProperty("lastSync");
    expect(plain.steps).toBe(6240);
    const withLast = await (await GET(new NextRequest("http://localhost/api/health/activity?lastSync=1"))).json();
    expect(withLast.lastSync).toEqual({ date: D, steps: 6240 });
    expect(spy).toHaveBeenCalled();
  });

  it("two cards asking for the same day share one request", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ steps: 10, source: "manual", updatedAt: 1, goal: 8000 }), { status: 200 })) as any;
    const [a, b] = await Promise.all([fetchDaySteps(D, f), fetchDaySteps(D, f)]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ status: "ready", steps: 10 });
    await fetchDaySteps(D, f);
    expect(f).toHaveBeenCalledTimes(2); // a later load asks again
  });

  it("a failed, signed-out or malformed read becomes the error state, never zero", async () => {
    const res = (status: number, body: string) => vi.fn(async () => new Response(body, { status })) as any;
    expect(await fetchDaySteps("2026-12-01", res(401, '{"error":"Unauthorized"}'))).toEqual({ status: "error" });
    expect(await fetchDaySteps("2026-12-02", res(500, "oops"))).toEqual({ status: "error" });
    expect(await fetchDaySteps("2026-12-03", res(200, "not json"))).toEqual({ status: "error" });
    expect(await fetchDaySteps("2026-12-04", res(200, "{}"))).toEqual({ status: "error" });
    const boom = vi.fn(async () => { throw new Error("offline"); }) as any;
    expect(await fetchDaySteps("2026-12-05", boom)).toEqual({ status: "error" });
  });

  it("the card refreshes when Orbit or another card changes data", () => {
    const src = fs.readFileSync("components/dashboard/StepsCard.tsx", "utf8");
    expect(src).toContain("satat:data-refresh");
    expect(src).toContain("satat:steps-updated");
    expect(src).toContain("data-autofocus");
  });
});

describe("a day that hasn't happened", () => {
  it("offers no way to add steps", () => {
    const html = renderToStaticMarkup(
      <StepsCardView state={{ status: "ready", steps: 0, source: null, updatedAt: null, goal: 8000 }} isToday={false} isFuture onAdd={() => {}} onRetry={() => {}} />,
    );
    expect(html).toContain("This day hasn&#x27;t happened yet.");
    expect(html).not.toContain("Add steps");
    expect(html).not.toContain("Connect a watch");
  });
});

describe("Orbit's visible reply on a watch day", () => {
  const watchNote = "Your steps today come from your watch (7,000 so far), so I didn't add to them.";
  it("forcedReply returns the watch sentence when steps were not added", () => {
    expect(forcedReply([
      { actionExecuted: { type: "LOG_RITUAL", status: "success", details: { stepsFromWatch: true } }, executedNote: watchNote },
    ])).toBe(watchNote);
  });
  it("forcedReply is null for ordinary results", () => {
    expect(forcedReply([
      { actionExecuted: { type: "LOG_RITUAL", status: "success", details: { stepsFromWatch: false } }, executedNote: "Logged 3,000 steps (Total: 3,000)." },
      { actionExecuted: { type: "LOG_MEAL", status: "success", details: {} }, executedNote: "Logged meal." },
    ])).toBeNull();
    expect(forcedReply([])).toBeNull();
  });
  it("the Orbit route applies it after the model's reply is read", () => {
    const src = fs.readFileSync("app/api/aria/route.ts", "utf8");
    const parseAt = src.indexOf("// Check if model emitted JSON format");
    const forceAt = src.indexOf("forcedReply(mutationResults)");
    expect(parseAt).toBeGreaterThan(0);
    expect(forceAt).toBeGreaterThan(parseAt);
    expect(src.indexOf("message: responseMessage", forceAt)).toBeGreaterThan(forceAt);
  });
});
