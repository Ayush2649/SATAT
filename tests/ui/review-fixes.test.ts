import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("UI/UX sweep: final review fixes", () => {
  it("a restored workout draft always opens as a logger, so a same-day summary can't hide or delete it", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    const restore = src.slice(src.indexOf("const draftHydrated = useRef(false);"), src.indexOf("Restored your unsaved workout"));
    expect(restore).toContain("setIsEditingSession(true);");
    expect(restore).not.toContain("setIsEditingSession(draft.isEditingSession)");
  });

  it("the 16px phone input rule leaves large display inputs alone", () => {
    const css = read("app/globals.css");
    const rule = css.slice(css.indexOf("@media (max-width: 767px)"), css.indexOf("font-size: 16px !important"));
    expect(rule).toContain(':not([class*="text-2xl"])');
    expect(rule).toContain(':not([class*="text-3xl"])');
  });
});
