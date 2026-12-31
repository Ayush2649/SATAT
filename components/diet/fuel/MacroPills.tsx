import type { MealMacros } from "@/types";

const MACROS = [["proteinG", "protein", "p"], ["carbsG", "carbs", "c"], ["fatG", "fat", "f"]] as const;

/** Calories and the three macros as small pills, each macro with its own dot. */
export default function MacroPills({ macros }: { macros: Pick<MealMacros, "calories" | "proteinG" | "carbsG" | "fatG"> }) {
  return (
    <span className="fu-pills">
      <span>{Math.round(Number(macros.calories) || 0).toLocaleString("en-IN")} kcal</span>
      {MACROS.map(([key, label, k]) => <span key={key}><i className={`fu-${k}`} aria-hidden="true" />{Math.round(Number(macros[key]) || 0)} g {label}</span>)}
    </span>
  );
}
