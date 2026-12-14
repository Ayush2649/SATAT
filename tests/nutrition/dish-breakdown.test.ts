import { describe, expect, it } from "vitest";
import { dishBreakdown, leanerTip, mealDishes, perPieceLine } from "@/lib/nutrition/dish-breakdown";
import { componentsFromScan, replaceComponent, UNKNOWN_MICROS, type ScanComponent } from "@/lib/nutrition/scan-review";

const row = (over: Partial<ScanComponent>): ScanComponent => ({
  id: over.name || "x", name: "x", amount: "100", unit: "g", per100g: null, micros: { ...UNKNOWN_MICROS },
  source: "", confirmed: true, portionSource: "photo", ...over,
});
const rice = row({ id: "rice", name: "Steamed Rice", amount: "150", per100g: { calories: 130, proteinG: 2.7, carbsG: 28.2, fatG: 0.3 } });
const chicken = row({ id: "chicken", name: "Chicken curry", amount: "200", per100g: { calories: 150, proteinG: 15, carbsG: 3, fatG: 9 } });
const ROTI = { calories: 297, proteinG: 9.8, carbsG: 50, fatG: 7 };
const unknown = row({ id: "u", name: "Mystery", amount: "50", per100g: null });

describe("dishBreakdown", () => {
  it("gives each dish its own rounded macros, sorted by calories, with share of the meal", () => {
    const dishes = dishBreakdown([rice, chicken, unknown]);
    expect(dishes.map(d => d.name)).toEqual(["Chicken curry", "Steamed Rice"]);
    expect(dishes[1]).toMatchObject({ amount: "150", unit: "g", calories: 195, proteinG: 4, carbsG: 42, fatG: 0 });
    expect(dishes[0]).toMatchObject({ calories: 300, proteinG: 30 });
    expect(dishes[0].share + dishes[1].share).toBeCloseTo(1, 5);
  });
  it("returns [] for no rows", () => expect(dishBreakdown([])).toEqual([]));
});

describe("mealDishes", () => {
  const meal = (calories: number, components?: ScanComponent[]) => ({ macros: { calories, proteinG: 0, carbsG: 0, fatG: 0 }, ...(components ? { scanReview: { version: 1 as const, components, micronutrients: { ...UNKNOWN_MICROS } } } : {}) });
  it("uses saved scan dishes when they match the meal total", () => expect(mealDishes(meal(495, [rice, chicken]))).toHaveLength(2));
  it("hides dishes when the meal was edited away from them", () => expect(mealDishes(meal(300, [rice, chicken]))).toEqual([]));
  it("is empty for a meal with no scan data", () => expect(mealDishes(meal(400))).toEqual([]));
  it("is empty for a malformed scanReview", () => expect(mealDishes({ macros: { calories: 10 }, scanReview: { components: "nope" } } as any)).toEqual([]));
});

describe("leanerTip", () => {
  it("trims the calorie-dense, low-protein dish by about a third", () => {
    expect(leanerTip(dishBreakdown([rice, chicken]))).toEqual({ dishName: "Steamed Rice", from: 150, to: 100, unit: "g", savesKcal: 65, proteinLossG: 1 });
  });
  it("never suggests trimming a protein-heavy dish", () => expect(leanerTip(dishBreakdown([chicken]))).toBeNull());
  it("removes one piece of a counted dish", () => {
    const roti = row({ id: "roti", name: "Plain Roti", amount: "3", unit: "piece", per100g: ROTI });
    const tip = leanerTip(dishBreakdown([roti]));
    expect(tip).toMatchObject({ dishName: "Plain Roti", from: 3, to: 2, unit: "piece" });
    expect(tip!.savesKcal).toBeGreaterThan(40);
  });
  it("skips a single piece and tiny savings", () => {
    expect(leanerTip(dishBreakdown([row({ name: "Plain Roti", amount: "1", unit: "piece", per100g: ROTI })]))).toBeNull();
    expect(leanerTip(dishBreakdown([row({ name: "Cucumber", amount: "100", per100g: { calories: 16, proteinG: 0.7, carbsG: 3.6, fatG: 0.1 } })]))).toBeNull();
  });
});

