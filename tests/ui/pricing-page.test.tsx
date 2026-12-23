import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

let mockSession: any = null;
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: mockSession, status: mockSession ? "authenticated" : "unauthenticated" }),
  signIn: vi.fn(),
}));

import PricingPage from "@/app/pricing/page";
import { MONTHLY_LIMITS } from "@/lib/ai/planLimits";

const read = (p: string) => fs.readFileSync(p, "utf8");
const count = (html: string, s: string) => html.split(s).length - 1;

describe("/pricing page", () => {
  beforeEach(() => { mockSession = null; });

  it("shows the three plans with their prices", () => {
    const html = renderToStaticMarkup(<PricingPage />);
    for (const s of ["Free", "Pro", "Pro Yearly", "₹0", "₹59", "₹590", "₹708", "Best value", "2 months free", "₹49 a month, billed yearly"]) expect(html).toContain(s);
    expect(count(html, "Start 7-day free trial")).toBe(2);
    expect(html).not.toMatch(/offer ends/i);
  });

  it("has a comparison table with a column per plan and every AI limit", () => {
    const html = renderToStaticMarkup(<PricingPage />);
    expect(html).toContain("<table");
    expect(count(html, 'scope="col"')).toBe(4); // feature + 3 plans
    for (const label of ["Meal photo scans", "Orbit coach messages", "Voice logs", "Meal estimates from text", "Day and workout summaries"]) expect(html).toContain(label);
    expect(html).toContain(`>${MONTHLY_LIMITS.free.scan}<`);
    expect(html).toContain(`>${MONTHLY_LIMITS.pro.orbit}<`);
    expect(html).toContain("When does my AI allowance reset?");
  });

  it("offers sign-up only to signed-out visitors", () => {
    expect(renderToStaticMarkup(<PricingPage />)).toContain("Start free");
    mockSession = { user: { id: "1", email: "a@b.c" } };
    const html = renderToStaticMarkup(<PricingPage />);
    expect(html).not.toContain("Start free");
    expect(html).toContain("Your current plan");
  });

  it("the Free card also loads the account status, so Pro members see Included in Pro", () => {
    const src = read("components/pricing/PlanActions.tsx");
    expect(src).not.toContain(`if (plan.id === "free") return;`);
    expect(src).toContain("Included in Pro");
  });

  it("Pro buttons open an accessible coming-soon dialog", () => {
    const src = read("components/pricing/PlanActions.tsx");
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain("Escape");
    expect(src).toContain("Pro is coming soon");
  });

  it("is public and linked from the landing page, the footer, legal pages and Settings", () => {
    expect(read("middleware.ts")).toContain('matcher: ["/dashboard/:path*", "/onboarding"]');
    for (const f of ["components/landing/LandingNav.tsx", "components/landing/Footer.tsx", "components/legal/LegalPage.tsx", "components/settings/AccountPrivacySettings.tsx"]) {
      expect(read(f), f).toContain('href="/pricing"');
    }
  });
});
