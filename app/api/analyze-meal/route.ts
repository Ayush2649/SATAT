import { includesIngredient } from "@/lib/nutrition/hints";
import { aiLimitGuard, giveBackAiUse } from "@/lib/ai/usageLimit";
import { checkMealImage } from "@/lib/ai/uploadLimits";
import { AI_FAILED } from "@/lib/ai/safeRequest";
import { buildScanInventory } from "@/lib/nutrition/scan-review";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { callJsonStrict } from "@/lib/ai/groq";
import { MODELS, MAX_TOKENS, GROQ_VISION_ENABLED } from "@/lib/ai/models";
import { preprocessMealImage } from "@/lib/ai/image-preprocessing";
import { calculateMealNutrition, InputFoodItem } from "@/lib/ai/nutrition/calculator";
import { routeFoodItems } from "@/lib/ai/nutrition/router";
import { estimateNutritionBatch, mergeRoutedNutrition } from "@/lib/ai/nutrition/aiEstimator";
import {
  getMealVisionProvider,
  PhotoUnavailableError,
} from "@/lib/ai/providers";
import { parsePortionFromText, cleanDishName } from "@/lib/ai/providers/common";
import { foodAlternatives, isSameDish, lookalikeAlternatives, lookalikeNote } from "@/lib/nutrition/lookalikes";
import { applyScanMemory, loadScanMemory, renameInLabels, type MemoryApplication } from "@/lib/nutrition/scanMemory";

export const maxDuration = 30;

// ── Legacy Groq Qwen Vision Schema & Prompts (Kept behind GROQ_VISION_ENABLED) ─

const VisionCandidateSchema = z.object({
  name: z.string().min(1),
  confidence: z.enum(["high", "medium", "low"]),
});

const VisionAnalysisSchema = z.object({
  candidates: z.array(VisionCandidateSchema).min(1).max(3),
  visibleItems: z.array(z.string().min(1)).min(1),
  ambiguity: z.enum(["low", "medium", "high"]),
  notes: z.string(),
});

type VisionAnalysis = z.infer<typeof VisionAnalysisSchema>;

const VISION_SYSTEM_PROMPT = `You are a visual food classifier specializing in Indian cuisine.
Identify dishes and items in the photo. Do NOT calculate macros or calories.

Visual distinction for flatbreads (probability hints, NOT absolutes):
- Stuffing cannot be confirmed from outside visual inspection alone.
- Thick, large, golden-brown with crisp blistered spots suggests paratha.
- Thin, soft, puffed suggests roti.
- Never treat "no visible sheen" as proof of chapati (dry or home-made parathas often lack surface sheen).
- If flatbreads are present, classify ambiguity as at least "medium".

Portion guidelines:
- Give approximate gram weights for each visible item (e.g. "2 rotis ~60g", "rice ~150g", "dal ~120g", "dahi ~100g", "sabzi ~120g") instead of vague units.

Candidates guidelines:
- Candidates must be DISTINCT dishes with different calorie impact.
- Merge synonyms (chapati = roti = phulka). Do NOT return synonyms as separate candidates.
- When flatbread is present, always include at least one alternative candidate with a different calorie class (e.g. if primary candidate is Plain Roti, include Paratha).

Return ONLY raw JSON matching this schema:
{
  "candidates": [{"name": "<distinct dish name>", "confidence": "high"|"medium"|"low"}],
  "visibleItems": ["<item with approximate gram weight, e.g. '2 rotis ~60g', 'dal ~120g'>"],
  "ambiguity": "low"|"medium"|"high",
  "notes": "<short visual deduction note>"
}`;

const VISION_USER_PROMPT = `Identify all visible food items with approximate gram weights and up to 3 distinct candidate dishes with confidence.`;

// ── Candidate Merging & Normalization Helpers ─────────────────────────────────

const FLATBREAD_REGEX = /\b(roti|chapati|chappati|phulka|fulka|paratha|parantha|naan|nan|puri|poori|bhatura|bhatoora|thepla|kulcha)\b/i;

