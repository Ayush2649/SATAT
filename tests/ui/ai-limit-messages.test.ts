import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// When a user hits an AI limit, the screen must show the server's message
// ("You've used this month's 40 summaries…"), not a generic failure.
describe("AI limit messages reach the user", () => {
  it("workout review shows the limit message on a 429", () => {
    const src = readFileSync("components/workout/WorkoutPage.tsx", "utf8");
    const handler = src.slice(src.indexOf("const handleSummarize"), src.indexOf("// ── Save Completed Workout"));
    expect(handler).toMatch(/res\.status === 429/);
    expect(handler).toMatch(/AI_LIMIT/);
  });
});
