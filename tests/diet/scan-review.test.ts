import { describe, expect, it } from "vitest";
import { buildScanInventory, changeComponentUnit, componentNutritionIssue, restoreScanDraft, componentGrams, componentsFromScan, exactScanFood, recipeNutrition, reconcileScanInventory, referenceRecipe, replaceComponent, summarizeComponents, UNKNOWN_MICROS, type Nutrition } from "@/lib/nutrition/scan-review";
import { parsePortionFromText } from "@/lib/ai/providers/common";
import { calculateMealNutrition, resolveFoodItem, normalizeQuantityToGrams } from "@/lib/ai/nutrition/calculator";
const scan = () => componentsFromScan([{ name: "Steamed Rice", quantity: 200, unit: "g", grams: 200, calories: 260, proteinG: 5.4, carbsG: 57.4, fatG: .6, source: "canonical" }, { name: "Paneer Bhurji", quantity: 100, unit: "g", grams: 100, calories: 193, proteinG: 13.3, carbsG: 3.3, fatG: 14.7, source: "canonical" }]);
describe("Component corrections and explicit uncertainty", () => {
  const counted = () => componentsFromScan([{ name: "Uncatalogued steamed snack", quantity: 3, unit: "piece", grams: null, calories: 90, proteinG: 3, carbsG: 15, fatG: 2, fiberG: 1, nutritionStatus: "estimated", source: "ai_estimate" }]);
  it("preserves counted AI estimates through API-to-review conversion without inventing grams", () => {
    const rows = counted();
    expect(componentGrams(rows[0])).toBeNull();
    expect(rows[0].per100g).toBeNull();
    expect(rows[0].perUnit).toMatchObject({ unit: "piece", values: { calories: 30 } });
    expect(summarizeComponents(rows)).toMatchObject({ complete: true, reviewed: false, totals: { calories: 90 }, micronutrients: UNKNOWN_MICROS });
    expect(summarizeComponents(JSON.parse(JSON.stringify(rows))).totals).toEqual(summarizeComponents(rows).totals);
  });
  it("rescales counted estimates when the count changes, with no gram conversion", () => {
    const rows = counted();
    expect(summarizeComponents([{ ...rows[0], amount: "2" }])).toMatchObject({ complete: true, totals: { calories: 60 } });
    expect(summarizeComponents([{ ...rows[0], amount: "2", unit: "pieces" }]).complete).toBe(true);
    for (const unit of ["g", "ml", "bowl"]) expect(summarizeComponents([{ ...rows[0], amount: "100", unit }]).complete).toBe(false);
  });
  it("clears counted nutrition on dish replacement and never fills unavailable nutrients with zero", () => {
    const row = counted()[0];
    expect(replaceComponent(row, "Unknown replacement").perUnit).toBeUndefined();
    const bad = { ...row, perUnit: { unit: "piece", values: { ...row.perUnit!.values, fatG: NaN } } };
    expect(summarizeComponents([bad]).complete).toBe(false);
    expect(summarizeComponents([{ ...row, nutrientSource: "source", micros: { ...UNKNOWN_MICROS, ironMg: 1 } }]).micronutrients.ironMg).toBeNull();
    expect(componentsFromScan([{ name: "Missing", quantity: 3, unit: "piece", grams: null, calories: null, proteinG: null, carbsG: null, fatG: null, source: "unresolved", nutritionStatus: "unresolved" }])[0].perUnit).toBeUndefined();
  });
  it("corrects rice to 400g without multiplying paneer or asking AI", () => {
    const rows = scan(); rows[0] = { ...rows[0], amount: "400", portionSource: "user" };
    expect(summarizeComponents(rows).totals.calories).toBe(713);
    expect(rows[1].amount).toBe("100");
  });
  it("requires a check for every recognized component", () => {
    const rows = scan(); expect(summarizeComponents(rows).reviewed).toBe(false);
    rows[0].confirmed = true; expect(summarizeComponents(rows).reviewed).toBe(false);
    rows[1].confirmed = true; expect(summarizeComponents(rows).reviewed).toBe(true);
  });
  it.each(["", "-1", "Infinity", "NaN", "10001"])("rejects invalid amount %s", amount => {
    const rows = scan(); rows[0].amount = amount;
    expect(summarizeComponents(rows).complete).toBe(false);
  });
  it("keeps a missing food as an incomplete subtotal", () => {
    const rows = [...scan(), { ...scan()[0], id: "missing", name: "Unknown side", per100g: null }];
    expect(summarizeComponents(rows)).toMatchObject({ complete: false, unresolved: 1, totals: { calories: 453 } });
  });
  it("does not relabel an egg recipe as a boiled egg", () => {
    expect(exactScanFood("Scrambled Egg Masala")).toBeUndefined();
    expect(resolveFoodItem("Scrambled Egg Masala")).toBeNull();
    expect(resolveFoodItem("Fried fish curry")).toBeNull();
    expect(exactScanFood("boiled egg")?.id).toBe("egg_whole");
  });
  it("never treats a butter-based recipe as pure butter while preserving exact ingredient and recipe matches", () => {
    expect(resolveFoodItem("Butter Chicken")).toBeNull();
    expect(resolveFoodItem("Butter Chicken Curry")?.id).not.toBe("butter");
    expect(resolveFoodItem("Butter Naan")?.id).toBe("naan_butter");
    expect(resolveFoodItem("Paneer Butter Masala")?.id).toBe("paneer_butter_masala");
    expect(resolveFoodItem("Salted Butter")?.id).toBe("butter");
  });
  it("keeps hydrated oats and unsupported prepared rice recipes separate from dry oats and plain rice", () => {
    expect(resolveFoodItem("Oatmeal Bowl")).toBeNull();
    expect(exactScanFood("Oatmeal")).toBeUndefined();
    expect(resolveFoodItem("Oats porridge")).toBeNull();
    expect(resolveFoodItem("Rolled Oats (Dry)")?.id).toBe("oats_rolled");
    expect(resolveFoodItem("Curd Rice")).toBeNull();
    expect(resolveFoodItem("Steamed Rice")?.id).toBe("rice_steamed");
  });
  it("replacement discards old nutrients and clears confirmation", () => {
    const row = replaceComponent({ ...scan()[0], confirmed: true }, "Unrecognized banana preparation");
    expect(row.per100g).toBeNull(); expect(row.confirmed).toBe(false); expect(row.portionSource).toBe("user");
  });
  it("keeps a possible missing dal uncounted until the user adds it", () => {
    const inventory = buildScanInventory([{ name: "Steamed Rice", quantity: 200, unit: "g" }], ["Steamed rice ~200g", "Dal ~120g"], parsePortionFromText);
    expect(inventory.foods).toHaveLength(1);
    expect(inventory.suggestions).toEqual([expect.objectContaining({ name: "dal", quantity: 120, unit: "g" })]);
    expect(calculateMealNutrition(inventory.foods).calories).toBe(260);
  });
  it("does not duplicate a counted samosa label", () => {
    expect(reconcileScanInventory([{ name: "Samosa", quantity: 4, unit: "piece" }], ["4 samosas ~300g"], parsePortionFromText)).toHaveLength(1);
  });
  it("scales source-backed nutrients and preserves missing micronutrients as null", () => {
    const rows = scan(); rows[0].micros = { ...UNKNOWN_MICROS, ironMg: 1 }; rows[0].nutrientSource = "Food label";
    expect(summarizeComponents(rows).micronutrients.ironMg).toBeNull();
    rows[1].micros = { ...UNKNOWN_MICROS, ironMg: 2 }; rows[1].nutrientSource = "Recipe source";
    expect(summarizeComponents(rows).micronutrients.ironMg).toBe(4);
    expect(summarizeComponents(rows).micronutrients.vitaminCMg).toBeNull();
  });
  it("does not accept micronutrients without a source", () => {
    const rows = scan(); rows.forEach(row => { row.micros = { ...UNKNOWN_MICROS, ironMg: 1 }; });
    expect(summarizeComponents(rows).micronutrients.ironMg).toBeNull();
  });
  it("recipe math uses supplied cooking yield and oil rather than a home-cooking discount", () => {
    const recipe = referenceRecipe("Raw Banana Sabzi")!;
    expect(recipe).toBeDefined(); recipe.yieldGrams = "100";
    expect(recipeNutrition(recipe)?.calories).toBe(167);
    recipe.ingredients[1].grams = "10";
    expect(recipeNutrition(recipe)?.calories).toBe(212);
    recipe.yieldGrams = "200";
    expect(recipeNutrition(recipe)?.calories).toBe(106);
  });
  it("rejects incomplete recipe ingredients and yield", () => {
    const recipe = referenceRecipe("Paneer Bhurji")!;
    recipe.ingredients[0].per100g = { ...recipe.ingredients[0].per100g, calories: NaN };
    expect(recipeNutrition(recipe)).toBeNull();
    recipe.yieldGrams = ""; expect(recipeNutrition(recipe)).toBeNull();
  });
  it("requires a reference conversion for non-gram unknown foods", () => {
    expect(componentGrams({ ...scan()[0], name: "Unknown", unit: "bowl", amount: "1" })).toBeNull();
  });
});

