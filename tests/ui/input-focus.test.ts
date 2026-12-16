import { describe, it, expect } from "vitest";
import fs from "node:fs";

const css = fs.readFileSync("app/globals.css", "utf8").replace(/\r\n/g, "\n");
const block = css.slice(css.indexOf("/* ── Text fields: soft focus"), css.indexOf("/* ── end text fields"));

describe("text fields have a soft focus style, not a hard outline", () => {
  it("the soft-focus block exists and comes after every general outline rule", () => {
    expect(block.length).toBeGreaterThan(200);
    expect(css.lastIndexOf("outline: 2px solid var(--brand")).toBeLessThan(css.indexOf("/* ── Text fields: soft focus"));
  });
  it("removes the outline from focused text fields", () => {
    expect(block).toMatch(/:focus-visible\s*\{[^}]*outline: none !important;/);
  });
  it("shows focus with a tinted border and a soft ring that follows the field's corners", () => {
    expect(block).toContain("border-color: var(--field-focus-border);");
    expect(block).toContain("box-shadow: 0 0 0 3px var(--field-focus-ring);");
    expect(block).toContain("transition:");
  });
  it("still leaves checkboxes, radios, sliders and buttons on the keyboard outline", () => {
    for (const t of ["checkbox", "radio", "range", "file", "button", "submit"]) {
      expect(block).toContain(`:not([type="${t}"])`);
    }
    expect(css).toContain("outline: 2px solid var(--brand) !important;");
  });
  it("a borderless field inside a styled box lights up the box instead of drawing a square", () => {
    const bare = ':is(input, textarea, select)[class*="bg-transparent"]:focus-visible';
    expect(block).toContain(`[class*="rounded"]:is(:has(> ${bare}), :has(> * > ${bare})):not(:has(> [class*="rounded"] > ${bare})) {`);
    expect(block).toMatch(/:not\(\[class\*="bg-transparent"\]\):focus-visible \{\n  border-color: var\(--field-focus-border\);/);
  });
  it("an invalid field focuses in the error colour", () => {
    expect(block).toMatch(/\[aria-invalid="true"\]:focus-visible\s*\{[^}]*var\(--danger/);
  });
  it("respects reduced motion", () => {
    expect(block).toMatch(/prefers-reduced-motion: reduce[\s\S]*transition: none/);
  });
});

describe("Add task sheet in dark mode", () => {
  const shell = fs.readFileSync("styles/app-shell.css", "utf8").replace(/\r\n/g, "\n");
  const board = fs.readFileSync("components/tasks/TaskBoard.tsx", "utf8");
  it("borderless fields get no darker box behind them", () => {
    expect(shell).toMatch(/html\.dark input\[class\*="bg-transparent"\][^{]*\{\n  background-color: transparent !important;/);
    expect(shell.indexOf('html.dark input[class*="bg-transparent"]')).toBeGreaterThan(shell.indexOf("background-color: #141916 !important;"));
  });
  it("the selected amber card is a dark amber tint with light text, not pale yellow", () => {
    expect(shell).toMatch(/html\.dark \.bg-\\\[\\#FEF3C7\\\] \{\n  background-color: rgba\(245, 158, 11, 0\.16\) !important;\n  color: #FCD34D !important;/);
  });
  it("the focus target stepper is dark with a readable number", () => {
    expect(board).toContain("bg-white dark:bg-white/[0.08] rounded-full");
    expect(board).toContain('tabular-nums text-[#1C1917] dark:text-[#F4F1EA]" aria-hidden="true"');
  });
  it("the due date field drops the phone's default date box", () => {
    expect(board).toContain('className="date-field-left block w-full min-w-0 min-h-11 p-0 appearance-none bg-transparent text-left');
  });
  it("the due date starts at the left edge under its label on iPhone", () => {
    expect(css).toContain(".date-field-left::-webkit-date-and-time-value { text-align: left; margin: 0; }");
    expect(css).toContain(".date-field-left::-webkit-datetime-edit { padding: 0; }");
  });
});

describe("headings the app focuses for screen readers", () => {
  it("get no focus box (the orange border on onboarding titles)", () => {
    expect(css).toMatch(/:is\(h1, h2, h3, h4, main, section, \[role="dialog"\], \[role="alert"\], \[role="status"\]\)\[tabindex="-1"\]:focus-visible \{\n  outline: none !important;/);
    expect(css.indexOf('[tabindex="-1"]:focus-visible {')).toBeGreaterThan(css.lastIndexOf("outline: 2px solid var(--brand"));
  });
});
