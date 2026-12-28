import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const dir = "components/landing/";
const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx"));
const all = files.map((f) => [f, readFileSync(dir + f, "utf8")] as const);

describe("landing page accessibility", () => {
  it("every photo has a size, so the page does not jump while loading", () => {
    for (const [f, src] of all)
      for (const img of src.match(/<img\b[\s\S]*?\/>/g) ?? []) {
        expect(img, f).toMatch(/\bwidth=/);
        expect(img, f).toMatch(/\bheight=/);
      }
  });
  it("headings do not skip from h2 to h4", () => {
    for (const [f, src] of all) if (src.includes("<h4")) expect(src, f).toContain("<h3");
  });
  it("small labels do not use the amber that is too faint on light backgrounds", () => {
    for (const [f, src] of all) expect(src, f).not.toContain("text-[#D97706]");
  });
  it("every footer link is large enough to tap", () => {
    const footer = readFileSync(dir + "Footer.tsx", "utf8");
    const links = footer.slice(footer.indexOf("Navigation links")).match(/<(?:a|Link|button)\b[\s\S]*?<\/(?:a|Link|button)>/g) ?? [];
    expect(links).toHaveLength(10);
    for (const l of links) expect(l).toContain("min-h-[44px]");
  });
});
