import React from "react";
import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as any).React = React;

let session: any = null;
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: session, status: session ? "authenticated" : "unauthenticated" }),
  signIn: vi.fn(), signOut: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ getClientAuth: vi.fn() }));

import PricingPage from "@/app/pricing/page";
import PrivacyPage from "@/app/privacy/page";
import DeleteAccountPage from "@/app/delete-account/page";
import PlanSettings from "@/components/settings/PlanSettings";
import { GET as assetLinksRoute } from "@/app/.well-known/assetlinks.json/route";
import { assetLinks } from "@/lib/assetLinks";
import { PLAY_PACKAGE } from "@/lib/playApp";

const read = (p: string) => fs.readFileSync(p, "utf8");
/** What's left on screen in the Google Play app: everything marked web-only is gone. */
function inApp(html: string): string {
  let out = "", i = 0;
  const open = /<(\w+)(?=[^>]*class="[^"]*\bweb-only\b)[^>]*>/g;
  for (let m; (open.lastIndex = i, m = open.exec(html)); ) {
    out += html.slice(i, m.index);
    const tag = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, "g");
    tag.lastIndex = m.index;
    let depth = 0, t: RegExpExecArray | null;
    while ((t = tag.exec(html))) { depth += t[1] ? -1 : 1; if (!depth) break; }
    i = tag.lastIndex;
  }
  return out + html.slice(i);
}

beforeEach(() => { session = null; });

describe("in the Google Play app", () => {
  it("the pricing page has no price, pay button or trial, signed in or out", () => {
    for (const s of [null, { user: { id: "1", email: "a@b.c" } }]) {
      session = s;
      const html = renderToStaticMarkup(<PricingPage />);
      expect(html).toContain("₹59");
      const app = inApp(html);
      expect(app).not.toMatch(/₹|trial|Get Pro|\bbuy\b/i);
      expect(app).toContain("Pro isn&#x27;t sold in this app");
      expect(app).toContain("Privacy Policy");
    }
  });
  it("Settings shows the plan without a way to buy", () => {
    const summary = { plan: "free", planName: "Free", resetsOn: "1 January", features: [] } as any;
    const html = renderToStaticMarkup(<PlanSettings summary={summary} />);
    expect(html).toContain("See Pro");
    expect(inApp(html)).not.toMatch(/See Pro|\/pricing/);
  });
  it("every link to pricing is hidden, apart from the plain list of AI limits in Settings", () => {
    const files: string[] = [];
    const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(`${d}/${e.name}`) : /\.tsx$/.test(e.name) && files.push(`${d}/${e.name}`));
    walk("app"); walk("components");
    const shown = files.flatMap(f => (read(f).match(/<(?:a|Link)\b[^>]*href="\/pricing"[^\n]*/g) ?? []).filter(l => !l.includes("web-only")).map(() => f));
    expect(shown).toEqual(["components/settings/AccountPrivacySettings.tsx"]);
  });
  it("Razorpay never opens, even if a buy button were reached", () => {
    const src = read("lib/billing/checkout.ts");
    expect(src.indexOf("if (inPlayApp()) return")).toBeGreaterThan(0);
    expect(src.indexOf("if (inPlayApp()) return")).toBeLessThan(src.indexOf("await loadCheckout()"));
    expect(read("components/pricing/TrialExitOffer.tsx")).toContain("!inPlayApp() && shouldOfferTrial(");
  });
  it("the page is marked before it's painted, and the rules hide each version's parts", () => {
    expect(read("app/layout.tsx")).toMatch(/<head>\s*<script dangerouslySetInnerHTML=\{\{ __html: PLAY_APP_SCRIPT \}\} \/>\s*<\/head>/);
    expect(read("app/globals.css")).toMatch(/html\[data-app="play"\] \.web-only,\s*html:not\(\[data-app="play"\]\) \.play-only \{ display: none !important; \}/);
  });
});

describe("deleting an account without the app", () => {
  it("is a public page that names SATAT, says what goes, and lets you sign in there", () => {
    const html = renderToStaticMarkup(<DeleteAccountPage />);
    for (const t of ["Delete your SATAT account", "Sign in with Google", "What gets deleted", "water and daily notes", "Razorpay keeps its own record"]) expect(html).toContain(t);
    expect(read("middleware.ts")).not.toContain("delete-account");
  });
  it("offers deletion once signed in, and shows which account", () => {
    session = { user: { id: "1", email: "a@b.c" } };
    const html = renderToStaticMarkup(<DeleteAccountPage />);
    expect(html).toContain("Delete my account");
    expect(html).toContain("a@b.c");
  });
  it("is linked from the privacy policy, which also covers payments", () => {
    const html = renderToStaticMarkup(<PrivacyPage />);
    expect(html).toContain('href="/delete-account"');
    expect(html).toContain("Razorpay");
  });
});

describe("the file that proves the site and the app belong together", () => {
  const A = Array(32).fill("AB").join(":"), B = Array(32).fill("0F").join(":");
  it("lists the app with each valid fingerprint once", () => {
    expect(assetLinks(`${A.toLowerCase()}, ${B}\n${A} nonsense`)).toEqual([{
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: PLAY_PACKAGE, sha256_cert_fingerprints: [A, B] },
    }]);
  });
  it("is an empty list until the fingerprint is set", async () => {
    expect(assetLinks(undefined)).toEqual([]);
    expect(assetLinks("AB:CD")).toEqual([]);
    delete process.env.ANDROID_CERT_SHA256;
    expect(await (await assetLinksRoute()).json()).toEqual([]);
  });
  it("the app keeps the same identity for people who already installed it", () => {
    const m = JSON.parse(read("public/manifest.json"));
    expect(m).toMatchObject({ id: "/dashboard", start_url: "/dashboard", scope: "/", display: "standalone" });
    expect(m.icons.some((i: any) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
  });
});