function normalizeDishName(name: string): string {
  return name
    .replace(/\b(chapati|chappati|phulka|fulka)\b/gi, "Roti")
    .replace(/\bcurd\b/gi, "Dahi")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeCandidates(
  candidates: { name: string; confidence: "high" | "medium" | "low" }[],
  hasFlatbread: boolean
): { name: string; confidence: "high" | "medium" | "low" }[] {
  const seen = new Set<string>();
  const merged: { name: string; confidence: "high" | "medium" | "low" }[] = [];

  for (const c of candidates) {
    const normalized = normalizeDishName(c.name);
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push({ name: normalized, confidence: c.confidence });
    }
  }

  // When flatbread is present, ensure there is at least one alternative from a different calorie class
  if (hasFlatbread && merged.length > 0) {
    const hasParatha = merged.some((c) => /paratha|parantha/i.test(c.name));
    const hasRoti = merged.some((c) => /\broti\b/i.test(c.name));

    // Extract accompaniments if any (e.g. "with Dahi")
    const matchWith = merged[0].name.match(/with\s+(.+)$/i);
    const suffix = matchWith ? ` with ${matchWith[1]}` : "";

    if (hasRoti && !hasParatha) {
      merged.push({ name: `Aloo Paratha${suffix}`, confidence: "medium" });
    } else if (hasParatha && !hasRoti) {
      merged.push({ name: `Plain Roti${suffix}`, confidence: "medium" });
    }
  }

  return merged.slice(0, 3);
}

