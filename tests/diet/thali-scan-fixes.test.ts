import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai/usageLimit", () => ({ aiLimitGuard: vi.fn(async () => null) }));
const ai = vi.hoisted(() => vi.fn(async () => ({ calories: 333, proteinG: 20, carbsG: 20, fatG: 19, fiberG: 1, calorieRange: { low: 300, high: 380 } })));
vi.mock("@/lib/ai/nutrition-calculator", () => ({ estimateMealMacros: ai }));

import { POST as estimate } from "@/app/api/estimate-meal/route";
import dishVocab from "@/lib/ai/data/dish-vocab.json";
import { resolveFoodItem } from "@/lib/ai/nutrition/calculator";
import { routeFoodItems } from "@/lib/ai/nutrition/router";
import { withVisionFallback, type MealVisionProvider } from "@/lib/ai/providers";
import { parsePortionFromText, parseVisionJsonWithDefaults, VISION_SYSTEM_PROMPT } from "@/lib/ai/providers/common";
import { foodAlternatives } from "@/lib/nutrition/lookalikes";
import { buildScanInventory, componentsFromScan } from "@/lib/nutrition/scan-review";

const typed = async (dishName: string) => {
  ai.mockClear();
  const res = await estimate(new NextRequest("http://localhost/api/estimate-meal", { method: "POST", body: JSON.stringify({ dishName }) }));
  return { ...(await res.json()), askedAi: ai.mock.calls.length > 0 };
};

describe("dishes on a thali have their own nutrition", () => {
  it.each([
    ["Mixed Vegetable Curry", "Mixed Vegetable Curry", 80, 120],
    ["Sevaiyan Kheer", "Sevaiyan Kheer", 130, 190],
    ["Sevaiya", "Sevaiyan Kheer", 130, 190],
    ["Soya Chunks Curry", "Soya Chunks Curry", 80, 150],
    ["Soyabean Curry", "Soya Chunks Curry", 80, 150],
    ["Roasted Papad", "Roasted Papad", 330, 400],
  ])("%s", (name, expected, low, high) => {
    const food = resolveFoodItem(name);
    expect(food?.name).toBe(expected);
    expect(food!.per100g.calories).toBeGreaterThanOrEqual(low);
    expect(food!.per100g.calories).toBeLessThanOrEqual(high);
    const { calories, proteinG, carbsG, fatG } = food!.per100g;
    expect(Math.abs(calories - (4 * proteinG + 4 * carbsG + 9 * fatG))).toBeLessThan(calories * 0.12);
  });

  it("counts a roasted papad as one small piece", () => {
    const food = resolveFoodItem("Roasted Papad")!;
    expect(food.defaultUnit).toBe("piece");
    expect(food.per100g.calories * food.gramsPerDefaultUnit / 100).toBeLessThan(60);
  });

  it("never prices a cooked dish as the raw ingredient in its name", () => {
    for (const dish of ["Paneer Tikka", "Kadai Paneer", "Matar Paneer", "Paneer Tikka Masala", "Paneer Biryani", "Paneer Pakora"]) expect(resolveFoodItem(dish)?.name, dish).not.toBe("Fresh Paneer (Raw)");
    expect(resolveFoodItem("Egg Biryani")?.name).not.toBe("Whole Egg (Boiled)");
    expect(resolveFoodItem("Soya Chunks Biryani")?.name ?? "").not.toMatch(/Soya Chunks/);
    for (const dish of ["Pani Puri", "Bhel Puri", "Sev Puri", "Dahi Puri"]) expect(resolveFoodItem(dish)?.name, dish).not.toBe("Puri");
    expect(resolveFoodItem("Sambar Rice")?.name).not.toBe("Sambar");
    expect(resolveFoodItem("Sabudana Khichdi")?.name).not.toBe("Dal Khichdi");
  });

  it("does not move a combined dish onto another of its parts", () => {
    for (const dish of ["Sev Puri", "Dahi Puri", "Pani Puri", "Bhel Puri", "Chole Bhature", "Puri Bhaji", "Sambar Rice", "Chole Chawal", "Kadhi Chawal", "Vada Pav"]) expect(resolveFoodItem(dish), dish).toBeNull();
    expect(resolveFoodItem("Rajma Chawal")?.name).toBe("Rajma Chawal");
    expect(resolveFoodItem("Chole Masala")?.name).toMatch(/Chole/);
  });

  it("still finds the plain ingredient", () => {
    expect(resolveFoodItem("Paneer cubes")?.name).toBe("Fresh Paneer (Raw)");
    expect(resolveFoodItem("soya chunks")?.name).toBe("Soya Chunks (Dry / Raw)");
    expect(resolveFoodItem("Puri")?.name).toBe("Puri");
  });
});

