import { describe, it, expect } from "vitest";
import fs from "node:fs";

const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const css = read("styles/onboarding-chat.css");
const chat = read("components/onboarding/chat/OnboardingChat.tsx");

describe("photo strip keeps a gap at both edges", () => {
  it("snaps photos inside the card's padding, not against its edge", () => {
    expect(css).toMatch(/\.obc-photo-strip \{[^}]*scroll-padding-inline: 14px/);
  });
  it("keeps the right-hand gap on iPhone, where scroll containers drop end padding", () => {
    expect(css).toMatch(/\.obc-photo-strip::after \{[^}]*flex: 0 0 6px/);
  });
});

describe("your last answer stays visible above the new question", () => {
  it("measures the answer card instead of guessing its height", () => {
    expect(chat).toContain("new ResizeObserver");
    expect(chat).toContain("scrollMarginBottom");
    expect(css).not.toContain("scroll-margin-bottom: 260px");
  });
  it("scrolls again once the answer card has appeared and whenever it changes size", () => {
    expect(chat).toMatch(/\}, \[currentStep, typing, asking, dockHeight, revealed\]\);/);
  });
});

describe("the plan reveal opens at its top", () => {
  it("scrolls to the top when the chat gives way to the reveal", () => {
    const src = fs.readFileSync("app/onboarding/page.tsx", "utf8");
    expect(src).toMatch(/useEffect\(\(\) => \{\s*if \(isReveal\) window\.scrollTo\(\{ top: 0, behavior: "auto" \}\);\s*\}, \[isReveal\]\);/);
  });
});
