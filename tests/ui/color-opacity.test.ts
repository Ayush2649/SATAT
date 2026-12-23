import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);

it("every colour opacity is one Tailwind builds", () => {
  // Tailwind silently skips e.g. bg-white/88: the steps are multiples of 5. Others need /[0.88].
  const bad: string[] = [];
  for (const f of ["app", "components", "lib"].flatMap(walk)) {
    for (const m of Array.from(fs.readFileSync(f, "utf8").matchAll(/(?:bg|text|border|from|via|to|ring|fill|stroke)-(?:\[#\w+\]|white|black|[a-z]+-\d+)\/(\d+)(?![\w.%])/g))) {
      if (Number(m[1]) % 5 !== 0 || Number(m[1]) > 100) bad.push(`${f}: ${m[0]}`);
    }
  }
  expect(bad).toEqual([]);
});
