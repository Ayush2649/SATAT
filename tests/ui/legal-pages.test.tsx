import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }));
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";

const read = (p: string) => fs.readFileSync(p, "utf8");

describe("Privacy Policy and Terms", () => {
  it("privacy names every AI service that sees user content, and how to export or delete", () => {
    const html = renderToStaticMarkup(<PrivacyPage />);
    for (const name of ["DeepSeek", "Google Gemini", "Groq", "Firebase", "Vercel"]) expect(html).toContain(name);
    expect(html).toContain("We don&#x27;t sell your data");
    expect(html).toContain("Download my data");
    expect(html).toContain("Delete account");
    expect(html).toContain("18");
  });
  it("terms say it is not medical advice", () => {
    expect(renderToStaticMarkup(<TermsPage />)).toContain("Not medical advice");
  });
  it("pages are public, and linked from setup consent, the landing footer and Settings", () => {
    expect(read("middleware.ts")).toContain('matcher: ["/dashboard/:path*", "/onboarding"]');
    expect(read("components/onboarding/chat/Composers.tsx")).toMatch(/href="\/terms"[\s\S]*href="\/privacy"/);
    expect(read("components/landing/Footer.tsx")).toContain('href="/privacy"');
    expect(read("components/settings/AccountPrivacySettings.tsx")).toContain('href="/privacy"');
  });
  it("Settings no longer claims data is 'strictly private' and names the AI services", () => {
    const src = read("components/settings/AccountPrivacySettings.tsx");
    expect(src).not.toContain("strictly private");
    expect(src).toContain("DeepSeek");
  });
});

describe("Settings: download and delete", () => {
  it("offers both, and deleting needs the typed DELETE", () => {
    const settings = read("components/settings/AccountPrivacySettings.tsx");
    expect(settings).toContain('fetch("/api/account/export"');
    expect(settings).toContain("<DeleteAccountDialog");
    const src = read("components/settings/DeleteAccountDialog.tsx");
    expect(src).toContain('fetch("/api/account/delete"');
    expect(src).toContain('disabled={deleting || deleteText.trim() !== "DELETE"}');
    expect(src).toContain("clearBrowserStorage()");
  });
});
