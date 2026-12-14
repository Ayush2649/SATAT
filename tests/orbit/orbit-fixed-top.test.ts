import { describe, expect, it } from "vitest";
import { orbitFixedTop } from "@/lib/orbit/viewport";

describe("orbitFixedTop", () => {
  it("ignores the transient offset while the keyboard is still opening", () => {
    expect(orbitFixedTop({ keyboardOpen: false, offsetTop: 240 })).toBe(0);
  });
  it("follows the visual viewport once the keyboard is open", () => {
    expect(orbitFixedTop({ keyboardOpen: true, offsetTop: 120, headerHeight: 0 })).toBe(120);
  });
  it("never goes negative and keeps the header gap", () => {
    expect(orbitFixedTop({ keyboardOpen: true, offsetTop: -30, headerHeight: 64 })).toBe(64);
    expect(orbitFixedTop({ keyboardOpen: true, offsetTop: NaN, headerHeight: 64 })).toBe(64);
  });
});
