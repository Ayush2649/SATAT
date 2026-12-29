import { NextRequest, NextResponse } from "next/server";
import { aiLimitGuard } from "@/lib/ai/usageLimit";
import { AI_FAILED, MAX_DISH_CHARS, readAiRequest } from "@/lib/ai/safeRequest";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { estimateMealMacros } from "@/lib/ai/nutrition-calculator";
import { calculateMealNutrition, resolveFoodItem } from "@/lib/ai/nutrition/calculator";
import { resolveMultiItemFoodAnchors, findFoodAnchor, enforceAtwaterMath, parseQueryPortion } from "@/lib/nutrition/foodAnchors";

export const maxDuration = 30;

const Body = z.object({ dishName: z.string().max(MAX_DISH_CHARS).nullish() });

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const read = await readAiRequest(req, Body, 10_000);
  if (read.response) return read.response;
  const { dishName } = read.data;
  if (!dishName?.trim()) return NextResponse.json({ error: "No dish name" }, { status: 400 });

  try {
    // 1. Fast deterministic multi-item anchor path:
    // e.g. "2 whole eggs with 2 rotis", "100g paneer and 150g rice", "50g soya chunks"
    const isCompoundQuery = /[\s,]+(?:with|and|plus|along with|&|\+)[\s,]+|\s*,\s*/i.test(dishName);

    if (isCompoundQuery) {
      const multiAnchor = resolveMultiItemFoodAnchors(dishName);
      if (multiAnchor && multiAnchor.matched) {
        const spread = Math.max(Math.round(multiAnchor.macros.calories * 0.12), 20);
        return NextResponse.json({
          name:         multiAnchor.name,
          calories:     multiAnchor.macros.calories,
          calorieRange: {
            low: Math.max(0, multiAnchor.macros.calories - spread),
            high: multiAnchor.macros.calories + spread,
          },
          proteinG:     multiAnchor.macros.proteinG,
          carbsG:       multiAnchor.macros.carbsG,
          fatG:         multiAnchor.macros.fatG,
          fiberG:       multiAnchor.macros.fiberG,
          verified:     true,
          source:       "canonical_anchor",
        });
      }
      // If multiAnchor returned null, at least one ingredient is not in food anchors or has complex phrasing.
      // CRITICAL: NEVER do single-food partial matching on compound queries!
      // Fall through directly to Step 3 (LLM multi-item decomposition) to prevent partial-match poisoning.
    } else {
      // 2. Fast deterministic single-food anchor lookup (e.g. "2 rotis" -> 208 kcal, "200 gms paneer" -> 530 kcal)
      const singleAnchor = findFoodAnchor(dishName);
      if (singleAnchor && singleAnchor.matched) {
        const spread = Math.max(Math.round(singleAnchor.macros.calories * 0.12), 20);
        return NextResponse.json({
          name:         singleAnchor.name,
          calories:     singleAnchor.macros.calories,
          calorieRange: {
            low: Math.max(0, singleAnchor.macros.calories - spread),
            high: singleAnchor.macros.calories + spread,
          },
          proteinG:     singleAnchor.macros.proteinG,
          carbsG:       singleAnchor.macros.carbsG,
          fatG:         singleAnchor.macros.fatG,
          fiberG:       singleAnchor.macros.fiberG,
          verified:     true,
          source:       "canonical_anchor",
        });
      }

      // 3. Fallback to ICMR/IFCT verified database
      // The typed amount counts: "400g Sambar" is not one bowl, "3 samosa" is not one piece.
      const { qty, unit, cleanName } = parseQueryPortion(dishName);
      const resolved = resolveFoodItem(cleanName);
      if (resolved) {
        const weighed = unit === "g" || unit === "ml";
        const spoons = unit === "tsp" ? 5 : unit === "tbsp" ? 15 : 0;
        const calc = calculateMealNutrition(
          [{ name: cleanName, quantity: spoons ? qty * spoons : qty, unit: spoons ? "g" : weighed || unit === "bowl" || unit === "cup" ? unit : resolved.defaultUnit }],
          dishName
        );
        return NextResponse.json({
          name:         calc.name,
          calories:     calc.calories,
          calorieRange: calc.calorieRange,
          proteinG:     calc.proteinG,
          carbsG:       calc.carbsG,
          fatG:         calc.fatG,
          fiberG:       calc.fiberG,
          verified:     true,
          source:       "canonical_db",
        });
      }
    }

    // 4. Fallback to LLM macro estimation with multi-item decomposition.
    // Only this step uses one of the user's monthly estimates; the food tables above are free.
    const limited = await aiLimitGuard(session, "estimate");
    if (limited) return limited;
    const macros = await estimateMealMacros(dishName);
    const enforced = enforceAtwaterMath(macros);

    // Response includes point macros plus calorieRange
    return NextResponse.json({
      name:         dishName,
      calories:     enforced.calories,
      calorieRange: macros.calorieRange,
      proteinG:     enforced.proteinG,
      carbsG:       enforced.carbsG,
      fatG:         enforced.fatG,
      fiberG:       macros.fiberG,
      verified:     false,
      source:       "ai_estimate",
    });
  } catch (err: any) {
    console.error("[estimate-meal] AI error:", err?.code, err?.message);
    return NextResponse.json({ error: AI_FAILED }, { status: 500 });
  }
}
