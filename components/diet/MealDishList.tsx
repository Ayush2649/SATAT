"use client";

import type { MealEntry } from "@/types";
import { leanerTip, leanerTipText, mealDishes } from "@/lib/nutrition/dish-breakdown";

/** Read-only "By dish" list for a logged meal; renders nothing for meals without dish data. */
export default function MealDishList({ meal }: { meal: Pick<MealEntry, "macros" | "scanReview"> }) {
  const dishes = mealDishes(meal);
  if (dishes.length < 2) return null;
  const tip = leanerTip(dishes);
  return (
    <div className="mt-3 pt-3 border-t border-[#1C1917]/[0.06]">
      <div className="text-xs font-bold text-[#6B645A] tracking-wider uppercase mb-2">By dish</div>
      <ul className="space-y-2" aria-label="Calories and macros by dish">
        {dishes.map(dish => (
          <li key={dish.id} className="text-xs text-[#1C1917]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words"><span className="font-semibold">{dish.name}</span> <span className="text-[#6B645A]">{dish.amount} {dish.unit}</span></span>
              <span className="shrink-0 font-bold tabular-nums">{dish.calories} kcal</span>
            </div>
            <div className="text-[#6B645A] tabular-nums">{dish.proteinG} g protein · {dish.carbsG} g carbs · {dish.fatG} g fat</div>
            <div aria-hidden="true" className="mt-1 h-1 rounded-full bg-[#1C1917]/[0.06]">
              <div className="h-1 rounded-full bg-[#2D6A4F]" style={{ width: `${Math.max(4, Math.round(dish.share * 100))}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {tip && <p role="note" className="mt-3 rounded-2xl bg-[#FCFBF9] border border-[#1C1917]/[0.06] px-3 py-2 text-xs text-[#44403C]"><span className="font-semibold">To make this meal leaner:</span> {leanerTipText(tip)}</p>}
    </div>
  );
}