// ── Route ─────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "We couldn't read that photo. Please try again." }, { status: 400 });
  const { imageBase64, mimeType, hint } = body as {
    imageBase64: string;
    mimeType: string;
    hint?: string;
  };

  const uploadProblem = checkMealImage({ imageBase64, mimeType, hint });
  if (uploadProblem) return NextResponse.json({ error: uploadProblem.error }, { status: uploadProblem.status });

  const limited = await aiLimitGuard(session, "scan");
  if (limited) return limited;

  const userId = (session?.user as any)?.id || session?.user?.email || "anonymous";

  const tServer0 = performance.now();
  // Past reviewed scans, read while the image is preprocessed. Best effort, bounded.
  const memoryPromise = loadScanMemory((session?.user as any)?.id);

  // Server-side image preprocessing & downscaling
  let scaledBase64 = imageBase64;
  let scaledMime = mimeType;
  const tPrep0 = performance.now();
  try {
    const preprocessed = await preprocessMealImage(imageBase64, mimeType, { maxDimension: Number(process.env.MEAL_SCAN_MAX_DIMENSION) || 1536 });
    scaledBase64 = preprocessed.base64;
    scaledMime = preprocessed.mimeType;
  } catch (prepErr: any) {
    console.warn("[analyze-meal] Preprocessing warning, using raw buffer:", prepErr?.message);
  }
  const imagePrepMs = performance.now() - tPrep0;

  try {
    let visionData: {
      foods: { name: string; quantity: number; unit: string; confidence: number; couldBe?: string[] }[];
      candidates: { name: string; confidence: "high" | "medium" | "low" }[];
      visibleItems: string[];
      ambiguity: "low" | "medium" | "high";
      notes: string;
    };
    let visionResultRaw: any = null;

    const tVision0 = performance.now();
    if (GROQ_VISION_ENABLED) {
      // ── Optional Groq Qwen Vision Path (behind GROQ_VISION_ENABLED flag) ──
      const userPromptText =
        hint && hint.trim()
          ? `${VISION_USER_PROMPT}\nUSER HINT: "${hint.trim()}" (Take this into account if compatible with the image)`
          : VISION_USER_PROMPT;

      const visionResult = await callJsonStrict({
        model: MODELS.analyzeMeal,
        messages: [
          { role: "system", content: VISION_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: userPromptText },
              {
                type: "image_url",
                image_url: { url: `data:${scaledMime};base64,${scaledBase64}` },
              },
            ] as any,
          },
        ],
        maxTokens: MAX_TOKENS.analyzeMeal,
        temperature: 0,
        schema: VisionAnalysisSchema,
        schemaName: "analyze-meal-vision",
        feature: "analyzeMeal",
      });
      visionResultRaw = visionResult;
      visionData = {
        foods: visionResult.data.visibleItems.map((item) => {
          const portion = parsePortionFromText(item);
          const name =
            cleanDishName(
              item
                .replace(
                  /(?:~|approx\.?|about)?\s*\d+(?:\.\d+)?\s*(?:(?:-|to)\s*\d+(?:\.\d+)?\s*)?(?:g|grams?|ml|milliliters?|katori|bowl|plate|cup|glass|piece|pieces|slice|slices|tbsp|tsp|serving|servings)\b/gi,
                  ""
                )
                .replace(/[()]/g, "")
                .trim()
            ) || cleanDishName(item);
          return {
            name,
            quantity: portion?.quantity ?? 1,
            unit: portion?.unit ?? "serving",
            confidence: 0.6,
          };
        }),
        candidates: visionResult.data.candidates,
        visibleItems: visionResult.data.visibleItems,
        ambiguity: visionResult.data.ambiguity,
        notes: visionResult.data.notes,
      };
    } else {
      // ── Stage 1 Vision Path: DeepSeek first, Gemini backup (lib/ai/providers) ─
      const provider = getMealVisionProvider();
      const { knownFoods } = await memoryPromise;
      const visionResult = await provider.analyzeMeal({
        base64: scaledBase64,
        mimeType: scaledMime,
        hint,
        userKey: userId,
        knownFoods,
      });
      visionResultRaw = visionResult;

      visionData = {
        foods: visionResult.foods,
        candidates: visionResult.candidates,
        visibleItems: visionResult.visibleItems,
        ambiguity: visionResult.ambiguity,
        notes: visionResult.notes,
      };
    }
    const visionProviderMs = performance.now() - tVision0;

    // Non-Food guardrail check
    const isNonFood =
      visionData.candidates.some((c) => /no food|not food|non-food|no edible/i.test(c.name)) ||
      (visionData.foods.length === 0 && visionData.visibleItems.length === 0);

    if (isNonFood) {
      const stageTimings = {
        imagePrepMs: Math.round(imagePrepMs * 10) / 10,
        visionProviderMs: Math.round(visionProviderMs * 10) / 10,
        dbLookupMs: 0,
        nutritionEstimationMs: 0,
        nutritionCalcMs: 0,
        totalServerMs: Math.round((performance.now() - tServer0) * 10) / 10,
        retryBackoffMs: Math.round((visionResultRaw?.retryBackoffMs ?? 0) * 10) / 10,
      };
      const apiCalls = [...(visionResultRaw?.calls || [])];

      return NextResponse.json({
        name: "No Food Detected",
        calories: 0,
        calorieRange: { low: 0, high: 0 },
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        fiberG: 0,
        confidence: "high",
        notes: visionData.notes || "No edible food or drink detected in image.",
        candidates: [{ name: "No Food Detected", confidence: "high" }],
        visibleItems: [],
        ambiguity: "low",
        foods: [],
        unknownFoods: [],
        allFoodsVerified: true,
        requiresManualReview: false,
        hasUnresolvedItems: false,
        unresolvedCount: 0,
        estimatedCount: 0,
        verifiedCount: 0,
        hasIncompleteNutrition: false,
        noFoodDetected: true,
        timings: stageTimings,
        calls: apiCalls,
      });
    }

    // Flatbread rule: check visible items and candidates for flatbread presence
    const hasFlatbread =
      visionData.visibleItems.some((i) => FLATBREAD_REGEX.test(i)) ||
      visionData.candidates.some((c) => FLATBREAD_REGEX.test(c.name));

    let ambiguity = visionData.ambiguity;
    let needsClarification:
      | { type: string; options: string[] }
      | undefined = undefined;

    if (hasFlatbread) {
      // If flatbread is present, set ambiguity to at least "medium"
      if (ambiguity === "low") ambiguity = "medium";

      const userSuppliedHint = Boolean(hint && hint.trim() && FLATBREAD_REGEX.test(hint));
      if (!userSuppliedHint) {
        needsClarification = {
          type: "flatbread",
          options: [
            "Plain roti",
            "Aloo paratha",
            "Other stuffed paratha",
            "Plain paratha",
            "Puri/Bhatura",
            "Naan",
          ],
        };
      }
    }

    // Merge synonyms and guarantee distinct calorie class alternative
    const distinctCandidates = mergeCandidates(visionData.candidates, hasFlatbread);
    const primaryCandidate =
      distinctCandidates[0] || { name: "Indian Meal", confidence: "medium" as const };

    // Stage 2: Nutrition Routing & AI Estimation Fallback
    const nutritionFoods: InputFoodItem[] =
      visionData.foods && visionData.foods.length > 0
        ? [...visionData.foods]
        : [];

    // Incorporate user hint add-ons cleanly into nutritionFoods if not already detected
    const userHintLower = (hint || "").trim().toLowerCase();
    const finalVisibleItems = [...visionData.visibleItems];

    if (userHintLower) {
      if (includesIngredient(userHintLower, "whey|protein\\s+scoop|protein\\s+powder")) {
        const hasWhey = nutritionFoods.some((f) => /whey|protein\s+powder/i.test(f.name));
        if (!hasWhey) {
          nutritionFoods.push({ name: "Whey Protein Isolate", quantity: 30, unit: "g" });
          if (!finalVisibleItems.some((v) => /whey/i.test(v))) {
            finalVisibleItems.push("Whey protein ~30 g");
          }
        }
      }

      if (includesIngredient(userHintLower, "ghee|desi\\s+ghee")) {
        const hasGhee = nutritionFoods.some((f) => /\bghee\b/i.test(f.name));
        if (!hasGhee) {
          nutritionFoods.push({ name: "Desi Ghee", quantity: 5, unit: "g" });
          if (!finalVisibleItems.some((v) => /\bghee\b/i.test(v))) {
            finalVisibleItems.push("Ghee ~5 g");
          }
        }
      }

      if (includesIngredient(userHintLower, "(?:boiled\\s+|whole\\s+)?egg")) {
        const hasEgg = nutritionFoods.some((f) => /\b(egg|boiled\s+egg)\b/i.test(f.name));
        if (!hasEgg) {
          nutritionFoods.push({ name: "Whole Egg (Boiled)", quantity: 1, unit: "piece" });
          if (!finalVisibleItems.some((v) => /\begg\b/i.test(v))) {
            finalVisibleItems.push("Boiled egg ~50 g");
          }
        }
      }

      if (/\b(home[- ]cooked|low\s+oil|homemade)\b/i.test(userHintLower)) {
        if (!finalVisibleItems.some((v) => /home[- ]cooked/i.test(v))) {
          finalVisibleItems.push("Home-cooked (low oil)");
        }
      }
    }

    // Apply the user's own past corrections (renames, usual gram portions) before pricing.
    const memory = await memoryPromise;
    const remembered = applyScanMemory(nutritionFoods, memory);
    nutritionFoods.splice(0, nutritionFoods.length, ...remembered.foods);
    const labelsAfterMemory = renameInLabels(finalVisibleItems, remembered.applied, nutritionFoods);
    finalVisibleItems.splice(0, finalVisibleItems.length, ...labelsAfterMemory);
    const memoryByComponent: Record<string, MemoryApplication> = {};
    remembered.applied.forEach((applied, index) => {
      if (applied.memoryNote) memoryByComponent[`scan-${index}`] = applied;
    });

    const tDb0 = performance.now();
    const inventory = buildScanInventory(nutritionFoods, finalVisibleItems, parsePortionFromText);
    const routed = routeFoodItems(inventory.foods);
    const dbLookupMs = performance.now() - tDb0;

    const tEst0 = performance.now();
    const estimatedMap = routed.aiEligible.length > 0
      ? await estimateNutritionBatch(routed.aiEligible, { userKey: userId, timeoutMs: Math.max(500, Math.min(10000, 28000 - (performance.now() - tServer0))) })
      : new Map();
    const nutritionEstimationMs = performance.now() - tEst0;

    const finalFoods = mergeRoutedNutrition(routed, estimatedMap);

    const tCalc0 = performance.now();
    const nutritionResult = calculateMealNutrition(finalFoods, primaryCandidate.name);
    const nutritionCalcMs = performance.now() - tCalc0;

    // Apply home-cooked modifier fat reduction if specified in hint
    let finalCalories = nutritionResult.calories;
    let finalFatG = nutritionResult.fatG;
    // "Home cooked" is context, not evidence for subtracting oil or calories.

    const totalServerMs = performance.now() - tServer0;

    const retryBackoffMs =
      (visionResultRaw?.retryBackoffMs ?? 0) +
      ((estimatedMap as any)?.retryBackoffMs ?? 0);

    const stageTimings = {
      imagePrepMs: Math.round(imagePrepMs * 10) / 10,
      visionProviderMs: Math.round(visionProviderMs * 10) / 10,
      dbLookupMs: Math.round(dbLookupMs * 10) / 10,
      nutritionEstimationMs: Math.round(nutritionEstimationMs * 10) / 10,
      nutritionCalcMs: Math.round(nutritionCalcMs * 10) / 10,
      totalServerMs: Math.round(totalServerMs * 10) / 10,
      retryBackoffMs: Math.round(retryBackoffMs * 10) / 10,
    };

    const apiCalls = [
      ...(visionResultRaw?.calls || []),
      ...((estimatedMap as any)?.calls || []),
    ];

    try {
      console.info(
        JSON.stringify({
          type: "meal_analysis_trace",
          dish: primaryCandidate.name,
          timings: stageTimings,
          apiCallCount: apiCalls.length,
          apiCalls,
        })
      );
    } catch {}

    // Lookalike question: a close second dish is offered on the main dish instead of logged silently.
    const alternatives = lookalikeAlternatives(primaryCandidate.name, distinctCandidates, nutritionResult.items.map(food => food.name));
    const mainItems = nutritionResult.items.filter(food => isSameDish(food.name, primaryCandidate.name));
    const mainDish = alternatives.length ? (mainItems.length === 1 ? mainItems[0] : nutritionResult.items.length === 1 ? nutritionResult.items[0] : undefined) : undefined;

    // Every other unsure dish offers the photo model's own second guesses, unless the user's past correction named it.
    const plateNames = nutritionResult.items.map(food => food.name);
    const choicesByComponent: Record<string, string[]> = {};
    for (const food of inventory.foods as (InputFoodItem & { componentId: string; couldBe?: string[] })[]) {
      const choices = memoryByComponent[food.componentId] ? [] : foodAlternatives(food, plateNames);
      if (choices.length) choicesByComponent[food.componentId] = choices;
    }
    const choicesFor = (food: (typeof nutritionResult.items)[number]) =>
      food === mainDish ? alternatives : (food.componentId && choicesByComponent[food.componentId]) || [];

    // Response preserves all fields required by DietPage.tsx frontend, enriched with candidate & range details
    return NextResponse.json({
      name: primaryCandidate.name,
      calories: finalCalories,
      calorieRange: nutritionResult.calorieRange,
      proteinG: nutritionResult.proteinG,
      carbsG: nutritionResult.carbsG,
      fatG: finalFatG,
      fiberG: nutritionResult.fiberG,
      confidence: primaryCandidate.confidence,
      notes: visionData.notes,
      candidates: distinctCandidates,
      visibleItems: finalVisibleItems,
      ambiguity,
      foods: nutritionResult.items.map(food => ({
        ...food,
        ...(food.componentId && inventory.reviewNotes[food.componentId] ? { reviewNote: inventory.reviewNotes[food.componentId] } : {}),
        ...(choicesFor(food).length ? { alternatives: choicesFor(food), reviewNote: [lookalikeNote(food.name, choicesFor(food)), food.componentId ? inventory.reviewNotes[food.componentId] : ""].filter(Boolean).join(" ") } : {}),
        ...(food.componentId && memoryByComponent[food.componentId] ? memoryByComponent[food.componentId] : {}),
      })),
      reviewSuggestions: inventory.suggestions,
      unknownFoods: nutritionResult.unknownFoods,
      allFoodsVerified: nutritionResult.allFoodsVerified,
      requiresManualReview: true,
      hasUnresolvedItems: nutritionResult.hasUnresolvedItems,
      unresolvedCount: nutritionResult.unresolvedCount,
      estimatedCount: nutritionResult.estimatedCount,
      verifiedCount: nutritionResult.verifiedCount,
      hasIncompleteNutrition: nutritionResult.hasIncompleteNutrition || inventory.suggestions.length > 0,
      hasInventoryAmbiguity: inventory.suggestions.length > 0 || Object.keys(inventory.reviewNotes).length > 0,
      totalLabel: (nutritionResult.hasIncompleteNutrition || inventory.suggestions.length > 0) ? "Known-food subtotal" : "Estimated total — review every component",
      recognitionVerified: false,
      portionBasis: "photo_estimate",
      uncertainty: "Not calibrated; ingredients, oil and portion mass need confirmation",
      inventoryReconciled: true,
      timings: stageTimings,
      calls: apiCalls,
      ...(needsClarification ? { needsClarification } : {}),
    });
  } catch (err: any) {
    console.error("[analyze-meal] AI error:", err?.code, err?.message);
    // The user got no result, so this scan does not use up their month.
    try { await giveBackAiUse(session, "scan"); } catch { /* The error below still has to reach the user. */ }

    // Typed error PHOTO_UNAVAILABLE: UI prompts user to type or speak meal instead
    if (err instanceof PhotoUnavailableError || err?.code === "PHOTO_UNAVAILABLE" || err?.message?.includes("PHOTO_UNAVAILABLE")) {
      return NextResponse.json(
        {
          error: "PHOTO_UNAVAILABLE",
          message: "Photo scan is busy. Type or speak your meal instead.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      { error: AI_FAILED },
      { status: 500 }
    );
  }
}
