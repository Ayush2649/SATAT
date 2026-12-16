import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: { collection: () => ({ doc: () => ({}) }), runTransaction: () => Promise.reject(new Error("offline")) } }));
import { aiLimitGuard, userPlan, MONTHLY_LIMITS, decideUsage, type UsageRecord } from "@/lib/ai/usageLimit";
import { buildPlanSummary, resetDateLabel } from "@/lib/ai/planSummary";
import { upgradeOffer } from "@/lib/ai/limitPrompt";

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
// 16 Dec 2026, 10:00 India time
const NOW = Date.UTC(2026, 11, 16, 4, 30);

describe("every account starts on Free", () => {
  it("is Free with no setup at all", () => {
    expect(userPlan({ user: { id: "new-user", email: "new@example.com" } }, {})).toBe("free");
    expect(userPlan(null, { AI_PRO_USERS: "someone@example.com" })).toBe("free");
  });
  it("only accounts the owner lists become Pro", () => {
    const env = { AI_PRO_USERS: "owner@example.com" };
    expect(userPlan({ user: { id: "u1", email: "Owner@Example.com" } }, env)).toBe("pro");
    expect(userPlan({ user: { id: "u2", email: "other@example.com" } }, env)).toBe("free");
  });
});

describe("plan summary for Settings", () => {
  it("a brand-new account shows the full Free allowance, nothing used", () => {
    const s = buildPlanSummary(undefined, "free", NOW);
    expect(s.planName).toBe("Free");
    expect(s.features.map(f => f.feature)).toEqual(["scan", "orbit", "voice", "estimate", "summary"]);
    for (const f of s.features) { expect(f.used).toBe(0); expect(f.limit).toBe(MONTHLY_LIMITS.free[f.feature]); expect(f.left).toBe(f.limit); }
  });
  it("shows this month's counts and what is left", () => {
    const s = buildPlanSummary({ month: "2026-12", monthCounts: { scan: 12, orbit: 30 } }, "free", NOW);
    expect(s.features[0]).toMatchObject({ feature: "scan", used: 12, limit: 30, left: 18 });
    expect(s.features[1]).toMatchObject({ feature: "orbit", used: 30, left: 0 });
  });
  it("ignores last month's counts", () => {
    const s = buildPlanSummary({ month: "2026-11", monthCounts: { scan: 30 } }, "free", NOW);
    expect(s.features[0].used).toBe(0);
  });
  it("never shows more used than the limit, or nonsense values", () => {
    const s = buildPlanSummary({ month: "2026-12", monthCounts: { scan: 999, voice: -4, orbit: Number.NaN } }, "free", NOW);
    expect(s.features.find(f => f.feature === "scan")).toMatchObject({ used: 30, left: 0 });
    expect(s.features.find(f => f.feature === "voice")!.used).toBe(0);
    expect(s.features.find(f => f.feature === "orbit")!.used).toBe(0);
  });
  it("Pro shows the Pro allowance", () => {
    const s = buildPlanSummary({ month: "2026-12", monthCounts: { scan: 40 } }, "pro", NOW);
    expect(s.planName).toBe("Pro");
    expect(s.features[0]).toMatchObject({ used: 40, limit: 180 });
  });
  it("names the reset day, across a year end and by India time", () => {
    expect(resetDateLabel(NOW)).toBe("1 January");
    // 31 Jan, 23:00 UTC is already 1 Feb in India
    expect(resetDateLabel(Date.UTC(2026, 0, 31, 23, 0))).toBe("1 March");
  });
});

describe("upgrade offer", () => {
  it("the server marks a Free account that used its month, and only that", async () => {
    const full: UsageRecord = { day: "2026-12-16", counts: {}, month: "2026-12", monthCounts: { summary: MONTHLY_LIMITS.free.summary }, windows: {} };
    expect(decideUsage(full, "summary", NOW, "free")).toMatchObject({ allowed: false, reason: "month" });
    expect(decideUsage(full, "summary", NOW, "pro").allowed).toBe(true);
    const guard = read("lib/ai/usageLimit.ts");
    expect(guard).toContain('upgrade: plan === "free" && decision.reason === "month"');
  });
  it("a burst limit is not an upgrade moment", async () => {
    const session = { user: { id: "burst-user" } };
    let res = await aiLimitGuard(session, "scan");
    while (res === null) res = await aiLimitGuard(session, "scan");
    const body = await res.json();
    expect(body).toMatchObject({ code: "AI_LIMIT", reason: "minute", plan: "free", feature: "scan", upgrade: false });
    expect(upgradeOffer(body)).toBeNull();
  });
  it("turns a month limit into an offer with both allowances", () => {
    expect(upgradeOffer({ code: "AI_LIMIT", upgrade: true, feature: "scan", error: "You've used this month's 30 free meal scans." }))
      .toEqual({ feature: "scan", label: "meal scans", freeLimit: 30, proLimit: 180, message: "You've used this month's 30 free meal scans." });
  });
  it("ignores anything that is not a clear offer", () => {
    for (const body of [null, undefined, "text", {}, { code: "AI_LIMIT" }, { code: "OTHER", upgrade: true, feature: "scan" },
      { code: "AI_LIMIT", upgrade: "true", feature: "scan" }, { code: "AI_LIMIT", upgrade: true, feature: "toString" }, { code: "AI_LIMIT", upgrade: true }]) {
      expect(upgradeOffer(body), JSON.stringify(body)).toBeNull();
    }
  });
});

describe("wiring", () => {
  it("every AI request in the app reports a limit", () => {
    const sites: Record<string, number> = {
      "components/diet/AddMealModal.tsx": 1, "components/diet/DietPage.tsx": 1, "components/diet/MealScannerModal.tsx": 1,
      "components/diet/VoiceMealModal.tsx": 1, "components/orbit/OrbitView.tsx": 2, "components/workout/VoiceLogModal.tsx": 1,
    };
    for (const [file, n] of Object.entries(sites)) {
      const src = read(file);
      expect(src.split("notifyAiLimit(res);").length - 1, file).toBe(n);
      expect(src, file).toContain('import { notifyAiLimit } from "@/lib/ai/limitPrompt";');
    }
  });
  it("the automatic workout review reports a limit inside the summary card, without a pop-up", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).not.toContain("notifyAiLimit");
    expect(src).toContain("setReviewNote({ sessionId: session.id, text: limit.error, upgrade: Boolean(limit.upgrade) });");
    expect(src).toContain('<a href="/pricing"');
  });
  it("the prompt is mounted in the dashboard and Settings shows the plan from the server", () => {
    expect(read("app/dashboard/layout.tsx")).toContain("<UpgradePrompt />");
    const settings = read("app/dashboard/settings/page.tsx");
    expect(settings).toContain("const planSummary = await getPlanSummary(session);");
    expect(settings).toContain("<PlanSettings summary={planSummary} access={planSummary.access} />");
  });
  it("the plan is never taken from the browser", () => {
    const server = read("lib/ai/planSummaryServer.ts");
    expect(server).toContain('const plan = userPlan(session) === "pro" || access?.plan === "pro" ? "pro" : "free";');
    expect(server).toContain("access = await getProStatus(key, now);");
    expect(read("components/settings/PlanSettings.tsx")).not.toContain('"use client"');
  });
});