const duplicateFixture = [
  { name: "Steamed Rice", quantity: 180, unit: "g" },
  { name: "Dal Fry", quantity: 150, unit: "g" },
  { name: "Plain Roti", quantity: 70, unit: "g" },
  { name: "Bhindi Masala", quantity: 70, unit: "g" },
];
const descriptiveLabels = ["Steamed rice ~180g", "yellow dal with tomato ~150g", "two whole wheat roti ~90g", "bhindi okra sabzi ~70g"];
describe("Single counted scan inventory regression", () => {
  it("does not turn four physical foods into seven through alternate descriptions", () => {
    const result = buildScanInventory(duplicateFixture, descriptiveLabels, parsePortionFromText);
    expect(result.foods).toHaveLength(4);
    expect(result.suggestions).toEqual([]);
    expect(calculateMealNutrition(result.foods)).toMatchObject({ calories: 629, proteinG: 21, carbsG: 122, fatG: 8 });
    expect(result.reviewNotes["scan-2"]).toContain("90g");
    expect(result.foods[2].quantity).toBe(70);
  });
  it("requires review of uncertain canonical identities instead of trusting the database match", () => {
    const result = buildScanInventory([{ name: "Plain Roti", quantity: 70, unit: "g", confidence: .4 }], [], parsePortionFromText);
    expect(result.reviewNotes["scan-0"]).toContain("unclear");
    expect(result.foods).toHaveLength(1);
  });
  it("keeps two genuinely separate bowls and their different quantities", () => {
    const result = buildScanInventory([{ name: "Dal Fry", quantity: 100, unit: "g" }, { name: "Dal Fry", quantity: 180, unit: "g" }], ["Dal fry ~280g"], parsePortionFromText);
    expect(result.foods.map(food => food.quantity)).toEqual([100, 180]);
    expect(new Set(result.foods.map(food => food.componentId)).size).toBe(2);
    expect(Object.keys(result.reviewNotes)).toHaveLength(2);
    expect(calculateMealNutrition(result.foods).calories).toBe(calculateMealNutrition([{ name: "Dal Fry", quantity: 280, unit: "g" }]).calories);
  });
  it("does not count display labels when structured inventory is absent", () => {
    const result = buildScanInventory([], ["Paneer bhurji ~100g", "Scrambled egg ~100g"], parsePortionFromText);
    expect(calculateMealNutrition(result.foods).calories).toBe(0);
    expect(result.suggestions).toHaveLength(2);
  });
  it("never collapses explicitly added food into an existing serving", () => {
    const result = buildScanInventory([...duplicateFixture, { name: "Plain Roti", quantity: 35, unit: "g" }], descriptiveLabels, parsePortionFromText);
    expect(result.foods).toHaveLength(5);
    expect(calculateMealNutrition(result.foods).calories).toBeGreaterThan(629);
  });
  it("carries serving IDs through calculation and component editing", () => {
    const result = buildScanInventory(duplicateFixture, descriptiveLabels, parsePortionFromText);
    const calculated = calculateMealNutrition(result.foods);
    expect(componentsFromScan(calculated.items).map(row => row.id)).toEqual(result.foods.map(food => food.componentId));
  });
  it("marks legacy photo drafts for review without discarding user corrections or servings", () => {
    const rows = [...scan(), { ...scan()[0], id: "user-added", amount: "400", portionSource: "user" as const }];
    const restored = restoreScanDraft(rows, 1);
    expect(restored).toHaveLength(3);
    expect(restored[0].reviewNote).toBeTruthy();
    expect(restored[2]).toEqual(rows[2]);
    expect(restoreScanDraft(rows, 2)).toEqual(rows);
  });
});

