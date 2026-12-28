import React from "react";
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as any).React = React;

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }), signIn: vi.fn() }));

import RefundsPage from "@/app/refunds/page";
import PricingPage from "@/app/pricing/page";
import { REFUND_SECTIONS, TERMS_SECTIONS } from "@/lib/legal";
import { PRICING_FAQ } from "@/lib/pricing";
import { PASSES, TRIAL_DAYS } from "@/lib/billing/passes";

const policy = JSON.stringify(REFUND_SECTIONS);

describe("no refunds", () => {
  it("says so on its own page, in the Terms and in the pricing answers", () => {
    expect(renderToStaticMarkup(<RefundsPage />)).toContain("Refund and Cancellation Policy");
    expect(policy).toMatch(/We don't give refunds on Pro/);
    expect(JSON.stringify(TERMS_SECTIONS)).toMatch(/Payments for Pro are final and are not refunded/);
    expect(PRICING_FAQ.find(f => /refund/i.test(f.q))!.a).toMatch(/^No, payments for Pro are final/);
  });

  it("still puts payment mistakes right", () => {
    expect(policy).toMatch(/charged twice by mistake/);
    expect(policy).toMatch(/Pro didn't turn on/);
  });

  it("matches what is sold: the same trial and pass lengths", () => {
    expect(policy).toContain(`free for ${TRIAL_DAYS} days`);
    expect(Object.values(PASSES).map(p => p.days).sort((a, b) => a - b)).toEqual([30, 365]);
    expect(policy).toMatch(/30 days or one year/);
  });

  it("is shown beside both pay buttons, before anyone pays", () => {
    const html = renderToStaticMarkup(<PricingPage />);
    expect(html.split("Payments are final.").length - 1).toBe(2);
    expect(html.split('href="/refunds" target="_blank"').length + html.split(/target="_blank"[^>]*href="\/refunds"/).length - 2).toBe(2);
  });

  it("stays out of the Google Play app, which has no buying", () => {
    for (const p of ["components/landing/Footer.tsx", "components/legal/LegalPage.tsx", "app/pricing/page.tsx"]) {
      expect(fs.readFileSync(p, "utf8")).toMatch(/href="\/refunds" className="web-only/);
    }
  });
});
