import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { Logo } from "@/components/Logo";

describe("logo files", () => {
  it("every icon the app, manifest and notifications point to exists", () => {
    const files = ["components/Logo.tsx", "app/layout.tsx", "public/manifest.json", "public/sw.js", "lib/notifications/display.ts"];
    const paths = files.flatMap((f) => readFileSync(f, "utf8").match(/\/(?:satat-|apple-touch-|favicon)[\w.-]+\.(?:png|svg|ico)/g) ?? []);
    expect(paths.length).toBeGreaterThan(8);
    for (const p of paths) expect(existsSync("public" + p), p).toBe(true);
  });
});

describe("SATAT Centralized Logo Component", () => {
  it("renders both light and dark logo sources in auto mode with responsive theme classes", () => {
    const html = renderToStaticMarkup(React.createElement(Logo, { size: 28 }));

    // Renders light mode logo with block dark:hidden
    expect(html).toContain("satat-mark-light.svg");
    expect(html).toContain("block dark:hidden");

    // Renders dark mode logo with hidden dark:block
    expect(html).toContain("satat-mark-dark.svg");
    expect(html).toContain("hidden dark:block");

    // Default alt text
    expect(html).toContain('alt="SATAT"');
  });

  it("renders only light logo when variant='light'", () => {
    const html = renderToStaticMarkup(React.createElement(Logo, { size: 32, variant: "light" }));

    expect(html).toContain("satat-mark-light.svg");
    expect(html).not.toContain("satat-mark-dark.svg");
  });

  it("renders only dark logo when variant='dark'", () => {
    const html = renderToStaticMarkup(React.createElement(Logo, { size: 32, variant: "dark" }));

    expect(html).toContain("satat-mark-dark.svg");
    expect(html).not.toContain("satat-mark-light.svg");
  });

  it("respects custom size and alt attributes", () => {
    const html = renderToStaticMarkup(React.createElement(Logo, { size: 48, alt: "SATAT Brand Mark" }));

    expect(html).toContain('alt="SATAT Brand Mark"');
    expect(html).toContain('width="48"');
    expect(html).toContain('height="48"');
  });
});