describe("pieces", () => {
  it("counts a scanned boiled egg in pieces, not grams", () => {
    const [egg] = componentsFromScan([{ name: "Boiled Eggs", grams: 100, calories: 155, proteinG: 13, carbsG: 1, fatG: 11, source: "database" }]);
    expect(egg).toMatchObject({ unit: "piece", amount: "2" });
    expect(dishBreakdown([egg])[0]).toMatchObject({ calories: 155, proteinG: 13 });
  });
  it("keeps grams for foods that are not counted", () => {
    const [r] = componentsFromScan([{ name: "Steamed Rice", grams: 150, calories: 195, proteinG: 4, carbsG: 42, fatG: 0, source: "database" }]);
    expect(r).toMatchObject({ unit: "g", amount: "150" });
  });
  it("rounds to at least one piece", () => {
    const [idli] = componentsFromScan([{ name: "Idli", grams: 20, calories: 30, proteinG: 1, carbsG: 6, fatG: 0, source: "database" }]);
    expect(idli).toMatchObject({ unit: "piece", amount: "1" });
  });
  it("switches a new blank gram row to pieces when you pick a counted food", () => {
    expect(replaceComponent(row({ amount: "", unit: "g" }), "Boiled egg")).toMatchObject({ unit: "piece" });
    expect(replaceComponent(row({ amount: "120", unit: "g" }), "Boiled egg")).toMatchObject({ unit: "g" });
  });
  it("describes one piece", () => {
    expect(perPieceLine(row({ name: "Boiled egg", amount: "2", unit: "piece", per100g: { calories: 155, proteinG: 12.6, carbsG: 1.1, fatG: 10.6 } }))).toBe("1 piece ≈ 78 kcal · 6 g protein");
    expect(perPieceLine(rice)).toBeNull();
  });
});

describe("Orbit sees dishes", () => {
  it("adds per-dish lines to a serialized meal", async () => {
    const { serializeOrbitContext } = await import("@/lib/orbit/contextSerializer");
    const today = new Date().toISOString().slice(0, 10);
    const meal = { id: "m1", name: "Lunch thali", date: today, macros: { calories: 495, proteinG: 34, carbsG: 48, fatG: 18 }, scanReview: { version: 1, components: [rice, chicken], micronutrients: { ...UNKNOWN_MICROS } } };
    const out = JSON.stringify(serializeOrbitContext({ meals: { today: [meal], recent: [] } } as any));
    expect(out).toContain("Steamed Rice 150 g: 195 kcal, 4P/42C/0F");
    expect(out).toContain("Chicken curry 200 g: 300 kcal, 30P/6C/18F");
  });
  it("writes the diet-mode meal line with its dishes", async () => {
    const { orbitMealLine } = await import("@/lib/nutrition/dish-breakdown");
    const line = orbitMealLine({ name: "Lunch", macros: { calories: 495, proteinG: 34, carbsG: 48, fatG: 18 }, scanReview: { components: [rice, chicken] } });
    expect(line).toContain("• Lunch: 495 kcal | 34g P | 48g C | 18g F");
    expect(line).toContain("– Steamed Rice 150 g: 195 kcal, 4P/42C/0F");
    expect(orbitMealLine({ name: "Toast", calories: 120 })).toBe("  • Toast: 120 kcal | 0g P | 0g C | 0g F");
  });
});

describe("amount labels", () => {
  it("pluralises pieces and trims float noise", async () => {
    const { amountLabel, suspectAmount } = await import("@/lib/nutrition/dish-breakdown");
    expect(amountLabel({ amount: "3", unit: "piece" })).toBe("3 pieces");
    expect(amountLabel({ amount: "1", unit: "piece" })).toBe("1 piece");
    expect(amountLabel({ amount: "150", unit: "g" })).toBe("150 g");
    expect(amountLabel({ amount: "0.333333", unit: "bowl" })).toBe("0.33 bowl");
    expect(suspectAmount({ amount: "0.06", unit: "piece" })).toBe(true);
    expect(suspectAmount({ amount: "2", unit: "piece" })).toBe(false);
    expect(suspectAmount({ amount: "3", unit: "g" })).toBe(false);
  });
});
