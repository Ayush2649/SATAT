import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { Logo } from "@/components/Logo";

describe("logo files", () => {
  it("every icon the app, manifest and notifications point to exists", () => {
    const files = ["components/Logo.tsx", "app/layout.tsx", "public/manifest.json", "public/sw.js", "lib/notifications/display.ts"];
    const paths = files.flatMap((f) => readFileSync(f, "utf8").match(/\/(?:satat-|apple-touch-|favicon)[\w.-]+\.(?:png|svg|webp|ico)/g) ?? []);
    expect(paths.length).toBeGreaterThan(8);
    for (const p of paths) expect(existsSync("public" + p), p).toBe(true);
  });
});

describe("Logo", () => {
  const html = renderToStaticMarkup(React.createElement(Logo, { size: 48, alt: "SATAT Brand Mark" }));

  it("shows the ribbon at the requested size with its name", () => {
    expect(html).toContain("satat-ribbon-192.webp");
    expect(html).toContain('alt="SATAT Brand Mark"');
    expect(html).toContain('width="48"');
    expect(html).toContain('height="48"');
  });

  it("offers copies sharp enough for 3x phone screens", () => {
    expect(html).toContain("satat-ribbon-96.webp 96w");
    expect(html).toContain("satat-ribbon-192.webp 192w");
    expect(html).toContain('sizes="48px"');
  });
});
