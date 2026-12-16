import { describe, it, expect } from "vitest";
import fs from "node:fs";

const read = (p: string) => fs.readFileSync(p, "utf8");

describe("heavy screens load only when used", () => {
  it.each([
    ["components/diet/DietPage.tsx", "MealScannerModal", "@/components/diet/MealScannerModal"],
    ["components/diet/DietPage.tsx", "VoiceMealModal", "@/components/diet/VoiceMealModal"],
    ["components/workout/WorkoutPage.tsx", "VoiceLogModal", "@/components/workout/VoiceLogModal"],
    ["components/ui/LazyProductTour.tsx", "ProductTour", "@/components/ui/ProductTour"],
  ])("%s loads %s on demand, not with the page", (file, name, path) => {
    const src = read(file);
    expect(src).not.toMatch(new RegExp(`^import ${name} from`, "m"));
    expect(src).toContain(`const ${name} = lazySafe(() => import("${path}")`);
  });

  it("the Fuel and Train pages fetch their modals shortly after opening, so the first tap is not slow", () => {
    expect(read("components/diet/DietPage.tsx")).toContain('preloadWhenIdle(() => import("@/components/diet/MealScannerModal"), () => import("@/components/diet/VoiceMealModal"))');
    expect(read("components/workout/WorkoutPage.tsx")).toContain('preloadWhenIdle(() => import("@/components/workout/VoiceLogModal"))');
  });

  it("the dashboard layout uses the lazy tour", () => {
    const layout = read("app/dashboard/layout.tsx");
    expect(layout).toContain('import ProductTour from "@/components/ui/LazyProductTour";');
  });

  it("the tour is not downloaded at all once it has been seen", () => {
    const src = read("components/ui/LazyProductTour.tsx");
    expect(src).toContain("TOUR_KEYS.some");
    expect(src).toContain("if (!needed) return null;");
  });
});
