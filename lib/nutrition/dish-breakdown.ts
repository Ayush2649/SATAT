import { componentNutrition, type ScanComponent } from "@/lib/nutrition/scan-review";

export interface DishMacros {
  id: string; name: string; amount: string; unit: string;
  calories: number; proteinG: number; carbsG: number; fatG: number;
  /** Fraction (0–1) of the meal's calories this dish supplies. */
  share: number;
}

export interface LeanerTip { dishName: string; from: number; to: number; unit: string; savesKcal: number; proteinLossG: number }

const isPiece = (unit: string) => /^(?:piece|pieces|pc|pcs|item|items)$/i.test(unit.trim());

/** Each dish's own calories and macros, largest first. Dishes without usable nutrition are left out. */
export function dishBreakdown(rows: ScanComponent[]): DishMacros[] {
  const dishes = rows.flatMap(row => {
    const n = componentNutrition(row);
    if (!n || !row.name.trim()) return [];
    return [{ id: row.id, name: row.name.trim(), amount: row.amount, unit: row.unit,
      calories: Math.round(n.calories), proteinG: Math.round(n.proteinG), carbsG: Math.round(n.carbsG), fatG: Math.round(n.fatG), share: 0 }];
  });
  const total = dishes.reduce((sum, dish) => sum + dish.calories, 0);
  return dishes.map(dish => ({ ...dish, share: total > 0 ? dish.calories / total : 0 })).sort((a, b) => b.calories - a.calories);
}

type MealLike = { macros?: { calories?: number }; scanReview?: { components?: unknown } };

/** Dishes of a saved meal, or [] when it has none or was edited so its total no longer matches them. */
export function mealDishes(meal: MealLike | null | undefined): DishMacros[] {
  const components = meal?.scanReview?.components;
  if (!Array.isArray(components) || !components.length) return [];
  let dishes: DishMacros[];
  try { dishes = dishBreakdown(components as ScanComponent[]); } catch { return []; }
  const mealKcal = Number(meal?.macros?.calories) || 0;
  const dishKcal = dishes.reduce((sum, dish) => sum + dish.calories, 0);
  const gap = Math.abs(dishKcal - mealKcal);
  if (!dishes.length || (gap > 25 && gap > mealKcal * 0.1)) return [];
  return dishes;
}

/** A computed (not AI) suggestion: trim the biggest calorie-dense, low-protein dish. */
export function leanerTip(dishes: DishMacros[]): LeanerTip | null {
  const candidates = dishes.filter(dish => dish.calories >= 80 && dish.proteinG * 4 < dish.calories * 0.2);
  for (const dish of [...candidates].sort((a, b) => b.calories - a.calories)) {
    const from = Number(dish.amount);
    if (!Number.isFinite(from) || from <= 0) continue;
    let to: number;
    if (dish.unit === "g" || dish.unit === "ml") to = Math.round(from * 2 / 3 / 10) * 10;
    else if (from >= 2) to = Math.floor(from) === from ? from - 1 : Math.floor(from);
    else continue;
    if (to <= 0 || to >= from) continue;
    const kept = to / from;
    const savesKcal = Math.round(dish.calories * (1 - kept));
    if (savesKcal < 40) continue;
    return { dishName: dish.name, from, to, unit: dish.unit, savesKcal, proteinLossG: Math.round(dish.proteinG * (1 - kept)) };
  }
  return null;
}

export function leanerTipText(tip: LeanerTip): string {
  const unit = isPiece(tip.unit) ? (tip.to === 1 ? "piece" : "pieces") : tip.unit;
  const protein = tip.proteinLossG >= 1 ? `−${tip.proteinLossG} g protein` : "protein about the same";
  return `${tip.dishName} ${tip.from} → ${tip.to} ${unit} saves ~${tip.savesKcal} kcal (${protein}).`;
}

/** "1 piece ≈ 78 kcal · 6 g protein" for a counted dish, else null. */
export function perPieceLine(row: ScanComponent): string | null {
  if (!isPiece(row.unit)) return null;
  const one = componentNutrition({ ...row, amount: "1" });
  return one ? `1 piece ≈ ${Math.round(one.calories)} kcal · ${Math.round(one.proteinG)} g protein` : null;
}

/** Short text for Orbit: "Steamed Rice 150 g: 195 kcal, 4P/42C/0F". */
export function dishLine(dish: DishMacros): string {
  return `${dish.name} ${dish.amount} ${dish.unit}: ${dish.calories} kcal, ${dish.proteinG}P/${dish.carbsG}C/${dish.fatG}F`;
}

/** One meal for Orbit's nutrition block, followed by its dishes when they are known. */
export function orbitMealLine(meal: { name?: string; calories?: number; proteinG?: number; carbsG?: number; fatG?: number; macros?: Partial<Record<"calories" | "proteinG" | "carbsG" | "fatG", number>>; scanReview?: { components?: unknown } }): string {
  const v = (key: "calories" | "proteinG" | "carbsG" | "fatG") => meal.macros?.[key] ?? meal[key] ?? 0;
  const head = `  • ${meal.name}: ${v("calories")} kcal | ${v("proteinG")}g P | ${v("carbsG")}g C | ${v("fatG")}g F`;
  const dishes = mealDishes(meal as MealLike);
  return dishes.length ? [head, ...dishes.map(dish => `      – ${dishLine(dish)}`)].join("\n") : head;
}

/** "150 g", "3 pieces", "1 piece", "0.06 piece" → readable amount; trims float noise. */
export function amountLabel(dish: Pick<DishMacros, "amount" | "unit">): string {
  const n = Number(dish.amount);
  if (!Number.isFinite(n)) return `${dish.amount} ${dish.unit}`.trim();
  const shown = String(Math.round(n * 100) / 100);
  return isPiece(dish.unit) ? `${shown} ${n === 1 ? "piece" : "pieces"}` : `${shown} ${dish.unit}`;
}

/** A counted dish under half a piece is almost certainly a bad amount (e.g. "0.06 piece" idli). */
export function suspectAmount(dish: Pick<DishMacros, "amount" | "unit">): boolean {
  const n = Number(dish.amount);
  return isPiece(dish.unit) && Number.isFinite(n) && n > 0 && n < 0.5;
}