describe("typed dishes", () => {
  it.each(["200g Butter Chicken", "200g Butter Naan", "200g Ghee Roast Dosa"])("%s is not cooking oil", async dish => {
    expect((await typed(dish)).calories).toBeLessThan(1000);
  });

  it("asks the AI for a dish no table has, instead of pricing one ingredient", async () => {
    for (const dish of ["200g Butter Chicken", "200g Paneer Biryani", "200g Egg Curry", "200g Curd Rice", "200g Oatmeal Bowl", "200g Sev Puri", "200g Chole Bhature"]) expect((await typed(dish)).askedAi, dish).toBe(true);
  });

  it("uses the grams that were typed", async () => {
    expect((await typed("400g Sambar")).calories).toBeCloseTo(228, -1);
    expect((await typed("80g Sambar")).calories).toBeCloseTo(46, -1);
    expect((await typed("300g Dal Makhani")).calories).toBeCloseTo(399, -1);
    expect((await typed("50g Sevaiya")).calories).toBeLessThan(100);
  });

  it("uses the count that was typed", async () => {
    const one = (await typed("1 Samosa")).calories;
    expect((await typed("3 Samosa")).calories).toBeCloseTo(one * 3, -1);
    const bowl = (await typed("Sambar")).calories;
    expect((await typed("2 bowls Sambar")).calories).toBeCloseTo(bowl * 2, -1);
    expect((await typed("2 Sambar")).calories).toBeCloseTo(bowl * 2, -1);
  });
});

describe("a dish the photo is unsure about", () => {
  it("still gets an estimate when it is a dish we know, and is flagged for a check", () => {
    const vocabOnly = (dishVocab as { name: string }[]).map(dish => dish.name).filter(name => !resolveFoodItem(name));
    expect(vocabOnly).toContain("Mutton Curry");
    const inventory = buildScanInventory([{ name: "Mutton Curry", quantity: 140, unit: "g", confidence: 0.45 }], [], parsePortionFromText);
    const routed = routeFoodItems(inventory.foods);
    expect(routed.aiEligible.map(food => food.name)).toEqual(["Mutton Curry"]);
    expect(routed.unresolved).toEqual([]);
    expect(inventory.reviewNotes["scan-0"]).toBeTruthy();
  });

  it("does not invent nutrition for something it could not name", () => {
    expect(routeFoodItems([{ name: "Sealed Foil Packet", quantity: 1, unit: "piece", confidence: 0.45 }]).unresolved).toHaveLength(1);
  });

  it("keeps the photo model's other guesses for each dish", () => {
    const parsed = parseVisionJsonWithDefaults(JSON.stringify({
      foods: [
        { name: "Mixed Vegetable Curry", quantity: 140, unit: "g", confidence: 0.55, couldBe: ["Chicken Curry"] },
        { name: "Steamed Rice", quantity: 180, unit: "g", confidence: 0.95 },
        { name: "Roasted Papad", quantity: 1, unit: "piece", confidence: 0.9, couldBe: "none" },
      ],
      candidates: [{ name: "North Indian Thali", confidence: 0.9 }], visibleItems: [], ambiguity: "medium", notes: "",
    }));
    expect(parsed.foods.map(food => food.couldBe ?? [])).toEqual([["Chicken Curry"], [], []]);
  });

  it("offers them only when the dish is unsure, and never a dish already on the plate", () => {
    const plate = ["Mixed Vegetable Curry", "Steamed Rice", "Sambar"];
    expect(foodAlternatives({ name: "Mixed Vegetable Curry", confidence: 0.55, couldBe: ["Chicken Curry", "Sambar"] }, plate)).toEqual(["Chicken Curry"]);
    expect(foodAlternatives({ name: "Mixed Vegetable Curry", confidence: 0.9, couldBe: ["Chicken Curry"] }, plate)).toEqual([]);
    expect(foodAlternatives({ name: "Boondi Raita", confidence: 0.7, couldBe: ["Sevaiyan Kheer"] }, ["Boondi Raita"])).toEqual(["Sevaiyan Kheer"]);
    expect(foodAlternatives({ name: "Boondi Raita", confidence: 0.7 }, ["Boondi Raita"])).toEqual([]);
    expect(componentsFromScan([{ name: "Boondi Raita", quantity: 100, unit: "g", grams: 100, alternatives: ["Sevaiyan Kheer"] }])[0].alternatives).toEqual(["Sevaiyan Kheer"]);
  });

  it("tells the photo model how these dishes differ", () => {
    for (const cue of ["Chicken Curry", "Sevaiyan Kheer", "Boondi Raita", "Roasted Papad", "couldBe"]) expect(VISION_SYSTEM_PROMPT, cue).toContain(cue);
    expect((dishVocab as { name: string }[]).map(dish => dish.name)).toContain("Roasted Papad");
  });
});

