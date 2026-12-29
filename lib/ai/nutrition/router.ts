/**
 * lib/ai/nutrition/router.ts
 *
 * Pure synchronous router/classifier for meal food items.
 *
 * Categorizes foods into:
 * 1. canonical: Items resolved in the deterministic Indian food database (resolveFoodItem) -> VERIFIED
 * 2. components: Items with `isComponentOf` referencing another identified dish -> Prevents double-counting
 * 3. aiEligible: Non-canonical items with vision confidence >= 0.60, or naming a dish in our vocabulary -> AI nutrition estimation candidates
 * 4. unresolved: Other non-canonical items with vision confidence < 0.60 or invalid names -> UNRESOLVED
 *
 * Guarantees:
 * - Pure, synchronous, deterministic (zero async, zero I/O, zero network calls)
 * - Safe portion/quantity preservation
 */

import dishVocab from "../data/dish-vocab.json";
import { InputFoodItem, resolveFoodItem, supportsFoodUnit } from "./calculator";

export const MIN_ESTIMATION_CONFIDENCE = 0.60;

const nameKey = (name: string) => name.toLowerCase().replace(/^other:\s*/, "").replace(/\(.*?\)/g, " ").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
const KNOWN_DISHES = new Set(
  (dishVocab as { name: string; aliases?: string[] }[])
    .filter((dish) => !/no food|thali/i.test(dish.name))
    .flatMap((dish) => [dish.name, ...(dish.aliases ?? [])].map(nameKey)),
);
/** A real dish the photo was unsure of still has usual nutrition; the review step asks the user to check it. */
const isKnownDish = (name: string) => KNOWN_DISHES.has(nameKey(name));

/** Small amounts that really are weighed in grams (sauces, spices, garnishes, spreads). */
const GRAM_SIZED = /\b(chutney|sauce|dip|salsa|ketchup|mayo|mayonnaise|dressing|oil|ghee|butter|sugar|salt|pepper|spice|masala powder|seeds?|nuts?|garnish|herbs?|coriander|cilantro|mint|chilli|chili|lemon|lime|honey|jam|syrup|pickle|achaar|cheese|cream|ginger|garlic|onion)\b/i;

/**
 * "2 g" of a burrito is a count the photo model wrote in the wrong unit: nobody eats
 * 2 g of a dish. Only for foods the table does not know; the calculator has its own rule.
 */
export function gramsLookLikeCount(food: InputFoodItem): boolean {
  const unit = (food.unit || "").trim().toLowerCase();
  const qty = food.quantity;
  return (unit === "g" || unit === "gram" || unit === "grams") && typeof qty === "number" && Number.isInteger(qty) && qty >= 1 && qty <= 12 && !GRAM_SIZED.test(food.name);
}

export interface RoutedFoodItems {
  canonical: InputFoodItem[];
  components: InputFoodItem[];
  aiEligible: InputFoodItem[];
  unresolved: InputFoodItem[];
}

export function routeFoodItems(foods: InputFoodItem[]): RoutedFoodItems {
  const canonical: InputFoodItem[] = [];
  const components: InputFoodItem[] = [];
  const aiEligible: InputFoodItem[] = [];
  const unresolved: InputFoodItem[] = [];

  for (const food of foods) {
    const rawName = (food.name || "").trim();
    if (!rawName) {
      continue;
    }

    // 1. Component dishes (preserves isComponentOf semantics, prevented from independent estimation)
    if (
      food.isComponentOf &&
      foods.some((parent) => parent !== food && parent.name.toLowerCase() === food.isComponentOf?.toLowerCase())
    ) {
      components.push(food);
      continue;
    }

    // 2. Canonical match against the deterministic database. A known dish in a unit the
    // table cannot weigh (a "piece" of a bowl dish) is estimated instead of dropped.
    const matched = resolveFoodItem(rawName);
    if (matched && supportsFoodUnit(matched, food.unit || matched.defaultUnit)) {
      canonical.push(food);
      continue;
    }

    // 3. Confidence thresholding for non-canonical items
    const priced = !matched && gramsLookLikeCount(food) ? { ...food, unit: "piece" } : food;
    const confidence = typeof food.confidence === "number" ? food.confidence : 0;
    if (confidence >= MIN_ESTIMATION_CONFIDENCE || isKnownDish(rawName)) {
      aiEligible.push(priced);
    } else {
      unresolved.push(priced);
    }
  }

  return {
    canonical,
    components,
    aiEligible,
    unresolved,
  };
}

