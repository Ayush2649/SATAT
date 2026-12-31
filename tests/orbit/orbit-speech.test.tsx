import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import OrbitSpeech from "@/components/orbit/OrbitSpeech";
import { MAX_SPEECH_MS, speechSteps } from "@/lib/orbit/speech";

(globalThis as any).React = React;
const said = (text: string) => speechSteps(text).map((s, i, all) => text.slice(i ? all[i - 1].end : 0, s.end));
const total = (text: string) => speechSteps(text).reduce((sum, s) => sum + s.wait, 0);

describe("how Orbit says a reply", () => {
  it("goes word by word and ends with the whole reply", () => {
    expect(said("Good lunch. Rest now.")).toEqual(["Good ", "lunch. ", "Rest ", "now."]);
    for (const text of ["Hi", "One.\n\n- **Two** three\n- four\n\n", "a | b\n--|--\n1 | 2", "```\nx\n```\nDone."]) {
      expect(said(text).join("")).toBe(text);
    }
    expect(speechSteps("")).toEqual([]);
  });

  it("takes a breath after a sentence", () => {
    const [, second, third] = speechSteps("Good lunch. Rest now.");
    expect(third.wait).toBeGreaterThan(second.wait * 3);
  });

  it("never shows half-typed marks", () => {
    const text = "You have **85 g of protein** left, see [your plan](/dashboard/diet) now.\n- **Paneer tikka**: 27 g\n1. *Rest well* today";
    for (const { end } of speechSteps(text)) {
      const shown = text.slice(0, end);
      expect((shown.match(/\*\*/g) || []).length % 2).toBe(0);
      expect((shown.match(/\[/g) || []).length).toBe((shown.match(/\]\([^)]*\)/g) || []).length);
      expect(shown.trimEnd()).not.toMatch(/(^|\n)(-|1\.)$/);
    }
  });

  it("shows a table or code whole", () => {
    expect(said("Look:\n| a | b |\n|---|---|\n| 1 | 2 |\nOk")).toEqual(["Look:\n", "| a | b |\n|---|---|\n| 1 | 2 |\n", "Ok"]);
  });

  it("says a long reply faster, so the wait has a limit", () => {
    expect(total("word ".repeat(400))).toBeLessThanOrEqual(MAX_SPEECH_MS + 1);
    expect(total("Got it. Saved.")).toBeLessThan(700);
  });

  it("gives a screen reader the whole reply at once, and an old reply is just text", () => {
    const props = { text: "You have **85 g** left.", onGrow: () => {}, onDone: () => {} };
    expect(renderToStaticMarkup(<OrbitSpeech {...props} live />)).toContain('<span class="sr-only">You have 85 g left.</span>');
    expect(renderToStaticMarkup(<OrbitSpeech {...props} live={false} />)).not.toContain("aria-hidden");
  });
});
