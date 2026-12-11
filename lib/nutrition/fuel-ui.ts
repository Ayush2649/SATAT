import type { MealMacros } from "@/types";
import { resolveDishThumbnail } from "@/lib/diet/dishMatcher";
import { localDateString } from "@/lib/utils";

/** Small, React-free helpers behind the Fuel screen, kept here so they can be unit-tested. */

export type MealSlot = "breakfast" | "lunch" | "snack" | "dinner";

export const MEAL_SLOTS: { id: MealSlot; label: string }[] = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "snack", label: "Snack" },
  { id: "dinner", label: "Dinner" },
];

/** Usual clock time (hour, minute) for each slot, used when logging to a past day. */
const SLOT_TIME: Record<MealSlot, [number, number]> = {
  breakfast: [8, 30],
  lunch: [13, 0],
  snack: [17, 0],
  dinner: [20, 0],
};

export function isMealSlot(value: unknown): value is MealSlot {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SLOT_TIME, value.toLowerCase());
}

export function slotForHour(hour: number): MealSlot {
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "snack";
  return "dinner";
}

/** Parses "YYYY-MM-DD" as a local calendar day (never UTC). */
export function parseLocalDay(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/**
 * Timestamp for a meal logged to `date`. Today keeps the real clock; a past day gets the
 * slot's usual time on that day (slot guessed from the current hour when none is given).
 */
export function mealTimestampFor(date: string, slot?: string | null, now: Date = new Date()): number {
  if (date === localDateString(now)) return now.getTime();
  const s: MealSlot = isMealSlot(slot) ? (slot.toLowerCase() as MealSlot) : slotForHour(now.getHours());
  const [h, min] = SLOT_TIME[s];
  const day = parseLocalDay(date);
  day.setHours(h, min, 0, 0);
  return day.getTime();
}

/** "9 Dec" for a YYYY-MM-DD string. */
export function shortDayLabel(date: string): string {
  return parseLocalDay(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Never lets the selected day go past today. Works on YYYY-MM-DD strings. */
export function clampToToday(date: string, today: string): string {
  return date > today ? today : date;
}

/** Slot of an existing meal: stored slot, then a legacy "lunch: " name prefix, then its time. */
export function slotOfMeal(meal: { mealType?: string; name?: string; createdAt?: number }): MealSlot {
  if (isMealSlot(meal.mealType)) return meal.mealType!.toLowerCase() as MealSlot;
  const prefix = /^(breakfast|lunch|dinner|snack):/i.exec(meal.name || "")?.[1];
  if (prefix) return prefix.toLowerCase() as MealSlot;
  const d = new Date(meal.createdAt ?? Date.now());
  return slotForHour(Number.isNaN(d.getTime()) ? new Date().getHours() : d.getHours());
}

/** Plain-language category label for a meal card (replaces "Night restoration" etc.). */
export function plainCategoryLabel(label: string): string {
  const map: Record<string, string> = {
    "EVENING FUEL": "SNACK",
    "NIGHT RESTORATION": "LATE SNACK",
  };
  return map[label] ?? label;
}

export const MAX_MEAL_CALORIES = 5000;
export const MAX_MEAL_GRAMS = 1000;

export type MacroFields = { calories: string; proteinG: string; carbsG: string; fatG: string };

/**
 * Validates typed meal numbers. Returns the macros, or a plain reason the meal can't be saved
 * (shown next to the disabled Save button). Never turns 0 kcal into 1.
 */
export function checkMealFields(fields: MacroFields): { macros: MealMacros; problem: null } | { macros: null; problem: string } {
  const entries = Object.entries(fields) as [keyof MacroFields, string][];
  if (entries.some(([, v]) => !String(v ?? "").trim())) {
    return { macros: null, problem: "Fill in calories, protein, carbs and fat (enter 0 if there's none)." };
  }
  const n = Object.fromEntries(entries.map(([k, v]) => [k, Number(v)])) as unknown as MealMacros;
  if (entries.some(([k]) => !Number.isFinite(n[k]) || n[k] < 0)) {
    return { macros: null, problem: "Use numbers of 0 or more." };
  }
  if (n.calories <= 0) {
    return { macros: null, problem: "Calories must be more than 0. If you didn't eat this, delete the meal instead." };
  }
  if (n.calories > MAX_MEAL_CALORIES) {
    return { macros: null, problem: `That's more than ${MAX_MEAL_CALORIES.toLocaleString("en-IN")} kcal for one meal. Check the number.` };
  }
  if (n.proteinG > MAX_MEAL_GRAMS || n.carbsG > MAX_MEAL_GRAMS || n.fatG > MAX_MEAL_GRAMS) {
    return { macros: null, problem: `Grams look too high for one meal (max ${MAX_MEAL_GRAMS} g). Check the numbers.` };
  }
  return { macros: n, problem: null };
}

/** Keeps fields the edit form doesn't show (fibre etc.) when saving edited macros. */
export function mergeMealMacros(existing: MealMacros | undefined, edited: MealMacros): MealMacros {
  return { ...(existing || {}), ...edited } as MealMacros;
}

export type GoalField = "calories" | "proteinG" | "carbsG" | "fatG";
export const GOAL_RANGES: Record<GoalField, { min: number; max: number; label: string; unit: string }> = {
  calories: { min: 800, max: 8000, label: "Calories", unit: "kcal" },
  proteinG: { min: 0, max: 500, label: "Protein", unit: "g" },
  carbsG: { min: 0, max: 1000, label: "Carbs", unit: "g" },
  fatG: { min: 0, max: 400, label: "Fat", unit: "g" },
};

/** Returns a plain message for the first goal outside its sensible range, or null. */
export function goalsProblem(form: Record<GoalField, string>): string | null {
  for (const key of Object.keys(GOAL_RANGES) as GoalField[]) {
    const { min, max, label, unit } = GOAL_RANGES[key];
    const raw = String(form[key] ?? "").trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value)) return `Enter a number for ${label.toLowerCase()}.`;
    if (value < min || value > max) return `${label} should be between ${min} and ${max} ${unit}.`;
  }
  return null;
}

/** "X kcal left" or "X kcal over"; rounded. */
export function calorieBalance(target: number, eaten: number): { amount: number; over: boolean } {
  const diff = Math.round(target) - Math.round(eaten);
  return diff >= 0 ? { amount: diff, over: false } : { amount: -diff, over: true };
}

export const GENERIC_DISH_PHOTO =
  "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=300&q=75";

/** True only when the dish name matched a specific photo, not the generic plate. */
export function hasDishMatch(name: string): boolean {
  if (!name.trim()) return false;
  return resolveDishThumbnail(name) !== GENERIC_DISH_PHOTO;
}

/**
 * Saves items one by one and reports which failed, so a batch (voice "Log all") can keep
 * the failed ones on screen and show one summary toast.
 */
export async function saveMealBatch<T, R>(
  items: T[],
  save: (item: T) => Promise<R>,
): Promise<{ saved: R[]; failed: T[] }> {
  const saved: R[] = [];
  const failed: T[] = [];
  for (const item of items) {
    try {
      saved.push(await save(item));
    } catch {
      failed.push(item);
    }
  }
  return { saved, failed };
}

/** One toast for a batch: "Logged 3 meals" / "Logged 3 of 4 meals" / failure. */
export function batchSummary(savedCount: number, total: number): { message: string; kind: "success" | "warning" | "error" } {
  if (total > 0 && savedCount === total) {
    return { message: `Logged ${total} ${total === 1 ? "meal" : "meals"}`, kind: "success" };
  }
  if (savedCount === 0) {
    return { message: "Couldn't log your meals. Check your connection and try again.", kind: "error" };
  }
  return { message: `Logged ${savedCount} of ${total} meals. The rest are still here to try again.`, kind: "warning" };
}
