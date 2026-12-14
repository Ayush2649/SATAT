import { describe, expect, it } from "vitest";
import { calculateMealNutrition } from "@/lib/ai/nutrition/calculator";
import { changeComponentUnit, componentNutrition, componentsFromScan, UNKNOWN_MICROS, type ScanComponent } from "@/lib/nutrition/scan-review";

// Real bug (video 2026-12-14): "3 idli" arrived as 3 g, logged as 7 kcal / "0.06 piece".
describe("a count sent as grams", () => {
  it("server reads 3 g of idli as 3 pieces", () => {
    const [idli] = calculateMealNutrition([{ name: "Idli", quantity: 3, unit: "g" }] as any, "Idli").items;
    expect(idli).toMatchObject({ unit: "piece", quantity: 3, grams: 150, calories: 195 });
  });
  it("server keeps a real gram weight", () => {
    const [idli] = calculateMealNutrition([{ name: "Idli", quantity: 120, unit: "g" }] as any, "Idli").items;
    expect(idli).toMatchObject({ unit: "g", grams: 120 });
  });
  it("review screen reads an old 3 g idli scan as 3 pieces with idli nutrition", () => {
    const [row] = componentsFromScan([{ name: "Idli", quantity: 3, unit: "g", grams: 3, calories: 4, proteinG: 0, carbsG: 1, fatG: 0, source: "canonical" }]);
    expect(row).toMatchObject({ amount: "3", unit: "piece" });
    expect(Math.round(componentNutrition(row)!.calories)).toBe(195);
  });
  it("review screen still converts a real weight to pieces", () => {
    const [row] = componentsFromScan([{ name: "Idli", grams: 150, calories: 195, proteinG: 6, carbsG: 42, fatG: 1, source: "canonical" }]);
    expect(row).toMatchObject({ amount: "3", unit: "piece" });
  });
  it("switching 3 g of idli to pieces gives 3 pieces, not 0.06", () => {
    const row: ScanComponent = { id: "i", name: "Idli", amount: "3", unit: "g", per100g: { calories: 130, proteinG: 4, carbsG: 28, fatG: 0.4 }, micros: { ...UNKNOWN_MICROS }, source: "", confirmed: false, portionSource: "photo" };
    expect(changeComponentUnit(row, "piece").amount).toBe("3");
    expect(changeComponentUnit({ ...row, amount: "100" }, "piece").amount).toBe("2");
  });
});
