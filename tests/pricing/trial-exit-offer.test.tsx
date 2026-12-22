import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { shouldOfferTrial, leavesPricing, TRIAL_OFFER_SEEN_KEY } from "@/lib/pricing";

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const eligible = { signedIn: true, paymentsReady: true, trialAvailable: true, plan: "free" as const };

describe("the one-time trial offer when leaving pricing", () => {
  it("only goes to signed-in people who can still start a trial, once", () => {
    expect(shouldOfferTrial(eligible, false)).toBe(true);
    expect(shouldOfferTrial(eligible, true)).toBe(false); // already shown on this device
    expect(shouldOfferTrial({ ...eligible, trialAvailable: false }, false)).toBe(false); // trial used
    expect(shouldOfferTrial({ ...eligible, plan: "pro" }, false)).toBe(false); // already Pro
    expect(shouldOfferTrial({ ...eligible, paymentsReady: false }, false)).toBe(false); // Pro not open
    expect(shouldOfferTrial({ ...eligible, signedIn: false }, false)).toBe(false);
    expect(shouldOfferTrial(null, false)).toBe(false); // status not loaded
  });

  it("treats links to other pages as leaving, but not new tabs or same-page anchors", () => {
    const origin = "https://satat.app";
    expect(leavesPricing("/dashboard", origin, "")).toBe(true);
    expect(leavesPricing("https://satat.app/terms", origin, "")).toBe(true);
    expect(leavesPricing("/pricing", origin, "")).toBe(false);
    expect(leavesPricing("#faq-heading", origin, "")).toBe(false);
    expect(leavesPricing("/dashboard", origin, "_blank")).toBe(false);
    expect(leavesPricing("https://elsewhere.com/x", origin, "")).toBe(false);
  });

  it("is calm: a dialog with a way out, no countdowns or pressure", () => {
    const src = read("components/pricing/TrialExitOffer.tsx");
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain("Escape");
    expect(src).toContain("Try Pro free for 7 days");
    expect(src).toContain("No payment needed");
    expect(src).toContain("No thanks");
    expect(src).toContain("TRIAL_OFFER_SEEN_KEY");
    expect(src).not.toMatch(/hurry|offer ends|limited time|only today|spin|countdown/i);
    expect(src).toContain("whitespace-nowrap");
  });

  it("sits on the pricing page and hears about purchases made there", () => {
    expect(read("app/pricing/page.tsx")).toContain("<TrialExitOffer />");
    expect(read("components/pricing/PlanActions.tsx")).toContain("BILLING_CHANGED_EVENT");
    expect(read("components/pricing/TrialExitOffer.tsx")).toContain("BILLING_CHANGED_EVENT");
    expect(read("components/PublicPageNav.tsx")).toContain("data-leaves-page");
    expect(TRIAL_OFFER_SEEN_KEY).toBe("satat_trial_offer_v1");
  });
});
