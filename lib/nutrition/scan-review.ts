import { INDIAN_FOOD_DATABASE, type FoodCompositionItem } from "@/lib/ai/nutrition/database";
import { looksLikePieceCount, normalizeQuantityToGrams, resolveFoodItem, supportsFoodUnit } from "@/lib/ai/nutrition/calculator";

export type NutrientKey = "vitaminAMcg" | "vitaminCMg" | "calciumMg" | "ironMg" | "potassiumMg";
export type Micros = Record<NutrientKey, number | null>;
export type Nutrition = { calories: number; proteinG: number; carbsG: number; fatG: number; fiberG?: number };
export const UNKNOWN_MICROS: Micros = { vitaminAMcg: null, vitaminCMg: null, calciumMg: null, ironMg: null, potassiumMg: null };
export interface ScanComponent {
  id: string; name: string; amount: string; unit: string;
  per100g: Nutrition | null; micros: Micros; source: string; sourceUrl?: string;
  perUnit?: { unit: string; values: Nutrition };
  confirmed: boolean; portionSource: "photo" | "user"; gramsPerUnit?: number;
  unitWeight?: { unit: string; grams: string };
  recipe?: RecipeDraft;
  nutrientSource?: string;
  reviewNote?: string;
  /** What the photo model originally called this food; kept so future scans can learn corrections. */
  scanName?: string;
  /** The photo model's gram estimate before any learned adjustment. */
  scanGrams?: number;
  /** Grams the user confirmed, written at save time. */
  finalGrams?: number;
  /** Non-blocking note when a past correction was applied. */
  memoryNote?: string;
  /** Other dishes the photo could show; the user picks one in Edit dish. */
  alternatives?: string[];
}
export interface RecipeDraft { ingredients: { name: string; grams: string; per100g: Nutrition; source: string }[]; yieldGrams: string }

const clean = (name: string) => name.toLowerCase().replace(/^other:\s*/i, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** Exact food/alias only: matching a generic word must not erase preparation. */
export function exactScanFood(name: string): FoodCompositionItem | undefined {
  const key = clean(name);
  return INDIAN_FOOD_DATABASE.find(food => [food.name, ...food.aliases].some(alias => clean(alias) === key));
}
/** Database food counted in pieces (roti, idli, dosa, egg…), also matching a plural name. */
export function pieceFood(name: string): FoodCompositionItem | undefined {
  const food = exactScanFood(name) || exactScanFood(name.trim().replace(/e?s$/i, "")) || exactScanFood(name.trim().replace(/s$/i, ""));
  return food && /^piece$/i.test(food.defaultUnit) && food.gramsPerDefaultUnit > 0 ? food : undefined;
}
const oil: Nutrition = { calories: 900, proteinG: 0, carbsG: 0, fatG: 100, fiberG: 0 };
const validNutrition = (value: Nutrition) => [value.calories, value.proteinG, value.carbsG, value.fatG].every(number => typeof number === "number" && Number.isFinite(number) && number >= 0) && (value.fiberG === undefined || Number.isFinite(value.fiberG) && value.fiberG >= 0);
const plantain: Nutrition = { calories: 122, proteinG: 1.3, carbsG: 31.89, fatG: 0.37, fiberG: 2.3 };
export const PLANTAIN_SOURCE = "https://www.ars.usda.gov/ARSUserFiles/80400535/Data/SR/SR28/reports/sr28fg09.pdf";
export const RECIPE_NAMES = ["Paneer Bhurji", "Dal with added oil", "Raw Banana Sabzi (plantain reference)"];

export function referenceRecipe(name: string): RecipeDraft | undefined {
  const key = clean(name);
  const ingredient = (foodName: string, grams: string) => ({ name: foodName, grams, per100g: exactScanFood(foodName)!.per100g, source: "SATAT reference estimate; check your ingredient label" });
  const addedOil = { name: "Added oil", grams: "5", per100g: oil, source: "Fat energy calculation: 9 kcal/g" };
  if (key === "paneer bhurji") return { ingredients: [ingredient("Fresh Paneer (Raw)", "100"), { ...addedOil }], yieldGrams: "105" };
  if (key === "dal with added oil") return { ingredients: [ingredient("Toor Dal", "150"), { ...addedOil }], yieldGrams: "155" };
  if (["raw banana sabzi", "raw banana sabzi plantain reference", "plantain sabzi", "kacche kele ki sabzi"].includes(key)) return {
    ingredients: [{ name: "Raw plantain (proxy; confirm variety)", grams: "100", per100g: plantain, source: "USDA SR28 NDB 09277; plantain is a proxy for cooking banana" }, { ...addedOil }], yieldGrams: "105",
  };
}

export function recipeNutrition(recipe: RecipeDraft): Nutrition | null {
  const yieldG = Number(recipe.yieldGrams);
  if (!recipe.yieldGrams.trim() || !Number.isFinite(yieldG) || yieldG <= 0 || !recipe.ingredients.length) return null;
  const total: Nutrition = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 };
  for (const ingredient of recipe.ingredients) {
    const grams = Number(ingredient.grams);
    if (!ingredient.grams.trim() || !Number.isFinite(grams) || grams < 0 || !validNutrition(ingredient.per100g)) return null;
    for (const key of Object.keys(total) as (keyof Nutrition)[]) total[key] = (total[key] || 0) + (ingredient.per100g[key] || 0) * grams / yieldG;
  }
  return total;
}

