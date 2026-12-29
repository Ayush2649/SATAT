import fs from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Onboarding number fields sit inside a rounded box that shows the focus itself.
 * The app-wide typing-field glow in globals.css is more specific than a plain
 * class, so without !important it draws a second, square box inside the first.
 */
describe("onboarding number fields", () => {
  it("never draw the app-wide focus glow inside their own box", () => {
    const css = fs.readFileSync("styles/onboarding-chat.css", "utf8");
    const rule = css.match(/\.obc-input:focus, \.obc-input:focus-visible \{([^}]*)\}/)![1];
    expect(rule).toMatch(/box-shadow: none !important/);
    expect(css).toMatch(/\.obc-input-wrap:focus-within \{/);
  });
});