describe("Review uncertain reference quantities without inventing piece mass", () => {
  // Deliberately synthetic label values exercise units, not real food composition.
  const values: Nutrition = { calories: 100, proteinG: 5, carbsG: 11, fatG: 4 };
  const unknown = () => componentsFromScan([{ name: "Yellow Dhokla/Khaman", quantity: 3, unit: "piece", grams: null,
    calories: null, proteinG: null, carbsG: null, fatG: null, source: "unresolved", nutritionStatus: "unresolved" }])[0];
  it("lets a counted unknown food use label nutrition without inventing a gram weight", () => {
    const row = { ...unknown(), perUnit: { unit: "piece", values } };
    expect(componentGrams(row)).toBeNull();
    expect(summarizeComponents([row])).toMatchObject({ complete: true, reviewed: false, totals: { calories: 300 } });
    expect(summarizeComponents([{ ...row, amount: "2" }]).totals.calories).toBe(200);
    expect(summarizeComponents(JSON.parse(JSON.stringify([row]))).totals.calories).toBe(300);
    expect(unknown().source).toContain("Nutrition unavailable");
  });
  it("requires a weight to use per-100g values for three unweighed pieces", () => {
    const row = { ...unknown(), per100g: values };
    expect(summarizeComponents([row]).complete).toBe(false);
    expect(componentNutritionIssue(row)).toContain("weight of one piece");
    const weighed = { ...row, unitWeight: { unit: "piece", grams: "40" } };
    expect(componentGrams(weighed)).toBe(120);
    expect(summarizeComponents([weighed])).toMatchObject({ complete: true, totals: { calories: 120 } });
    expect(componentNutritionIssue(weighed)).toBeNull();
    expect(summarizeComponents([{ ...weighed, amount: "2" }]).totals.calories).toBe(80);
    expect(componentGrams({ ...weighed, unit: "bowl" })).toBeNull();
    for (const grams of ["", "-10", "Infinity", "NaN", "10001"]) expect(componentGrams({ ...weighed, unitWeight: { unit: "piece", grams } })).toBeNull();
    expect(replaceComponent(weighed, "Different food").unitWeight).toBeUndefined();
  });
  it("changes unit by a known conversion or clears the amount instead of relabelling the count", () => {
    const row = { ...unknown(), per100g: values };
    expect(changeComponentUnit(row, "g").amount).toBe("");
    expect(componentNutritionIssue(changeComponentUnit(row, "g"))).toContain("Enter an amount");
    const weighed = { ...row, unitWeight: { unit: "piece", grams: "40" } };
    const grams = changeComponentUnit(weighed, "g");
    expect(grams).toMatchObject({ amount: "120", unit: "g", confirmed: false });
    expect(changeComponentUnit(grams, "piece").amount).toBe("3");
    expect(changeComponentUnit(grams, "ml").amount).toBe("");
    expect(changeComponentUnit({ ...row, per100g: null, perUnit: { unit: "piece", values } }, "bowl").perUnit).toBeUndefined();
  });
  it("preserves a per-piece API estimate even when a similarly named database food only has a bowl reference", () => {
    const row = componentsFromScan([{ name: "Strawberries", quantity: 3, unit: "piece", grams: null, calories: 30,
      proteinG: 1, carbsG: 5, fatG: 1, source: "ai_estimate", nutritionStatus: "estimated" }])[0];
    expect(row.per100g).toBeNull();
    expect(summarizeComponents([row])).toMatchObject({ complete: true, totals: { calories: 30 } });
  });
  it("does not convert three strawberries into three bowl-sized servings", () => {
    const reference = resolveFoodItem("Strawberries")!;
    expect(normalizeQuantityToGrams(reference, 3, "piece")).toBeNull();
    const result = calculateMealNutrition([{ name: "Strawberries", quantity: 3, unit: "piece", confidence: .9 }]);
    expect(result.calories).toBe(0); expect(result.hasIncompleteNutrition).toBe(true);
    const rows = componentsFromScan(result.items);
    expect(summarizeComponents(rows).complete).toBe(false);
    expect(rows[0].per100g).toBeTruthy();
    expect(summarizeComponents([{ ...rows[0], amount: "60", unit: "g" }]).complete).toBe(true);
  });
  it("associates descriptive labels with the existing food without adding a redundant question", () => {
    const result = buildScanInventory([{ name: "Black Coffee", quantity: 200, unit: "ml" }, { name: "Green Chutney", quantity: 30, unit: "g" }], ["Black coffee ~200ml in white cup", "Green chutney in a small compartment ~30g", "Red wine in background, not counted"], parsePortionFromText);
    expect(result.foods).toHaveLength(2); expect(result.suggestions).toEqual([]);
  });
  it("flags different gram and piece estimates instead of silently selecting the reference", () => {
    const result = buildScanInventory([{ name: "Plain Dosa", quantity: 1, unit: "piece" }], ["Plain dosa ~150g"], parsePortionFromText);
    expect(result.reviewNotes["scan-0"]).toContain("150g");
    expect(result.foods[0]).toMatchObject({ quantity: 1, unit: "piece" });
  });
});