describe("missing-dish question", () => {
  const ask = (foods: string[], labels: string[]) => buildScanInventory(foods.map(name => ({ name, quantity: 50, unit: "g", confidence: 0.9 })), labels, parsePortionFromText).suggestions.map(item => item.label);
  it("does not ask about the salad that is already listed", () => {
    expect(ask(["Kachumber Salad"], ["Cucumber and carrot salad ~50 g"])).toEqual([]);
    expect(ask(["Kachumber Salad"], ["Sliced cucumber and carrot ~50 g"])).toEqual([]);
  });
  it("still asks about a salad that is not listed", () => {
    expect(ask(["Steamed Rice"], ["Cucumber and carrot salad ~50 g"])).toHaveLength(1);
    expect(ask(["Kachumber Salad"], ["Fruit salad ~100 g"])).toHaveLength(1);
    expect(ask(["Kachumber Salad"], ["Cucumber raita ~100 g"])).toHaveLength(1);
    expect(ask(["Kachumber Salad"], ["Carrot halwa ~100 g"])).toHaveLength(1);
  });
});

describe("check-the-amount notes", () => {
  const notes = (foods: { name: string; quantity: number; unit: string }[], labels: string[]) =>
    Object.keys(buildScanInventory(foods.map(food => ({ ...food, confidence: 0.9 })), labels, parsePortionFromText).reviewNotes);

  it("accepts one piece described with its usual weight", () => {
    expect(notes([{ name: "Plain Roti", quantity: 1, unit: "piece" }], ["Plain roti, one folded piece ~45 g"])).toEqual([]);
    expect(notes([{ name: "Plain Roti", quantity: 1, unit: "piece" }], ["Plain roti, one folded piece ~55 g"])).toEqual([]);
    expect(notes([{ name: "Roasted Papad", quantity: 1, unit: "piece" }], ["Roasted papad, one piece ~15 g"])).toEqual([]);
  });
  it("still questions a weight that means more pieces", () => {
    expect(notes([{ name: "Plain Roti", quantity: 1, unit: "piece" }], ["Plain roti stack ~120 g"])).toEqual(["scan-0"]);
  });
  it("matches two bowls of the same dish to their own labels", () => {
    const bowls = [{ name: "Sambar", quantity: 70, unit: "g" }, { name: "Sambar", quantity: 90, unit: "ml" }];
    expect(notes(bowls, ["Sambar poured over rice ~70 g", "Sambar in side compartment ~90 ml"])).toEqual([]);
    expect(notes(bowls, ["Sambar ~200 g"])).toEqual(["scan-0", "scan-1"]);
  });
});

describe("a slow scan", () => {
  const fake = (id: MealVisionProvider["id"], analyzeMeal: any): MealVisionProvider => ({
    id, analyzeMeal, isCircuitOpen: () => false, recordSuccess: () => {}, recordFailure: () => {}, resetCircuitBreaker: () => {},
    getCircuitBreakerState: () => ({ consecutiveFailures: 0, circuitOpenUntil: 0, halfOpenInFlight: false, isOpen: false }),
  });
  const photo = { base64: "x", mimeType: "image/jpeg" };

  it("tries the main AI again when it stalled and the backup is out of quota", async () => {
    let clock = 0;
    const main = vi.fn().mockImplementationOnce(async () => { clock = 15_000; throw new Error("timeout"); }).mockResolvedValueOnce({ provider: "deepseek" });
    const backup = vi.fn().mockImplementation(async () => { clock = 15_400; throw new Error("429"); });
    const chain = withVisionFallback(fake("deepseek", main), fake("gemini", backup), { totalBudgetMs: 24_000, primaryBudgetMs: 15_000, now: () => clock });
    await expect(chain.analyzeMeal(photo)).resolves.toEqual({ provider: "deepseek" });
    expect(main.mock.calls[1][0].budgetMs).toBe(8_600);
  });

  it("stops when there is no time left for another try", async () => {
    let clock = 0;
    const main = vi.fn().mockImplementation(async () => { clock = 15_000; throw new Error("timeout"); });
    const backup = vi.fn().mockImplementation(async () => { clock = 21_000; throw new Error("429"); });
    const chain = withVisionFallback(fake("deepseek", main), fake("gemini", backup), { totalBudgetMs: 24_000, primaryBudgetMs: 15_000, now: () => clock });
    await expect(chain.analyzeMeal(photo)).rejects.toThrow("429");
    expect(main).toHaveBeenCalledTimes(1);
  });
});
