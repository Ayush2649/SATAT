import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { resolveFoodItem } from "@/lib/ai/nutrition/calculator";
import { routeFoodItems } from "@/lib/ai/nutrition/router";
import { estimateNutritionBatch } from "@/lib/ai/nutrition/aiEstimator";
import { VISION_SYSTEM_PROMPT } from "@/lib/ai/providers/common";
import { lookalikeAlternatives } from "@/lib/nutrition/lookalikes";
import dishVocab from "@/lib/ai/data/dish-vocab.json";

const names = (items: { name: string }[]) => items.map(item => item.name);

describe("scan calories: food table matching", () => {
  it("prices a counted slice food when the photo counts pieces", () => {
    const routed = routeFoodItems([{ name: "Avocado Toast", quantity: 2, unit: "piece", confidence: .9 }]);
    expect(names(routed.canonical)).toEqual(["Avocado Toast"]);
  });

  it("does not price a dish as one of its ingredients", () => {
    expect(resolveFoodItem("Assorted nigiri sushi (salmon, tuna)")?.name).not.toBe("Grilled Salmon");
    expect(resolveFoodItem("Salmon sushi roll")?.name).not.toBe("Grilled Salmon");
    expect(resolveFoodItem("Masala oats")?.name).not.toBe("Rolled Oats (Dry)");
  });

  it("still matches dishes the table really has", () => {
    expect(resolveFoodItem("Paneer Butter Masala, creamy gravy")?.name).toBe("Paneer Butter Masala");
    expect(resolveFoodItem("Chicken Biryani")?.name).toBe("Chicken Biryani");
  });

  it("sends a known dish in an unsupported unit to the estimate instead of dropping it", () => {
    const routed = routeFoodItems([{ name: "Paneer Butter Masala", quantity: 1, unit: "piece", confidence: .8 }]);
    expect(names(routed.aiEligible)).toEqual(["Paneer Butter Masala"]);
    expect(routed.unresolved).toEqual([]);
  });

  it("reads a tiny whole-gram amount of a dish as a count", () => {
    const routed = routeFoodItems([
      { name: "Grilled chicken and vegetable wrap", quantity: 2, unit: "g", confidence: .9 },
      { name: "Green chutney", quantity: 5, unit: "g", confidence: .9 },
    ]);
    const wrap = routed.aiEligible.find(food => /wrap/.test(food.name));
    expect(wrap).toMatchObject({ quantity: 2, unit: "piece" });
    const chutney = [...routed.aiEligible, ...routed.unresolved, ...routed.canonical].find(food => /chutney/i.test(food.name));
    expect(chutney).toMatchObject({ quantity: 5, unit: "g" });
  });
});

describe("scan calories: AI estimate answers", () => {
  it("keeps an answer whose name the AI shortened when the list lines up", async () => {
    const provider = vi.fn().mockResolvedValue({ rawContent: JSON.stringify({ items: [
      { foodName: "Lasagna", basis: "per_unit", calories: 400, proteinG: 22, carbsG: 35, fatG: 19, calorieRange: { low: 350, high: 480 } },
      { foodName: "Garlic bread", basis: "per_unit", calories: 150, proteinG: 4, carbsG: 18, fatG: 7 },
    ] }) });
    const result = await estimateNutritionBatch([
      { name: "Lasagna (layered pasta with meat sauce and melted cheese)", quantity: 1, unit: "piece", confidence: .9 },
      { name: "Garlic bread", quantity: 2, unit: "piece", confidence: .9 },
    ], { providerFn: provider });
    expect(result.get("Lasagna (layered pasta with meat sauce and melted cheese)")?.calories).toBe(400);
    expect(result.get("Garlic bread")?.calories).toBe(300);
  });

  it("prices two foods with the same name one answer each, in order", async () => {
    const provider = vi.fn().mockResolvedValue({ rawContent: JSON.stringify({ items: [
      { foodName: "Fish Curry", basis: "per_unit", calories: 120, proteinG: 14, carbsG: 3, fatG: 6 },
      { foodName: "Fish Curry", basis: "per_100ml", calories: 90, proteinG: 5, carbsG: 4, fatG: 6 },
    ] }) });
    const result = await estimateNutritionBatch([
      { name: "Fish Curry", quantity: 4, unit: "piece", confidence: .9, componentId: "scan-0" },
      { name: "Fish Curry", quantity: 250, unit: "ml", confidence: .9, componentId: "scan-1" },
    ], { providerFn: provider });
    expect(result.get("scan-0")?.calories).toBe(480);
    expect(result.get("scan-1")?.calories).toBe(225);
  });

  it("does not guess by position when the AI returned a different number of foods", async () => {
    const provider = vi.fn().mockResolvedValue({ rawContent: JSON.stringify({ items: [
      { foodName: "Lasagna", basis: "per_unit", calories: 400, proteinG: 22, carbsG: 35, fatG: 19 },
    ] }) });
    const result = await estimateNutritionBatch([
      { name: "Lasagna (layered pasta with meat sauce)", quantity: 1, unit: "piece", confidence: .9 },
      { name: "Garlic bread", quantity: 2, unit: "piece", confidence: .9 },
    ], { providerFn: provider });
    expect(result.size).toBe(0);
  });
});