export function replaceComponent(row: ScanComponent, name: string): ScanComponent {
  const food = exactScanFood(name);
  const recipe = referenceRecipe(name);
  return { ...row, name, per100g: recipe ? recipeNutrition(recipe) : food?.per100g || null, perUnit: undefined,
    micros: { ...UNKNOWN_MICROS }, recipe, unitWeight: undefined, nutrientSource: undefined,
    source: recipe ? "Editable reference recipe · ingredients and cooked yield need checking" : food ? "SATAT reference estimate · photo identity is unverified" : "Nutrition unavailable · choose a reference or enter per-100g values",
    sourceUrl: recipe?.ingredients.some(item => item.name.startsWith("Raw plantain")) ? PLANTAIN_SOURCE : undefined,
    gramsPerUnit: food?.gramsPerDefaultUnit, confirmed: false, portionSource: "user",
    ...(row.unit === "g" && !row.amount.trim() && pieceFood(name) ? { unit: "piece" } : {}) };
}

export function componentsFromScan(foods: any[]): ScanComponent[] {
  return foods.filter(item => item.source !== "component").map((food, index) => {
    const grams = typeof food.grams === "number" && food.grams > 0 ? food.grams : null;
    const known = [food.calories, food.proteinG, food.carbsG, food.fatG].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0) && grams != null;
    const matched = exactScanFood(food.name);
    // The API can estimate a counted portion without knowing its gram mass.
    // Preserve that basis instead of discarding valid nutrition or inventing grams.
    const perUnit = !grams && food.source === "ai_estimate" && food.nutritionStatus === "estimated" &&
      typeof food.quantity === "number" && Number.isFinite(food.quantity) && food.quantity > 0 &&
      COUNT_UNITS.has(normalizeUnit(food.unit || "")) &&
      [food.calories, food.proteinG, food.carbsG, food.fatG].every(value => typeof value === "number" && Number.isFinite(value) && value >= 0)
      ? { unit: food.unit, values: { calories: food.calories / food.quantity, proteinG: food.proteinG / food.quantity, carbsG: food.carbsG / food.quantity, fatG: food.fatG / food.quantity, fiberG: (food.fiberG || 0) / food.quantity } } : undefined;
    // Countable foods are shown in whole pieces; nutrition then follows the reference piece weight.
    const counted = grams ? pieceFood(food.name) : undefined;
    // Older scans could send "3 idli" as 3 g; that number is the count, and its nutrition is unusable.
    const countSentAsGrams = !!counted && looksLikePieceCount(counted, grams!, "g");
    const pieces = counted ? (countSentAsGrams ? grams! : Math.max(1, Math.round(grams! / counted.gramsPerDefaultUnit))) : null;
    return { id: food.componentId || `scan-${index}`, name: food.name, amount: String(pieces ?? grams ?? food.quantity ?? ""), unit: pieces ? "piece" : grams ? "g" : food.unit || "g",
      per100g: countSentAsGrams ? counted!.per100g : known ? { calories: food.calories * 100 / grams, proteinG: food.proteinG * 100 / grams, carbsG: food.carbsG * 100 / grams, fatG: food.fatG * 100 / grams, fiberG: (food.fiberG || 0) * 100 / grams } : perUnit ? null : matched?.per100g || null,
      ...(perUnit ? { perUnit } : {}),
      micros: { ...UNKNOWN_MICROS }, source: food.source === "ai_estimate" ? "AI nutrition estimate · unverified" : known || matched ? "SATAT reference estimate · photo identity is unverified" : "Nutrition unavailable · enter label or prepared-recipe values",
      reviewNote: food.reviewNote, confirmed: false, portionSource: "photo", gramsPerUnit: matched?.gramsPerDefaultUnit,
      scanName: typeof food.originalName === "string" ? food.originalName : food.name,
      ...(typeof food.photoGrams === "number" && food.photoGrams > 0 ? { scanGrams: food.photoGrams } : grams ? { scanGrams: grams } : {}),
      ...(typeof food.memoryNote === "string" ? { memoryNote: food.memoryNote } : {}),
      ...(Array.isArray(food.alternatives) && food.alternatives.some((name: unknown) => typeof name === "string" && name.trim())
        ? { alternatives: food.alternatives.filter((name: unknown): name is string => typeof name === "string" && !!name.trim()).slice(0, 2) } : {}),
    };
  });
}

