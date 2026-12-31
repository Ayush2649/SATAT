import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: { collection: () => ({ doc: () => ({}) }), runTransaction: () => Promise.reject(new Error("offline")) } }));
import { aiLimitGuard, AI_LIMITS } from "@/lib/ai/usageLimit";
import fs from "node:fs";

describe("AI limit guard", () => {
  it("still limits when Firestore is down, with a 429 and Retry-After", async () => {
    const session = { user: { id: "guard-user" } };
    for (let i = 0; i < AI_LIMITS.scan.perMinute; i++) expect(await aiLimitGuard(session, "scan")).toBeNull();
    const res = await aiLimitGuard(session, "scan");
    expect(res?.status).toBe(429);
    expect(Number(res?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await res!.json()).error).toMatch(/^Too many meal scans at once/);
    expect(await aiLimitGuard({ user: { id: "someone-else" } }, "scan")).toBeNull();
  });

  it("is applied on every paid AI route", () => {
    const routes: Record<string, string> = {
      "app/api/analyze-meal/route.ts": "scan", "app/api/aria/route.ts": "orbit",
      "app/api/voice-meal/route.ts": "voice", "app/api/voice-workout/route.ts": "voice", "app/api/orbit/voice/route.ts": "voice",
      "app/api/estimate-meal/route.ts": "estimate", "app/api/diet/barcode/route.ts": "estimate",
      "app/api/summarize-nutrition/route.ts": "summary", "app/api/summarize-workout/route.ts": "summary",
    };
    for (const [file, feature] of Object.entries(routes)) expect(fs.readFileSync(file, "utf8"), file).toContain(`aiLimitGuard(session, "${feature}")`);
  });
});
