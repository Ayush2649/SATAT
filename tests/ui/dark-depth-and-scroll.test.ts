import { describe, it, expect } from "vitest";
import fs from "node:fs";
const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);

describe("dark mode depth", () => {
  it("page < cards < pop-ups < what sits inside a pop-up, and text stays readable on the lightest", () => {
    const css = read("styles/app-shell.css");
    const tiers = ["#0A0D0B", "#141916", "#1E2521", "#28302B", "#2F3832"];
    tiers.slice(2).forEach((t) => expect(css).toContain(`background-color: ${t} !important`));
    tiers.slice(1).forEach((t, i) => expect(light(t)).toBeGreaterThan(light(tiers[i])));
    expect((light("#9CA39E") + 0.05) / (light("#2F3832") + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["ui/Sheet", "ui/UpgradePrompt", "ui/NotificationBell", "pricing/PlanActions", "pricing/TrialExitOffer", "navigation/TrackSheet", "Navigation"])(
    "%s uses the pop-up surface", (f) => expect(read(`components/${f}.tsx`)).toMatch(/className=(\{cn\(\s*)?"[^"]*\bpopup\b/));
});

describe("app start and scroll", () => {
  it("only the content scrolls inside the app", () => {
    const css = read("app/globals.css");
    expect(css).toMatch(/html:has\(\.app-shell-main\) body \{[^}]*overflow: hidden;[^}]*overscroll-behavior: none;/);
    expect(css).toMatch(/\.app-shell-content \{[^}]*overscroll-behavior: contain;/);
  });
  it("sign-in is set up without the pop-up helper that phones wait for", () => {
    expect(read("lib/firebase.ts")).toContain("initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })");
  });
});

describe("inside a pop-up", () => {
  const css = read("styles/app-shell.css");
  it("fields in the page colour are lifted too, not left as black holes", () => {
    expect(css).toMatch(/\.popup:not\(#_\) :is\(\[class~="bg-\[#F6F3EC\]"\][^{]*\{ background-color: #28302B !important/);
  });
  it("amber labels are readable on the lightest surface", () => {
    expect(css).toContain('html.dark [class~="text-[#B45309]"] { color: #FBBF24 !important; }');
    expect((light("#FBBF24") + 0.05) / (light("#2F3832") + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
