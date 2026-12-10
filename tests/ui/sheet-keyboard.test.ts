import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { computeViewportMetrics, isKeyboardOpen, isTextEntry } from "@/lib/keyboardViewport";

describe("keyboard viewport metrics", () => {
  it("reports an overlaying keyboard on iOS (layout height unchanged)", () => {
    expect(computeViewportMetrics({ innerHeight: 812, vvHeight: 476, vvOffsetTop: 0 })).toEqual({
      visibleHeight: 476,
      visibleTop: 0,
      keyboardInset: 336,
    });
  });

  it("accounts for iOS panning the visual viewport", () => {
    const m = computeViewportMetrics({ innerHeight: 812, vvHeight: 476, vvOffsetTop: 120 });
    expect(m.visibleTop).toBe(120);
    expect(m.keyboardInset).toBe(216);
  });

  it("reports no overlay on Android, where the layout itself shrinks", () => {
    expect(computeViewportMetrics({ innerHeight: 440, vvHeight: 440, vvOffsetTop: 0 }).keyboardInset).toBe(0);
  });
});

describe("keyboard open detection", () => {
  const base = { isMobile: true, textFocused: true, keyboardInset: 0, visibleHeight: 812, baselineHeight: 812 };

  it("is open on iOS when a field is focused and the keyboard overlays the page", () => {
    expect(isKeyboardOpen({ ...base, keyboardInset: 300, visibleHeight: 512 })).toBe(true);
  });

  it("is open on Android when the visible height shrinks a lot", () => {
    expect(isKeyboardOpen({ ...base, visibleHeight: 440 })).toBe(true);
  });

  it("ignores small changes such as the URL bar collapsing", () => {
    expect(isKeyboardOpen({ ...base, visibleHeight: 760 })).toBe(false);
  });

  it("is closed when no text field has focus, or on desktop", () => {
    expect(isKeyboardOpen({ ...base, textFocused: false, keyboardInset: 300 })).toBe(false);
    expect(isKeyboardOpen({ ...base, isMobile: false, keyboardInset: 300 })).toBe(false);
  });
});

describe("text entry detection", () => {
  const el = (tagName: string, extra: Record<string, unknown> = {}) => ({ tagName, isContentEditable: false, ...extra }) as unknown as Element;

  it("treats text-like inputs and textareas as keyboard fields", () => {
    expect(isTextEntry(el("INPUT", { type: "text" }))).toBe(true);
    expect(isTextEntry(el("INPUT", { type: "number" }))).toBe(true);
    expect(isTextEntry(el("TEXTAREA"))).toBe(true);
  });

  it("ignores buttons, checkboxes and read-only fields", () => {
    expect(isTextEntry(el("BUTTON"))).toBe(false);
    expect(isTextEntry(el("INPUT", { type: "checkbox" }))).toBe(false);
    expect(isTextEntry(el("INPUT", { type: "text", readOnly: true }))).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });
});

describe("popups use the shared Sheet", () => {
  const root = path.resolve(__dirname, "../..");
  const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

  it.each([
    "components/diet/DietPage.tsx",
    "components/diet/MealScannerModal.tsx",
    "components/diet/VoiceMealModal.tsx",
    "components/workout/VoiceLogModal.tsx",
    "components/workout/WorkoutPage.tsx",
    "components/tasks/TaskBoard.tsx",
  ])("%s has no hand-rolled full-screen overlay", (file) => {
    const src = read(file);
    expect(src).toContain('from "@/components/ui/Sheet"');
    expect(src).not.toMatch(/className="fixed inset-0 z-\[?(50|9999)\]?/);
  });

  it("never auto-focuses inputs inside sheets (keyboard would pop mid-animation)", () => {
    for (const file of ["components/diet/DietPage.tsx", "components/tasks/TaskBoard.tsx", "components/workout/VoiceLogModal.tsx"]) {
      expect(read(file)).not.toMatch(/\sautoFocus\b/);
    }
  });

  it("keeps primary actions in the pinned footer of the long forms", () => {
    expect(read("components/tasks/TaskBoard.tsx")).toContain('form="task-composer-form"');
    expect(read("components/diet/DietPage.tsx")).toContain('form="edit-meal-form"');
  });

  it("Quick Track releases its history entry before navigating", () => {
    const src = read("components/navigation/TrackSheet.tsx");
    expect(src).toContain("releaseHistory();");
    expect(src).toContain("router.replace(route)");
  });
});
