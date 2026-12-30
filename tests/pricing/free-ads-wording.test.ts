import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { PRICING_PLANS, COMPARISON, PRICING_FAQ } from "@/lib/pricing";
import { PRIVACY_SECTIONS, LEGAL_UPDATED } from "@/lib/legal";

const read = (p: string) => fs.readFileSync(p, "utf8");
const privacy = JSON.stringify(PRIVACY_SECTIONS);

/** No ads run yet. Change this wording in the same release that turns them on, not before. */
describe("nobody sees ads today, and the wording says so", () => {
  it("the plan cards don't mention ads", () => {
    expect(JSON.stringify(PRICING_PLANS)).not.toMatch(/\bads?\b/i);
  });

  it("the comparison shows no ads on any plan", () => {
    const rows = COMPARISON.flatMap(g => g.rows);
    expect(rows.find(r => r.label === "Ads")!.values).toEqual(["None", "None", "None"]);
    expect(rows.find(r => r.label === "Your data is never sold")!.values).toEqual(["yes", "yes", "yes"]);
  });

  it("the FAQ says there are none, and what happens if that changes", () => {
    const faq = PRICING_FAQ.find(f => /ads/i.test(f.q))!;
    expect(faq.q).toBe("Does SATAT have ads?");
    expect(faq.a).toMatch(/^No, not on any plan/);
    expect(faq.a).toMatch(/may add/);
    expect(faq.a).toMatch(/not be personalised/);
    expect(faq.a).not.toMatch(/after you finish a workout/);
  });

  it("the Privacy Policy says no ads today and keeps its promises for later", () => {
    expect(privacy).toMatch(/SATAT has no ads today/);
    expect(privacy).not.toMatch(/Free accounts see|AdSense/);
    expect(privacy).toMatch(/update this policy before/);
    expect(privacy).toMatch(/not be personalised/);
    expect(privacy).toMatch(/never share what you log/);
    expect(privacy).toMatch(/We don't sell your data/);
    expect(LEGAL_UPDATED).toBe("30 December 2026");
  });

  it("no page sells Pro as a way to remove ads", () => {
    expect(read("components/landing/AboutSatat.tsx")).not.toMatch(/removes the ads/);
    expect(read("components/pricing/PlayPlans.tsx")).not.toMatch(/no ads/);
  });
});
