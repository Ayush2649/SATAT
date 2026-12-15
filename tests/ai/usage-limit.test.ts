import { describe, it, expect } from "vitest";
import { AI_LIMITS, MONTHLY_LIMITS, decideUsage, userPlan, usageDay, usageMonth, usageDocId, limitMessage } from "@/lib/ai/usageLimit";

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
    for (let i = 0; i < AI_LIMITS.scan.perDay; i++) rec = decideUsage(rec, "scan", T0 + i * 61_000, "pro").record;
    const blocked = decideUsage(rec, "scan", T0 + AI_LIMITS.scan.perDay * 61_000, "pro");
    expect(blocked).toMatchObject({ allowed: false, reason: "day" });
    // 00:10 IST next day = 18:40 UTC
    expect(decideUsage(rec, "scan", Date.UTC(2026, 11, 15, 18, 40), "pro").allowed).toBe(true);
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

  it("gives Free and Pro their own monthly allowance", () => {
    expect(MONTHLY_LIMITS).toEqual({
      free: { scan: 30, orbit: 30, voice: 15, estimate: 20, summary: 4 },
      pro: { scan: 180, orbit: 240, voice: 90, estimate: 120, summary: 40 },
    });
    for (const f of Object.keys(AI_LIMITS) as (keyof typeof AI_LIMITS)[]) {
      expect(MONTHLY_LIMITS.free[f]).toBeLessThan(MONTHLY_LIMITS.pro[f]);
      expect(MONTHLY_LIMITS.pro[f]).toBeLessThan(AI_LIMITS[f].perDay * 30);
    }
  });

  it("blocks above the monthly cap until the 1st of next month in India", () => {
    // A Pro user who already used the month's scans on earlier days
    const rec: any = { day: "2026-12-14", month: "2026-12", counts: {}, monthCounts: { scan: 180 }, windows: {} };
    const blocked = decideUsage(rec, "scan", T0, "pro");
    expect(blocked).toMatchObject({ allowed: false, reason: "month" });
    expect(blocked.record).toBe(rec);
    // 1 Jan 00:00 IST = 31 Dec 18:30 UTC
    expect((blocked as any).retryAfterSeconds).toBe((Date.UTC(2026, 11, 31, 18, 30) - T0) / 1000);
    expect(decideUsage(rec, "scan", Date.UTC(2026, 11, 31, 18, 31), "pro").allowed).toBe(true);
    expect(decideUsage(rec, "orbit", T0, "pro").allowed).toBe(true);
  });

  it("stops a Free user at the Free allowance and lets a Pro user carry on", () => {
    const rec: any = { day: "2026-12-14", month: "2026-12", counts: {}, monthCounts: { scan: 30, summary: 4 }, windows: {} };
    expect(decideUsage(rec, "scan", T0, "free")).toMatchObject({ allowed: false, reason: "month" });
    expect(decideUsage(rec, "summary", T0, "free")).toMatchObject({ allowed: false, reason: "month" });
    expect(decideUsage(rec, "scan", T0, "pro").allowed).toBe(true);
  });

  it("treats everyone as Free unless listed in AI_PRO_USERS", () => {
    expect(decideUsage({ day: "2026-12-14", month: "2026-12", counts: {}, monthCounts: { scan: 30 }, windows: {} } as any, "scan", T0))
      .toMatchObject({ allowed: false, reason: "month" });
    const env = { AI_PRO_USERS: " owner@example.com , 1234 " };
    expect(userPlan({ user: { id: "999", email: "someone@example.com" } }, env)).toBe("free");
    expect(userPlan({ user: { id: "1234", email: "x@example.com" } }, env)).toBe("pro");
    expect(userPlan({ user: { id: "555", email: "Owner@Example.com" } }, env)).toBe("pro");
    expect(userPlan({ user: { id: "1234" } }, {})).toBe("free");
    expect(userPlan(null, env)).toBe("free");
  });

  it("keeps the monthly count across days and restarts it in a new month", () => {
    let rec: any = decideUsage(undefined, "scan", T0).record;
    rec = decideUsage(rec, "scan", T0 + 86_400_000).record; // next day
    expect(rec.counts.scan).toBe(1);
    expect(rec.monthCounts.scan).toBe(2);
    expect(rec.month).toBe("2026-12");
    const jan: any = decideUsage(rec, "scan", Date.UTC(2027, 0, 2, 6)).record;
    expect(jan.month).toBe("2027-01");
    expect(jan.monthCounts.scan).toBe(1);
  });

  it("treats old records without a month as a fresh month", () => {
    const old: any = { day: "2026-12-15", counts: { scan: 3 }, windows: {} };
    const r = decideUsage(old, "scan", T0);
    expect(r.allowed).toBe(true);
    expect((r.record as any).monthCounts.scan).toBe(1);
    expect(r.record?.counts.scan).toBe(4);
  });

  it("uses the India calendar month", () => {
    expect(usageMonth(Date.UTC(2026, 11, 31, 18, 29))).toBe("2026-12");
    expect(usageMonth(Date.UTC(2026, 11, 31, 18, 31))).toBe("2027-01");
  });

  it("says when the monthly allowance comes back", () => {
    expect(limitMessage("scan", "month", 0, T0, "pro")).toBe("You've used this month's 180 meal scans. They reset on 1 January.");
    expect(limitMessage("scan", "month", 0, T0, "free")).toBe("You've used this month's 30 free meal scans. They reset on 1 January.");
  });
});
