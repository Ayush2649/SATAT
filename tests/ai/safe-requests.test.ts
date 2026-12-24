import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** AI routes refuse oversized or odd text before using an allowance, and never show internal errors. */
const SECRET_DETAIL = "GROQ_API_KEY env var is not set at /var/task/lib/ai/groq.ts";
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "u1", name: "Test" } }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: { collection: () => { throw new Error(SECRET_DETAIL); } } }));
const guard = vi.hoisted(() => vi.fn(async () => null));
const ai = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/usageLimit", () => ({ aiLimitGuard: guard }));
vi.mock("@/lib/ai/groq", () => ({ callText: ai, callJsonStrict: ai, callTextWithFallback: ai, callJsonWithFallback: ai, groqForAudio: () => { throw new Error(SECRET_DETAIL); } }));
vi.mock("@/lib/ai/nutrition-calculator", () => ({ estimateMealMacros: ai }));

import { POST as estimate } from "@/app/api/estimate-meal/route";
import { POST as workout } from "@/app/api/summarize-workout/route";
import { POST as nutrition } from "@/app/api/summarize-nutrition/route";
import { POST as scan } from "@/app/api/analyze-meal/route";
import { POST as barcode } from "@/app/api/diet/barcode/route";
import { POST as voiceMeal } from "@/app/api/voice-meal/route";
import { POST as orbit } from "@/app/api/aria/route";

const send = (route: (r: NextRequest) => Promise<Response>, body: unknown) =>
  route(new NextRequest("http://localhost/api/x", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const set = { reps: 10, weight: 100, unit: "kg" };
const session = (over = {}) => ({ exercises: [{ name: "Squat", sets: [set, set] }], cardioLogs: [], durationMinutes: 45, bodyWeightKg: 70, progress: [], ...over });
const day = (over = {}) => ({ meals: [{ name: "Dal", macros: { calories: 200, proteinG: 10, carbsG: 30, fatG: 5 } }], goals: null, totals: { calories: 200, proteinG: 10, carbsG: 30, fatG: 5 }, ...over });
const huge = "x".repeat(30_000);

describe("AI routes", () => {
  beforeEach(() => { guard.mockClear(); ai.mockReset(); ai.mockRejectedValue(new Error(SECRET_DETAIL)); vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });

  it("refuse text that is far too long, without using an allowance or the AI", async () => {
    const tries: [string, (r: NextRequest) => Promise<Response>, unknown][] = [
      ["dish", estimate, { dishName: "mystery " + huge }],
      ["workout name", workout, session({ exercises: [{ name: huge, sets: [set] }] })],
      ["workout sets", workout, session({ exercises: [{ name: "Squat", sets: Array(5000).fill(set) }] })],
      ["meals", nutrition, day({ meals: [{ name: huge, macros: day().totals }] })],
      ["product search", barcode, { query: huge }],
    ];
    for (const [name, route, body] of tries) expect((await send(route, body)).status, name).toBe(413);
    expect(guard).not.toHaveBeenCalled();
    expect(ai).not.toHaveBeenCalled();
  });

  it("answer 400 to the wrong kind of data instead of crashing", async () => {
    const tries: [(r: NextRequest) => Promise<Response>, unknown][] = [
      [estimate, "not json"], [estimate, { dishName: 5 }], [workout, "not json"], [workout, null], [workout, session({ exercises: [{ name: "Squat" }] })],
      [workout, session({ cardioLogs: [{}] })], [workout, session({ durationMinutes: huge })], [nutrition, { meals: 5 }], [nutrition, "not json"], [scan, "not json"], [barcode, "not json"],
    ];
    for (const [route, body] of tries) expect((await send(route, body)).status, JSON.stringify(body)).toBe(400);
    expect(guard).not.toHaveBeenCalled();
  });

  it("a long but real workout and a long meal description still go through", async () => {
    ai.mockResolvedValue({ data: "Good work. High intensity." });
    const long = session({ exercises: Array.from({ length: 20 }, (_, i) => ({ name: `Incline dumbbell press ${i}`, sets: Array(8).fill(set) })), progress: Array(20).fill("Bench: 100 kg x 12 to 100 kg x 15 ".repeat(4)) });
    expect((await send(workout, long)).status).toBe(200);
    expect((await send(nutrition, day())).status).toBe(200);
    ai.mockResolvedValue({ calories: 400, proteinG: 20, carbsG: 40, fatG: 18, fiberG: 3, calorieRange: { low: 350, high: 450 } });
    expect((await send(estimate, { dishName: "mystery thing, ".repeat(25) })).status).toBe(200);
  });

  it("never show internal details when something breaks", async () => {
    const audio = new FormData();
    audio.append("audio", new File(["sound"], "a.webm", { type: "audio/webm" }));
    const replies = {
      estimate: await send(estimate, { dishName: "grandma's special mystery curry" }),
      workout: await send(workout, session()),
      nutrition: await send(nutrition, day()),
      scan: await send(scan, { imageBase64: "bm90IGEgcGhvdG8=", mimeType: "image/jpeg" }),
      voiceMeal: await voiceMeal(new NextRequest("http://localhost/api/voice-meal", { method: "POST", body: audio })),
      orbit: await send(orbit, { message: "how did my training go this week compared with last week?" }),
    };
    for (const [name, res] of Object.entries(replies)) {
      const text = await res.text();
      expect(text, name).not.toMatch(/GROQ|API_KEY|\/var\/task|env var/);
      if (res.status >= 500) expect(JSON.parse(text).error, name).toMatch(/[A-Z].+/);
    }
  });
});