const normalizeUnit = (unit: string) => unit.trim().toLowerCase().replace(/^(?:pcs?|pieces?|items?)$/, "piece").replace(/^(bowls|cups|plates|servings|slices)$/, word => word.slice(0, -1));
const COUNT_UNITS = new Set(["piece", "bowl", "katori", "cup", "plate", "serving", "slice", "tbsp", "tsp"]);

export function componentNutrition(row: ScanComponent): Nutrition | null {
  const amount = Number(row.amount);
  if (!row.amount.trim() || !Number.isFinite(amount) || amount <= 0 || amount > 10000) return null;
  const grams = componentGrams(row);
  const unitEstimate = row.perUnit;
  const useUnit = !row.per100g && unitEstimate && COUNT_UNITS.has(normalizeUnit(row.unit)) && normalizeUnit(row.unit) === normalizeUnit(unitEstimate.unit);
  const values = useUnit ? unitEstimate.values : row.per100g;
  const factor = useUnit ? amount : grams === null ? null : grams / 100;
  if (!values || !validNutrition(values) || factor === null) return null;
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value * factor])) as Nutrition;
}

/** What to ask the estimate service for this dish row, e.g. "200g Rajma" or "2 Aloo paratha". */
export function dishEstimateQuery(row: ScanComponent): string | null {
  const name = row.name.replace(/^other:\s*/i, "").trim();
  const amount = Number(row.amount);
  if (!name || !row.amount.trim() || !Number.isFinite(amount) || amount <= 0 || amount > 10000) return null;
  const unit = normalizeUnit(row.unit);
  if (unit === "g" || unit === "ml") return `${row.amount.trim()}${unit} ${name}`;
  if (unit === "piece") return `${row.amount.trim()} ${name}`;
  return `${row.amount.trim()} ${unit} ${name}`;
}

/**
 * Puts an estimate for the whole dish (the amount in the row) onto the row as per 100 g
 * when its weight is known, else per counted unit, so changing the amount rescales it.
 * Returns null when the estimate is unusable or the row has no amount to divide by.
 */
export function applyDishEstimate(row: ScanComponent, total: Nutrition, fromDatabase: boolean): ScanComponent | null {
  const amount = Number(row.amount);
  if (!row.amount.trim() || !Number.isFinite(amount) || amount <= 0 || !validNutrition(total)) return null;
  const scale = (factor: number): Nutrition => Object.fromEntries(Object.entries(total).map(([key, value]) => [key, (value as number) * factor])) as Nutrition;
  const base = {
    ...row, micros: { ...UNKNOWN_MICROS }, recipe: undefined, nutrientSource: undefined, sourceUrl: undefined, confirmed: false,
    source: fromDatabase ? "SATAT food database estimate · check the portion" : "AI estimate · check it against a label or recipe if you have one",
  };
  const grams = componentGrams(row);
  if (grams !== null) return { ...base, per100g: scale(100 / grams), perUnit: undefined };
  if (COUNT_UNITS.has(normalizeUnit(row.unit))) return { ...base, per100g: null, perUnit: { unit: row.unit, values: scale(1 / amount) } };
  return null;
}

