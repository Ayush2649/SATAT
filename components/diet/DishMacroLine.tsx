import { cn } from "@/lib/utils";
import type { DishMacros } from "@/lib/nutrition/dish-breakdown";

/** "4 g protein · 42 g carbs · 0 g fat", each macro in its own colour. */
export function DishMacroText({ dish, className }: { dish: Pick<DishMacros, "proteinG" | "carbsG" | "fatG">; className?: string }) {
  return (
    <span className={cn("block text-xs tabular-nums", className)}>
      <span className="macro-text-protein font-semibold">{dish.proteinG} g protein</span>
      <span aria-hidden> · </span>
      <span className="macro-text-carbs font-semibold">{dish.carbsG} g carbs</span>
      <span aria-hidden> · </span>
      <span className="macro-text-fat font-semibold">{dish.fatG} g fat</span>
    </span>
  );
}

/** Bar as wide as the dish's share of the meal, split by where its calories come from. */
export function DishMacroBar({ dish, trackClassName }: { dish: Pick<DishMacros, "proteinG" | "carbsG" | "fatG" | "share">; trackClassName?: string }) {
  const parts = [
    { key: "protein", kcal: dish.proteinG * 4 },
    { key: "carbs", kcal: dish.carbsG * 4 },
    { key: "fat", kcal: dish.fatG * 9 },
  ];
  const total = parts.reduce((sum, part) => sum + part.kcal, 0);
  return (
    <span aria-hidden="true" className={cn("mt-1.5 block h-1.5 overflow-hidden rounded-full", trackClassName)}>
      <span className="flex h-full overflow-hidden rounded-full" style={{ width: `${Math.max(4, Math.round(dish.share * 100))}%` }}>
        {total > 0
          ? parts.filter(part => part.kcal > 0).map(part => <span key={part.key} className={`macro-bar-${part.key} h-full`} style={{ width: `${(part.kcal / total) * 100}%` }} />)
          : <span className="macro-bar-protein h-full w-full opacity-40" />}
      </span>
    </span>
  );
}
