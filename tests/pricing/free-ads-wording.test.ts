import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { PRICING_PLANS, COMPARISON, PRICING_FAQ } from "@/lib/pricing";
import { PRIVACY_SECTIONS, LEGAL_UPDATED } from "@/lib/legal";

const read = (p: string) => fs.readFileSync(p, "utf8");
const privacy = JSON.stringify(PRIVACY_SECTIONS);

describe("Free has a few non-personalised ads, Pro has none", () => {
  it("the Free card says so", () => {
    expect(PRICING_PLANS.find(p => p.id === "free")!.note).toMatch(/a few ads/i);
  });

  it("the comparison has an Ads row in card order, and no 'No ads' promise left", () => {
    const rows = COMPARISON.flatMap(g => g.rows);
    expect(rows.find(r => r.label === "Ads")!.values).toEqual(["A few, not personalised", "None", "None"]);
    expect(JSON.stringify(COMPARISON)).not.toMatch(/No ads or trackers/);
    expect(rows.find(r => r.label === "Your data is never sold")!.values).toEqual(["yes", "yes", "yes"]);
  });

  it("the FAQ explains why, and that ads never interrupt logging", () => {
    const faq = PRICING_FAQ.find(f => /ads/i.test(f.q))!;
    expect(faq.a).toMatch(/not personalised/);
    expect(faq.a).toMatch(/never while you're logging/);
    expect(faq.a).toMatch(/Pro has no ads/);
  });

  it("the Privacy Policy names Google, promises no personalised ads and no sharing of logs", () => {
    expect(privacy).not.toMatch(/we don't show ads/);
    expect(privacy).toMatch(/Ads on the Free plan/);
    expect(privacy).toMatch(/non-personalised/);
    expect(privacy).toMatch(/Google/);
    expect(privacy).toMatch(/never share what you log/);
    expect(privacy).toMatch(/We don't sell your data/);
    expect(LEGAL_UPDATED).toBe("22 December 2026");
  });

  it("Settings no longer claims no ads", () => {
    const src = read("components/settings/AccountPrivacySettings.tsx");
    expect(src).not.toContain("No ads or trackers");
    expect(src).toContain("No personalised ads");
  });
});