/** Rows as stored on a saved meal: confirmed, with the grams the user settled on. */
export function componentsForSave(rows: ScanComponent[]): ScanComponent[] {
  return rows.map(row => {
    const grams = componentGrams(row);
    const { memoryNote: _memoryNote, ...rest } = row;
    return { ...rest, confirmed: true, ...(grams !== null ? { finalGrams: Math.round(grams) } : {}) };
  });
}

export function componentGrams(row: ScanComponent): number | null {
  const amount = Number(row.amount);
  if (!row.amount.trim() || !Number.isFinite(amount) || amount <= 0 || amount > 10000) return null;
  if (["g", "ml"].includes(row.unit)) return amount;
  if (row.unitWeight && normalizeUnit(row.unitWeight.unit) === normalizeUnit(row.unit)) {
    const grams = Number(row.unitWeight.grams);
    return row.unitWeight.grams.trim() && Number.isFinite(grams) && grams > 0 && grams <= 10000 ? amount * grams : null;
  }
  const matched = exactScanFood(row.name) || pieceFood(row.name);
  return matched ? normalizeQuantityToGrams(matched, amount, row.unit) : null;
}

/** Changing units is a conversion or a request for a fresh amount, never relabelling 3 pieces as 3 g. */
export function changeComponentUnit(row: ScanComponent, unit: string): ScanComponent {
  const next = { ...row, unit, confirmed: false, portionSource: "user" as const };
  if (normalizeUnit(row.unit) === normalizeUnit(unit)) return next;
  // "3 g" of idli switched to pieces means 3 idlis, not 0.06 of one.
  if (normalizeUnit(unit) === "piece" && looksLikePieceCount(pieceFood(row.name), Number(row.amount), row.unit)) return { ...next, perUnit: undefined };
  // No unmeasured density assumption when switching mass and volume.
  if (row.unit === "ml" || unit === "ml") return { ...next, amount: "", perUnit: undefined };
  const grams = componentGrams(row);
  const one = componentGrams({ ...next, amount: "1" });
  return { ...next, perUnit: undefined, amount: grams !== null && one !== null ? String(Math.round(grams / one * 1000) / 1000) : "" };
}

export function componentNutritionIssue(row: ScanComponent): string | null {
  if (componentNutrition(row)) return null;
  const amount = Number(row.amount);
  if (!row.amount.trim() || !Number.isFinite(amount) || amount <= 0 || amount > 10000) return "Enter an amount in the selected unit.";
  if (row.per100g && validNutrition(row.per100g) && componentGrams(row) === null) return `Enter the total grams or the weight of one ${normalizeUnit(row.unit)} to use nutrition per 100 g.`;
  return "Choose a matching prepared food, or enter label / recipe nutrition in the basis shown below. Blank values remain unknown.";
}
export function summarizeComponents(rows: ScanComponent[]) {
  const totals: Nutrition = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 };
  const micronutrients = { ...UNKNOWN_MICROS };
  let unresolved = 0;
  for (const row of rows) {
    const portion = componentNutrition(row);
    if (!row.name.trim() || !portion) { unresolved++; continue; }
    for (const key of Object.keys(totals) as (keyof Nutrition)[]) totals[key] = (totals[key] || 0) + (portion[key] || 0);
  }
  for (const key of Object.keys(micronutrients) as NutrientKey[]) {
    // A missing nutrient in any component means the whole-meal value is unknown.
    if (rows.length && !unresolved && rows.every(row => componentGrams(row) !== null && row.nutrientSource?.trim() && row.micros[key] !== null && Number.isFinite(row.micros[key]) && row.micros[key]! >= 0)) micronutrients[key] = rows.reduce((sum, row) => sum + row.micros[key]! * componentGrams(row)! / 100, 0);
  }
  const rounded = Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, Math.round(value)])) as Nutrition;
  return { totals: rounded, micronutrients, unresolved, complete: rows.length > 0 && unresolved === 0, reviewed: rows.length > 0 && rows.every(row => row.confirmed) };
}

export interface ScanSuggestion { id: string; name: string; quantity: number; unit: string; label: string }
type InventoryFood = { name: string; quantity?: number; unit?: string; confidence?: number; componentId?: string };
const stripLabel = (text: string) => clean(text.replace(/(?:~|approx\.?|about)?\s*\d+(?:\.\d+)?\s*(?:-|to)?\s*\d*(?:\.\d+)?\s*(?:grams?|g|ml|pieces?|bowls?|katori|cups?|servings?)\b/gi, ""))
  .replace(/^(?:\d+|one|two|three|four)\s+/, "").replace(/\b(?:with|and|of|in|a|the|approx|each|small|bowl|katori|pieces)\b/g, "")
  .replace(/\b(samosas|rotis|chapatis|dosas|idlis)\b/g, word => word.slice(0, -1)).replace(/\s+/g, " ").trim();
