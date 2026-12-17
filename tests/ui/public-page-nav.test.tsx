import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as any).React = React;

let mockSession: any = null;
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: mockSession, status: mockSession ? "authenticated" : "unauthenticated" }),
  signIn: vi.fn(),
}));

import PricingPage from "@/app/pricing/page";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import { goBack, homeHref } from "@/components/PublicPageNav";

const pages = [["pricing", PricingPage], ["privacy", PrivacyPage], ["terms", TermsPage]] as const;

describe("Pricing, Privacy and Terms navigation", () => {
  beforeEach(() => { mockSession = null; });

  it("the home link goes to the app when signed in and to the landing page otherwise", () => {
    expect(homeHref(false)).toBe("/");
    expect(homeHref(true)).toBe("/dashboard");
  });

  for (const [name, Page] of pages) {
    it(`${name}: has a Back button`, () => {
      const html = renderToStaticMarkup(<Page />);
      expect(html).toMatch(/<button[^>]*type="button"[^>]*>(?:(?!<\/button>)[\s\S])*Back<\/button>/);
    });

    it(`${name}: signed-in users are sent to the app, never the landing page`, () => {
      mockSession = { user: { id: "1", email: "a@b.c" } };
      const html = renderToStaticMarkup(<Page />);
      expect(html).not.toContain('href="/"');
      expect(html.split('href="/dashboard"').length - 1).toBe(2); // logo + "Back to SATAT"
    });

    it(`${name}: signed-out visitors are sent to the landing page`, () => {
      const html = renderToStaticMarkup(<Page />);
      expect(html).not.toContain('href="/dashboard"');
      expect(html.split('href="/"').length - 1).toBe(2);
    });
  }

  it("Back returns to the previous screen when there is one", () => {
    const back = vi.fn(); const assign = vi.fn();
    goBack("/dashboard", { history: { length: 3, back }, location: { assign } });
    expect(back).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it("Back goes home when the page was opened directly", () => {
    const back = vi.fn(); const assign = vi.fn();
    goBack("/dashboard", { history: { length: 1, back }, location: { assign } });
    expect(back).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith("/dashboard");
  });
});
