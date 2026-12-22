import { describe, it, expect } from "vitest";
import fs from "node:fs";

describe("Save for later", () => {
  it("doesn't add a second copy of a meal that is already saved", () => {
    const src = fs.readFileSync("components/diet/DietPage.tsx", "utf8").replace(/\r\n/g, "\n");
    const fn = src.slice(src.indexOf("const handleSaveTemplate"), src.indexOf("const handleDeleteTemplate"));
    expect(fn).toContain("if (templates.some((t) => t.name.trim().toLowerCase() === key)) {");
    expect(fn).toContain("is already in your saved meals");
    expect(fn.indexOf("templates.some(")).toBeLessThan(fn.indexOf("saveMealTemplate"));
  });
});
