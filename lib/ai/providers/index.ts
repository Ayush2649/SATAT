/**
 * lib/ai/providers/index.ts
 *
 * Provider Registry and Factory for Stage 1 (Vision) Meal Analysis.
 *
 * Default: DeepSeek first, Gemini as the automatic backup. DeepSeek is the
 * paid, topped-up account; Gemini runs on a quota that returns 429 after a few
 * scans, so it is kept for when DeepSeek fails.
 *
 * Environment:
 *   MEAL_VISION_PROVIDER           primary: deepseek (default) | gemini | nemotron | openai
 *   MEAL_VISION_FALLBACK_PROVIDER  backup:  gemini (default) | deepseek | nemotron | openai | none
 *   MEAL_VISION_PRIMARY_BUDGET_MS  time the primary may use before the backup gets the rest (default 12000)
 *
 * Passing a provider name explicitly (getMealVisionProvider("openai")) returns
 * that single provider with no backup, so evaluation scripts stay deterministic.
 */

import { MealVisionInput, MealVisionProvider, MealVisionResult } from "./types";
import { geminiVisionProvider, analyzeMealWithGemini } from "./gemini";
import { deepseekVisionProvider } from "./deepseek";
import { nemotronVisionProvider } from "./nemotron";
import { openaiVisionProvider } from "./openai";

export * from "./types";
export { geminiVisionProvider, analyzeMealWithGemini } from "./gemini";
export { deepseekVisionProvider, analyzeMealWithDeepSeek, estimateNutritionWithDeepSeek } from "./deepseek";
export { nemotronVisionProvider, analyzeMealWithNemotron } from "./nemotron";
export { openaiVisionProvider, analyzeMealWithOpenAI } from "./openai";

type ProviderId = MealVisionProvider["id"];

export const DEFAULT_MEAL_VISION_PROVIDER: ProviderId = "deepseek";
export const DEFAULT_MEAL_VISION_FALLBACK: ProviderId = "gemini";
/** Shared deadline for the whole chain, inside the route's 30 s maxDuration. */
export const VISION_CHAIN_BUDGET_MS = 25_000;
/** Scans normally finish in 6-8 s, so a stalled one is dropped while a full second try still fits. */
const DEFAULT_PRIMARY_BUDGET_MS = 12_000;
/** The backup is skipped when less than this is left; a rushed call would just time out. */
const MIN_FALLBACK_BUDGET_MS = 4_000;

function providerById(id: string): MealVisionProvider | null {
  switch (id) {
    case "deepseek":
      return deepseekVisionProvider;
    case "nemotron":
      return nemotronVisionProvider;
    case "openai":
      return openaiVisionProvider;
    case "gemini":
      // Resolved at call time so tests can mock analyzeMealWithGemini.
      return { ...geminiVisionProvider, analyzeMeal: (opts) => analyzeMealWithGemini(opts) };
    default:
      return null;
  }
}

function primaryBudgetMs(): number {
  const raw = Number(process.env.MEAL_VISION_PRIMARY_BUDGET_MS);
  return Number.isFinite(raw) && raw >= 3_000 ? Math.min(raw, VISION_CHAIN_BUDGET_MS) : DEFAULT_PRIMARY_BUDGET_MS;
}

/**
 * Tries `primary`, then `fallback` with whatever is left of the shared budget.
 * Any primary failure (missing key, 429, circuit open, timeout, bad JSON)
 * triggers the backup. If both fail and time is left, the primary gets one more
 * try: a stalled call is usually a one-off, while the backup is often out of
 * quota. If that fails too, the backup's error is thrown.
 */
export function withVisionFallback(
  primary: MealVisionProvider,
  fallback: MealVisionProvider,
  opts: { totalBudgetMs?: number; primaryBudgetMs?: number; now?: () => number } = {},
): MealVisionProvider {
  const now = opts.now ?? (() => performance.now());
  const total = opts.totalBudgetMs ?? VISION_CHAIN_BUDGET_MS;

  return {
    ...primary,
    async analyzeMeal(input: MealVisionInput): Promise<MealVisionResult> {
      const t0 = now();
      const callerBudget = Math.min(total, input.budgetMs ?? total);
      const firstBudget = Math.min(opts.primaryBudgetMs ?? primaryBudgetMs(), callerBudget);
      try {
        return await primary.analyzeMeal({ ...input, budgetMs: firstBudget });
      } catch (primaryErr) {
        const remaining = callerBudget - (now() - t0);
        console.warn(
          `[ai/vision] ${primary.id} failed (${(primaryErr as Error)?.message || primaryErr}); ` +
            (remaining >= MIN_FALLBACK_BUDGET_MS ? `trying ${fallback.id} with ${Math.round(remaining)}ms.` : "no time left for backup."),
        );
        if (remaining < MIN_FALLBACK_BUDGET_MS) throw primaryErr;
        try {
          return await fallback.analyzeMeal({ ...input, budgetMs: Math.floor(remaining) });
        } catch (backupErr) {
          const left = callerBudget - (now() - t0);
          if (left < MIN_FALLBACK_BUDGET_MS) throw backupErr;
          console.warn(`[ai/vision] ${fallback.id} failed too; trying ${primary.id} once more with ${Math.round(left)}ms.`);
          try {
            return await primary.analyzeMeal({ ...input, budgetMs: Math.floor(left) });
          } catch {
            throw backupErr;
          }
        }
      }
    },
  };
}

/**
 * Returns the configured Meal Vision Provider (DeepSeek with Gemini backup by default).
 */
export function getMealVisionProvider(providerName?: string): MealVisionProvider {
  if (providerName) {
    return providerById(providerName.trim().toLowerCase()) ?? providerById(DEFAULT_MEAL_VISION_PROVIDER)!;
  }

  const primaryId = (process.env.MEAL_VISION_PROVIDER || DEFAULT_MEAL_VISION_PROVIDER).trim().toLowerCase();
  const primary = providerById(primaryId) ?? providerById(DEFAULT_MEAL_VISION_PROVIDER)!;

  const fallbackId = (process.env.MEAL_VISION_FALLBACK_PROVIDER || DEFAULT_MEAL_VISION_FALLBACK).trim().toLowerCase();
  const fallback = fallbackId === "none" || fallbackId === primary.id ? null : providerById(fallbackId);

  return fallback ? withVisionFallback(primary, fallback) : primary;
}
