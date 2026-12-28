import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { Logo } from "@/components/Logo";
import { MARK_ON_DARK, MARK_ON_LIGHT, MARK_RIBBON, markSvg } from "@/lib/brand/mark";

const read = (f: string) => readFileSync(f, "utf8");

describe("logo files", () => {
  it("every icon the app, manifest and notifications point to exists", () => {
    const files = ["app/layout.tsx", "public/manifest.json", "public/sw.js", "lib/notifications/display.ts"];
    const paths = files.flatMap((f) => read(f).match(/\/(?:satat-|apple-touch-|favicon)[\w.-]+\.(?:png|svg|webp|ico)/g) ?? []);
    expect(paths.length).toBeGreaterThan(8);
    for (const p of paths) expect(existsSync("public" + p), p).toBe(true);
  });

  it("icons are the size their name says", async () => {
    for (const [file, size] of [["satat-icon-512", 512], ["satat-icon-192", 192], ["satat-icon-maskable-512", 512], ["apple-touch-icon", 180], ["satat-favicon-96", 96], ["satat-badge-96", 96]] as const) {
      const { width, height } = await sharp(`public/${file}.png`).metadata();
      expect([file, width, height]).toEqual([file, size, size]);
    }
  });

  it("asks browsers for the new icons, not the saved ribbon ones", () => {
    const versions = (read("app/layout.tsx") + read("public/manifest.json")).match(/\.(?:png|ico)(?:\?v=\d+)?"/g) ?? [];
    expect(versions.length).toBeGreaterThan(6);
    for (const v of versions) expect(v).toContain("?v=4");
  });
});

describe("Logo", () => {
  const html = renderToStaticMarkup(React.createElement(Logo, { size: 48, alt: "SATAT Brand Mark" }));

  it("draws the loop with its name and keeps its wide shape", () => {
    expect(html).toContain(MARK_RIBBON);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="SATAT Brand Mark"');
    expect(html).toContain('width="60"');
    expect(html).toContain('height="41"');
  });

  it("uses the same colours in the app as in the icons, in light and dark", () => {
    const css = read("app/globals.css");
    for (const [part, light, dark] of [["ribbon", MARK_ON_LIGHT.ribbon, MARK_ON_DARK.ribbon], ["core", MARK_ON_LIGHT.core, MARK_ON_DARK.core]]) {
      expect(css).toContain(`.satat-mark-${part} { fill: ${light}; }`);
      expect(css).toContain(`html.dark .satat-mark-${part} { fill: ${dark}; }`);
    }
  });

  it("can be drawn in one colour, without the core or the dot", () => {
    const svg = markSvg({ ribbon: "#FFFFFF" });
    expect(svg.match(/<path/g)).toHaveLength(1);
    expect(svg).not.toContain("<circle");
  });
});
