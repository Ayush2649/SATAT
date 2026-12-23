import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
const sources = ["app", "components", "lib"].flatMap(walk).map((f) => ({ f: f.replace(/\\/g, "/"), src: fs.readFileSync(f, "utf8") }));

describe("the app's photos are its own files", () => {
  it("no screen loads a photo from Unsplash or Google Drive", () => {
    // dishPhotos.ts only recognises old Unsplash links saved with past meals, so it can replace them.
    const bad = sources.filter(({ f, src }) => f !== "lib/diet/dishPhotos.ts" && /images\.unsplash\.com|drive\.google|drive\.usercontent/.test(src));
    expect(bad.map((b) => b.f)).toEqual([]);
  });
  it("every photo a screen names exists, and every stored photo is used", () => {
    const named = new Set(sources.flatMap(({ src }) => src.match(/\/photos\/[\w-]+\.webp/g) ?? []));
    expect(Array.from(named).sort()).toEqual(fs.readdirSync("public/photos").map((n) => `/photos/${n}`).sort());
  });
  it("a photo that fails is never swapped for another download", () => {
    for (const { f, src } of sources) expect(src, f).not.toMatch(/currentTarget(?: as HTMLImageElement\))?\.src\s*=/);
  });
});