const SALAD_VEG = /^(kachumber|cucumbers?|kheera|carrots?|onions?|tomato(es)?|radish|mooli|beetroot|lettuce|cabbage|capsicum)$/;
const SALAD_WORD = /^(salad|sliced|slices|chopped|diced|grated|raw|fresh|green|mixed|plain|side|vegetables?|veg|veggies|lemon|lime|wedges?|coriander)$/;
/** Raw vegetables named one by one are the same side as a listed salad. A fruit salad or a raita is not. */
const isRawSalad = (key: string) => {
  const parts = key.split(" ").filter(Boolean);
  return parts.some(word => SALAD_VEG.test(word)) && parts.every(word => SALAD_VEG.test(word) || SALAD_WORD.test(word));
};
/** Used only to associate annotations, never to merge two physical servings. */
const annotationFamily = (name: string) => {
  const key = stripLabel(name);
  if (isRawSalad(key)) return "salad";
  const exact = exactScanFood(key) || resolveFoodItem(key);
  for (const [family, pattern] of [
    ["roti", /\b(roti|chapati|phulka)\b/], ["dal", /\b(dal|dahl|lentils?)\b/],
    ["okra", /\b(bhindi|okra)\b/], ["papad", /\bpapa(?:d|dum)s?\b/], ["rice", /\b(?:steamed|white|cooked|plain) rice\b|^rice$/],
  ] as const) if (pattern.test(key)) return family;
  return exact?.id || key;
};

/** One counted inventory. Display labels can flag a missing dish, never add calories. */
export function buildScanInventory<T extends InventoryFood>(foods: T[], labels: string[], parse: (text: string) => { quantity: number; unit: string } | null) {
  const counted: (T & { componentId: string })[] = foods.map((food, index) => ({ ...food, componentId: `scan-${index}` }));
  const reviewNotes: Record<string, string> = {};
  for (const food of counted) {
    if (typeof food.confidence === "number" && food.confidence < .65) reviewNotes[food.componentId] = "Check this dish and its amount; the photo was unclear.";
    const reference = resolveFoodItem(food.name);
    if (reference && !supportsFoodUnit(reference, food.unit || reference.defaultUnit)) reviewNotes[food.componentId] = "Enter grams for this dish; its food reference has no weight per piece.";
  }
  const suggestions: ScanSuggestion[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < labels.length; index++) {
    const label = labels[index];
    if (/home[- ]cooked|low oil|garnish|tableware|not counted|not part of (?:the )?(?:meal|plate)/i.test(label)) continue;
    const name = stripLabel(label);
    const portion = parse(label);
    const labelKey = `${name}:${portion?.quantity}:${portion?.unit}`;
    if (!name || seen.has(labelKey)) continue;
    seen.add(labelKey);
    const matches = counted.filter(food => {
      const other = stripLabel(food.name);
      return annotationFamily(food.name) === annotationFamily(name) ||
        (other.length > 3 && (` ${name} `).includes(` ${other} `));
    });
    if (!matches.length) {
      suggestions.push({ id: `label-${index}`, name, quantity: portion?.quantity || 1, unit: portion?.unit || "serving", label });
      continue;
    }
    // With multiple bowls the label may describe one bowl or their combined mass.
    // Do not assign that quantity to each bowl, or silently choose a portion.
    // A label that gives exactly one bowl's own amount describes that bowl.
    const ownAmount = portion ? matches.filter(food => food.unit === portion.unit && Math.abs((food.quantity ?? 1) - portion.quantity) <= .01) : [];
    const conflict = (matches.length > 1 && ownAmount.length !== 1) || (matches.length === 1 && portion && matches.some(food => {
      if (food.unit === portion.unit) return Math.abs((food.quantity ?? 1) - portion.quantity) > .01;
      const reference = resolveFoodItem(food.name);
      if (!reference) return false;
      const foodGrams = normalizeQuantityToGrams(reference, food.quantity ?? 1, food.unit);
      const labelGrams = normalizeQuantityToGrams(reference, portion.quantity, portion.unit);
      if (foodGrams === null || labelGrams === null) return false;
      // One roti weighs 35-60 g, so a small gap between a count and a weight is normal, not a question.
      if (food.unit === "piece" && ["g", "ml"].includes(portion.unit)) return Math.abs(foodGrams - labelGrams) > 25 || labelGrams > foodGrams * 1.75;
      return Math.abs(foodGrams - labelGrams) > 1;
    }));
    const labelReference = exactScanFood(name);
    const identityConflict = labelReference && matches.some(food => {
      const reference = exactScanFood(food.name);
      return reference && reference.id !== labelReference.id;
    });
    if (conflict || identityConflict) for (const food of matches) reviewNotes[food.componentId] = `Check ${identityConflict ? "dish and amount" : "amount"}: the photo also described “${label}”.`;
  }
  return { foods: counted, suggestions, reviewNotes };
}

