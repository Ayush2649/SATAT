import { describe, it, expect } from "vitest";
import { MONTHLY_LIMITS } from "@/lib/ai/planLimits";
import { MONTHLY_LIMITS as ENFORCED } from "@/lib/ai/usageLimit";
import { PRO_MONTHLY_INR, PRO_YEARLY_INR, PRICING_PLANS, COMPARISON, PRICING_FAQ } from "@/lib/pricing";

const plan = (id: string) => PRICING_PLANS.find(p => p.id === id)!;

describe("pricing data", () => {
  it("prices Pro at ₹59 a month and ₹590 a year, so '2 months free' is true", () => {
    expect(PRO_MONTHLY_INR).toBe(59);
    expect(PRO_YEARLY_INR).toBe(590);
    expect(PRO_YEARLY_INR).toBe(PRO_MONTHLY_INR * 10);
    expect(PRICING_PLANS.map(p => p.id)).toEqual(["free", "pro-yearly", "pro"]);
    expect(plan("free").price).toBe("₹0");
    expect(plan("pro").price).toBe("₹59");
    const yearly = plan("pro-yearly");
    expect(yearly.price).toBe("₹590");
    expect(yearly.note).toContain("₹49");
    expect(yearly.strikePrice).toBe("₹708");
    expect(yearly.badge).toBe("Best value");
    expect(yearly.featured).toBe(true);
    expect(yearly.note).toContain("2 months free");
    expect(plan("pro").name).toBe("Pro Monthly");
    expect(plan("pro").badge).toBeUndefined();
    expect(plan("pro").featured).toBeFalsy();
    expect(PRICING_PLANS.filter(p => p.featured)).toHaveLength(1);
  });

  it("the comparison columns follow the card order", () => {
    const price = COMPARISON.find(g => g.group === "Price")!.rows[0].values;
    expect(price).toEqual(["₹0", "₹590 a year", "₹59 a month"]);
  });

  it("the page and the server use the same limits", () => {
    expect(ENFORCED).toBe(MONTHLY_LIMITS);
  });

  it("the AI rows show exactly the Free and Pro monthly limits", () => {
    const ai = COMPARISON.find(g => g.group === "AI each month")!;
    expect(ai.rows.map(r => r.feature)).toEqual(["scan", "orbit", "voice", "estimate", "summary"]);
    for (const row of ai.rows) {
      const f = row.feature as keyof typeof MONTHLY_LIMITS.free;
      expect(row.values).toEqual([String(MONTHLY_LIMITS.free[f]), String(MONTHLY_LIMITS.pro[f]), String(MONTHLY_LIMITS.pro[f])]);
    }
    const logging = COMPARISON.find(g => g.group === "Logging")!;
    for (const row of logging.rows) expect(row.values).toEqual(["Unlimited", "Unlimited", "Unlimited"]);
  });

  it("uses no fake urgency", () => {
    const copy = JSON.stringify({ PRICING_PLANS, COMPARISON, PRICING_FAQ });
    expect(copy).not.toMatch(/offer ends|hurry|limited time|only today/i);
    expect(PRICING_FAQ.length).toBeGreaterThanOrEqual(3);
  });
});
