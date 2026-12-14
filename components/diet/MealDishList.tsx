"use client";

import type { MealEntry } from "@/types";
import { amountLabel, leanerTip, leanerTipText, mealDishes, suspectAmount } from "@/lib/nutrition/dish-breakdown";
import { DishMacroBar, DishMacroText } from "@/components/diet/DishMacroLine";

/** Read-only "By dish" list for a logged meal; renders nothing for meals without dish data. */
export default function MealDishList({ meal }: { meal: Pick<MealEntry, "macros" | "scanReview"> }) {
  const dishes = mealDishes(meal);
  if (dishes.length < 2) return null;
  const tip = leanerTip(dishes);
  return (
    <div className="mt-3 pt-3 border-t border-[#1C1917]/[0.06]">
      <div className="text-xs font-bold text-[#6B645A] tracking-wider uppercase mb-2">By dish</div>
      <ul className="space-y-3" aria-label="Calories and macros by dish">
        {dishes.map(dish => (
          <li key={dish.id} className="text-xs text-[#1C1917]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words">
                <span className="font-semibold">{dish.name}</span>{" "}
                <span className="text-[#6B645A] whitespace-nowrap">{amountLabel(dish)}</span>
                {suspectAmount(dish) && <span className="ml-1.5 text-[#B8432F] font-semibold whitespace-nowrap">Check amount</span>}
              </span>
              <span className="shrink-0 font-bold tabular-nums">{dish.calories} kcal</span>
            </div>
            <DishMacroText dish={dish} className="mt-0.5" />
            <DishMacroBar dish={dish} trackClassName="bg-[#1C1917]/[0.06]" />
          </li>
        ))}
      </ul>
      {tip && (
        <p role="note" className="mt-3 rounded-2xl bg-[#FCFBF9] border border-[#1C1917]/[0.06] px-3 py-2 text-xs leading-relaxed text-[#57534E]">
          <span className="font-semibold text-[#1C1917]">To make this meal leaner:</span> {leanerTipText(tip)}
        </p>
      )}
    </div>
  );
}
