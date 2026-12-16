import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { shortcutUrl, IphoneGuide, ANDROID_NOTE, lastSyncLabel } from "@/components/settings/HealthSyncSettings";

const LINK = "https://www.icloud.com/shortcuts/abc123def456";
const src = fs.readFileSync("components/settings/HealthSyncSettings.tsx", "utf8");

describe("shortcutUrl", () => {
  it("accepts an iCloud shortcuts link", () => {
    expect(shortcutUrl({ NEXT_PUBLIC_STEPS_SHORTCUT_URL: LINK })).toBe(LINK);
    expect(shortcutUrl({ NEXT_PUBLIC_STEPS_SHORTCUT_URL: ` ${LINK} ` })).toBe(LINK);
  });
  it("rejects anything else", () => {
    for (const bad of ["javascript:alert(1)", "http://www.icloud.com/shortcuts/abc", "https://evil.test/shortcuts/abc",
      "https://www.icloud.com.evil.test/shortcuts/abc", "https://www.icloud.com/other/abc", "", undefined]) {
      expect(shortcutUrl({ NEXT_PUBLIC_STEPS_SHORTCUT_URL: bad as any })).toBeNull();
    }
  });
});

describe("IphoneGuide", () => {
  it("with a link shows the Add the SATAT shortcut anchor, opened safely", () => {
    const html = renderToStaticMarkup(<IphoneGuide shortcutLink={LINK} />);
    expect(html).toContain("Add the SATAT shortcut");
    expect(html).toContain(`href="${LINK}"`);
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("Copy your sync link above.");
    expect(html).not.toContain("Build the shortcut yourself");
  });
  it("tells users to sync on app open, not on a timer, because Health is locked with the phone", () => {
    const html = renderToStaticMarkup(<IphoneGuide shortcutLink={LINK} />);
    expect(html).toContain("Is Opened");
    expect(html).toContain("Add to Home Screen");
    expect(html).not.toContain("Time of Day");
  });
  it("without a link shows Build the shortcut yourself and no anchor", () => {
    const html = renderToStaticMarkup(<IphoneGuide shortcutLink={null} />);
    expect(html).toContain("Build the shortcut yourself");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("Add the SATAT shortcut</a>");
  });
});

describe("lastSyncLabel", () => {
  it("formats the newest watch day, or says not synced", () => {
    expect(lastSyncLabel({ date: "2026-12-16", steps: 6240 })).toBe("Last synced: 16 Dec, 6,240 steps");
    expect(lastSyncLabel(null)).toBe("Not synced yet");
  });
});

describe("settings source", () => {
  it("has the Android note and no MacroDroid guide", () => {
    expect(ANDROID_NOTE).toBe("Automatic sync on Android is coming with the SATAT app. For now, add your steps on Home.");
    expect(src).not.toMatch(/MacroDroid/);
  });
  it("renders no raw HTML strings", () => {
    expect(src).not.toContain("dangerouslySetInnerHTML");
  });
  it("keeps the workouts guide as optional", () => {
    expect(src).toContain("Workouts from Apple Watch (optional)");
    expect(src).toContain("Health Auto Export");
  });
});