describe("scan naming", () => {
  it("knows the dishes the accuracy test missed", () => {
    const vocab = (dishVocab as { name: string }[]).map(dish => dish.name.toLowerCase());
    for (const dish of ["rogan josh", "litti chokha", "tandoori chicken", "paneer tikka", "chicken tikka", "falafel", "burrito", "pizza", "sushi", "lasagna"]) {
      expect(vocab, dish).toContain(dish);
    }
  });

  it("tells the photo model how lookalike dishes differ", () => {
    for (const cue of ["Dal Makhani", "Rajma", "Sambar", "Misal Pav", "Kadai Paneer", "Shahi Paneer", "Palak Paneer", "Paneer Tikka", "Litti Chokha", "Falafel", "Tandoori Chicken"]) {
      expect(VISION_SYSTEM_PROMPT, cue).toContain(cue);
    }
    expect(VISION_SYSTEM_PROMPT).toMatch(/never a description/i);
  });
});

describe("lookalike question", () => {
  it("offers the other dishes when the photo model is unsure of its first guess", () => {
    expect(lookalikeAlternatives("Kadai Paneer", [
      { name: "Kadai Paneer", confidence: "medium" },
      { name: "Paneer Butter Masala", confidence: "low" },
      { name: "Paneer Tikka Masala", confidence: "low" },
    ], ["Kadai Paneer"])).toEqual(["Paneer Butter Masala", "Paneer Tikka Masala"]);
  });

  it("does not ask when the photo model is sure", () => {
    expect(lookalikeAlternatives("Croissant", [
      { name: "Croissant", confidence: "high" },
      { name: "Plain Roti", confidence: "medium" },
    ], ["Croissant"])).toEqual([]);
  });

  it("does not offer descriptions as dishes", () => {
    expect(lookalikeAlternatives("Aloo Tikki", [
      { name: "Aloo Tikki", confidence: "medium" },
      { name: "spiced potato patties with capsicum salad", confidence: "low" },
      { name: "Paneer Tikka", confidence: "low" },
    ], ["Aloo Tikki", "sautéed capsicum and onion salad"])).toEqual(["Paneer Tikka"]);
  });

  it("ignores other foods on the plate and their garnishes", () => {
    expect(lookalikeAlternatives("Vegetable pizza", [{ name: "Vegetable pizza", confidence: "medium" }, { name: "Beer", confidence: "high" }], ["Vegetable pizza", "Beer"])).toEqual([]);
    expect(lookalikeAlternatives("Street tacos", [{ name: "Street tacos", confidence: "medium" }, { name: "Lime and radish garnish", confidence: "high" }], ["Street tacos", "Lime wedge", "Radish wedge"])).toEqual([]);
  });

  it("ignores unlikely guesses and the same dish said two ways", () => {
    expect(lookalikeAlternatives("Rajma Chawal", [{ name: "Rajma Chawal", confidence: "medium" }, { name: "Rajma Masala", confidence: "high" }], ["Rajma Masala", "Steamed Rice"])).toEqual([]);
  });

  it("is attached to the main dish in the scan and offered in Edit dish", () => {
    const route = readFileSync("app/api/analyze-meal/route.ts", "utf8");
    expect(route).toMatch(/lookalikeAlternatives\(/);
    expect(route).toMatch(/alternatives/);
    const editor = readFileSync("components/diet/ScanComponentEditor.tsx", "utf8");
    expect(editor).toMatch(/row\.alternatives/);
    const review = readFileSync("lib/nutrition/scan-review.ts", "utf8");
    expect(review).toMatch(/alternatives\?: string\[\]/);
  });
});
