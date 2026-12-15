import { describe, it, expect } from "vitest";
import { AI_LIMITS, decideUsage, usageDay, usageDocId, limitMessage } from "@/lib/ai/usageLimit";

const T0 = Date.UTC(2026, 11, 15, 6, 0, 0); // 11:30 IST

describe("AI usage limits", () => {
  it("allows a first request and counts it", () => {
    const r = decideUsage(undefined, "scan", T0);
    expect(r.allowed).toBe(true);
    expect(r.record?.counts.scan).toBe(1);
    expect(r.record?.day).toBe("2026-12-15");
  });

  it("blocks a burst above the per-minute cap, then allows again after a minute", () => {
    let rec: any;
    for (let i = 0; i < AI_LIMITS.scan.perMinute; i++) { const r = decideUsage(rec, "scan", T0 + i * 1000); expect(r.allowed).toBe(true); rec = r.record; }
    const blocked = decideUsage(rec, "scan", T0 + 5000);
    expect(blocked).toMatchObject({ allowed: false, reason: "minute" });
    expect((blocked as any).retryAfterSeconds).toBeGreaterThan(0);
    expect((blocked as any).retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(blocked.record).toBe(rec); // a blocked call is not counted
    expect(decideUsage(rec, "scan", T0 + 61_000).allowed).toBe(true);
  });

  it("blocks above the daily cap until the next day in India", () => {
    let rec: any;
    for (let i = 0; i < AI_LIMITS.scan.perDay; i++) rec = decideUsage(rec, "scan", T0 + i * 61_000).record;
    const blocked = decideUsage(rec, "scan", T0 + AI_LIMITS.scan.perDay * 61_000);
    expect(blocked).toMatchObject({ allowed: false, reason: "day" });
    // 00:10 IST next day = 18:40 UTC
    expect(decideUsage(rec, "scan", Date.UTC(2026, 11, 15, 18, 40)).allowed).toBe(true);
  });

  it("counts each feature separately", () => {
    let rec: any;
    for (let i = 0; i < AI_LIMITS.scan.perMinute; i++) rec = decideUsage(rec, "scan", T0).record;
    expect(decideUsage(rec, "scan", T0).allowed).toBe(false);
    expect(decideUsage(rec, "orbit", T0).allowed).toBe(true);
  });

  it("uses the India calendar day and a Firestore-safe document id", () => {
    expect(usageDay(Date.UTC(2026, 11, 15, 18, 29))).toBe("2026-12-15");
    expect(usageDay(Date.UTC(2026, 11, 15, 18, 31))).toBe("2026-12-16");
    expect(usageDocId("a/b.c@x")).not.toContain("/");
  });

  it("explains the limit in plain words", () => {
    expect(limitMessage("scan", "day")).toBe("You've used today's 30 meal scans. They reset at midnight.");
    expect(limitMessage("scan", "minute", 42)).toBe("Too many meal scans at once. Try again in 42 seconds.");
  });
});
