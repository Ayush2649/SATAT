import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
// Components use the automatic JSX runtime; vitest here compiles with the classic one.
(globalThis as any).React = React;
import MealDishList from "@/components/diet/MealDishList";
import ScanComponentEditor, { FoodForm } from "@/components/diet/ScanComponentEditor";
import { UNKNOWN_MICROS, type ScanComponent } from "@/lib/nutrition/scan-review";

const row = (over: Partial<ScanComponent>): ScanComponent => ({ id: over.name!, name: "x", amount: "100", unit: "g", per100g: null, micros: { ...UNKNOWN_MICROS }, source: "", confirmed: true, portionSource: "photo", ...over });
const rice = row({ name: "Steamed Rice", amount: "150", per100g: { calories: 130, proteinG: 2.7, carbsG: 28.2, fatG: 0.3 } });
const egg = row({ name: "Boiled egg", amount: "2", unit: "piece", per100g: { calories: 155, proteinG: 12.6, carbsG: 1.1, fatG: 10.6 } });
const meal = (calories: number) => ({ macros: { calories, proteinG: 0, carbsG: 0, fatG: 0 }, scanReview: { version: 1 as const, components: [rice, egg], micronutrients: { ...UNKNOWN_MICROS } } });

describe("logged meal: By dish", () => {
  it("lists each dish with its calories and macros, plus a leaner tip", () => {
    const html = renderToStaticMarkup(<MealDishList meal={meal(350)} />);
    expect(html).toContain("By dish");
    expect(html).toContain("Steamed Rice");
    expect(html).toContain("195 kcal");
    expect(html).toMatch(/macro-text-protein[^>]*>13 g protein</);
    expect(html).toContain("2 pieces");
    expect(html).not.toContain("text-[#44403C]");
    expect(html).toContain("To make this meal leaner:");
    expect(html).toContain("Steamed Rice 150 → 100 g saves ~65 kcal");
  });
  it("renders nothing when the meal was edited away from its dishes", () => {
    expect(renderToStaticMarkup(<MealDishList meal={meal(900)} />)).toBe("");
  });
});

describe("scan review: dish rows", () => {
  it("shows kcal, macros and − / + on each dish, and the leaner tip; the per-piece line is in the edit form", () => {
    const html = renderToStaticMarkup(<ScanComponentEditor rows={[rice, egg]} onChange={() => {}} />);
    expect(html).toContain("195 kcal");
    expect(html).toMatch(/macro-text-protein[^>]*>4 g protein</);
    expect(html).toMatch(/macro-text-carbs[^>]*>42 g carbs</);
    expect(html).toMatch(/macro-text-fat[^>]*>0 g fat</);
    expect(html).toContain("2 pieces");
    expect(html).toContain('aria-label="More Boiled egg"');
    expect(html).toContain('aria-label="Less Steamed Rice"');
    expect(renderToStaticMarkup(<FoodForm row={egg} index={0} onChange={() => {}} />)).toContain("1 piece ≈ 78 kcal · 6 g protein");
    expect(html).toContain("To make this meal leaner:");
  });
});

describe("edit dish number display", () => {
  it("tidies long decimals but keeps what you type", async () => {
    const { tidyNumber } = await import("@/components/diet/ScanComponentEditor");
    expect(tidyNumber(2.6666666667)).toBe(2.7);
    expect(tidyNumber(28.666666)).toBe(28.7);
    expect(tidyNumber(2.65)).toBe(2.65);
    expect(tidyNumber(130)).toBe(130);
  });
});

describe("scan review: dishes to confirm are loud", () => {
  it("marks the row, says why, and tells the user to tap it", () => {
    const unclear = { ...rice, id: "idli", name: "Idli", confirmed: false, reviewNote: "Check this dish and its amount; the photo was unclear." };
    const html = renderToStaticMarkup(<ScanComponentEditor rows={[unclear, egg]} onChange={() => {}} />);
    expect(html.match(/data-needs-check="true"/g)?.length).toBe(1);
    expect(html).toContain("Needs check");
    expect(html).toContain("the photo was unclear");
    expect(html).toContain("Tap it to confirm.");
    expect(html).not.toContain('aria-label="More Idli"'); // an unsure dish is confirmed first
    expect(html).toContain("Edit Idli, needs your confirmation");
  });
});