/** Compatibility helper: labels are annotations rather than additional foods. */
export function reconcileScanInventory<T extends InventoryFood>(foods: T[], labels: string[], parse: (text: string) => { quantity: number; unit: string } | null) {
  return buildScanInventory(foods, labels, parse).foods;
}

/** Preserve old drafts and user corrections; require a fresh check of pre-fix photo rows. */
export function restoreScanDraft(rows: ScanComponent[], version: number): ScanComponent[] {
  return rows.map(row => version < 2 && row.portionSource === "photo"
    ? { ...row, confirmed: false, reviewNote: "Check this saved dish and remove any duplicate before logging." }
    : row);
}

/** Dishes the user still has to look at before the meal can be logged. */
export function dishesToCheck(rows: ScanComponent[]): ScanComponent[] {
  return rows.filter(row => !!row.reviewNote || !summarizeComponents([row]).complete);
}

const plural = (n: number) => `${n} ${n === 1 ? "dish" : "dishes"}`;
const joinNames = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export function checkBannerText(rows: ScanComponent[]): { title: string; names: string } | null {
  if (!rows.length) return null;
  return { title: `Confirm ${plural(rows.length)} before logging`, names: joinNames(rows.map(row => row.name.trim() || "Unnamed food")) };
}

export function logButtonText({ toCheck, suggestions, logLabel }: { toCheck: number; suggestions: number; logLabel: string }): string {
  if (toCheck > 0) return `Confirm ${plural(toCheck)} to log`;
  if (suggestions > 0) return "Answer the missing-dish check to log";
  return logLabel;
}

/** The row with a little more or less of it, or null when it cannot go lower (removing a dish is done in Edit). */
export function stepAmount(row: ScanComponent, by: 1 | -1): ScanComponent | null {
  const now = Number(row.amount);
  if (!row.amount.trim() || !Number.isFinite(now) || now <= 0) return null;
  const unit = normalizeUnit(row.unit);
  const step = unit === "g" || unit === "ml" ? (now < 100 || (now === 100 && by < 0) ? 10 : 50) : unit === "piece" || unit === "slice" ? 1 : 0.5;
  const next = by > 0 ? (Math.floor(now / step + 1e-9) + 1) * step : (Math.ceil(now / step - 1e-9) - 1) * step;
  if (next <= 0 || next > 10000) return null;
  return { ...row, amount: String(Math.round(next * 100) / 100), portionSource: "user", confirmed: true, memoryNote: undefined };
}

const EXTRA_FAT_ID = "extra-ghee";
/** Ghee or butter put on top is the one thing a photo often hides. Not asked when the scan already found some. */
export const asksForGhee = (rows: ScanComponent[]) => rows.length > 0 && !rows.some(row => row.id !== EXTRA_FAT_ID && /\b(ghee|butter|makhan)\b/i.test(row.name));
export const extraGheeGrams = (rows: ScanComponent[]) => Number(rows.find(row => row.id === EXTRA_FAT_ID)?.amount ?? 0);
export function setExtraGhee(rows: ScanComponent[], grams: number): ScanComponent[] {
  const others = rows.filter(row => row.id !== EXTRA_FAT_ID);
  if (grams <= 0) return others;
  const blank: ScanComponent = { id: EXTRA_FAT_ID, name: "", amount: String(grams), unit: "g", per100g: null, micros: { ...UNKNOWN_MICROS }, source: "", confirmed: false, portionSource: "user" };
  return [...others, { ...replaceComponent(blank, "Ghee"), confirmed: true }];
}
