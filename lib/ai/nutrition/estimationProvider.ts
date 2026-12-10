/**
 * lib/ai/nutrition/estimationProvider.ts
 *
 * Chooses the text model that estimates nutrition for foods the deterministic
 * database does not know.
 *
 * DeepSeek used to be the only option, but DEEPSEEK_API_KEY is optional in
 * .env.example. Without it every non-database food (anything outside ~73
 * entries) silently became "unresolved" and dropped out of the meal total.
 * GROQ_API_KEY is already required by the rest of the app, so Groq's gpt-oss
 * chain is the fallback: DeepSeek first when configured, then Groq.
 */

import { z } from "zod";
import { callJsonStrict } from "../groq";
import { TEXT_FALLBACK } from "../models";
import {
  estimateNutritionWithDeepSeek,
  type DeepSeekEstimateNutritionInput,
  type DeepSeekEstimateNutritionOutput,
} from "../providers/deepseek";
import type { ApiCallTraceRecord } from "../cost-accounting";

export type NutritionEstimationInput = DeepSeekEstimateNutritionInput;
export type NutritionEstimationOutput = DeepSeekEstimateNutritionOutput;
type ProviderFn = (input: NutritionEstimationInput) => Promise<NutritionEstimationOutput>;

/** Shape-only check; aiEstimator validates every item strictly afterwards. */
const LooseBatchSchema = z.object({ items: z.array(z.unknown()) });

const GROQ_NUTRITION_MAX_TOKENS = 2500;

export async function estimateNutritionWithGroq(
  opts: NutritionEstimationInput,
  deps: { call?: typeof callJsonStrict; models?: string[] } = {},
): Promise<NutritionEstimationOutput> {
  if (!deps.call && !process.env.GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY is not configured on the server.");
  }
  const call = deps.call ?? callJsonStrict;
  const models = (deps.models ?? TEXT_FALLBACK).slice(0, 2);
  const budgetMs = Math.max(500, opts.timeoutMs ?? 15_000);
  const t0 = performance.now();
  const calls: ApiCallTraceRecord[] = [];
  let lastErr: unknown;

  for (let i = 0; i < models.length; i++) {
    const remaining = budgetMs - (performance.now() - t0);
    if (remaining < 500) break;
    const attemptStart = performance.now();
    try {
      const res = await call({
        feature: "estimateNutrition",
        model: models[i],
        messages: [
          { role: "system", content: opts.systemPrompt },
          { role: "user", content: opts.userPrompt },
        ],
        maxTokens: GROQ_NUTRITION_MAX_TOKENS,
        temperature: 0,
        schema: LooseBatchSchema,
        schemaName: "estimate-nutrition",
        timeoutMs: Math.floor(remaining),
      });
      const durationMs = Math.round((performance.now() - attemptStart) * 10) / 10;
      calls.push({
        provider: "groq",
        model: models[i],
        feature: "estimateNutrition",
        attempt: i + 1,
        durationMs,
        outcome: "success",
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        costStatus: "UNKNOWN",
        costUsd: null,
        costInr: null,
      });
      return {
        rawContent: JSON.stringify(res.data),
        usage: {
          promptTokens: res.usage.promptTokens,
          completionTokens: res.usage.completionTokens,
          totalTokens: res.usage.totalTokens,
          latencyMs: durationMs,
          estimatedCostUsd: 0,
          costStatus: "UNKNOWN",
        },
        calls,
      };
    } catch (err) {
      lastErr = err;
      calls.push({
        provider: "groq",
        model: models[i],
        feature: "estimateNutrition",
        attempt: i + 1,
        durationMs: Math.round((performance.now() - attemptStart) * 10) / 10,
        outcome: "error",
        costStatus: "UNKNOWN",
        costUsd: null,
        costInr: null,
      });
      console.warn(`[nutrition] Groq ${models[i]} estimation failed:`, (err as Error)?.message || err);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Groq nutrition estimation failed");
}

/**
 * DeepSeek when DEEPSEEK_API_KEY is set, falling back to Groq on any failure
 * (missing key, circuit open, timeout, bad response) within the same budget.
 */
export function createNutritionEstimator(deps: {
  deepseek?: ProviderFn;
  groq?: ProviderFn;
  hasDeepSeekKey?: () => boolean;
} = {}): ProviderFn {
  const deepseek = deps.deepseek ?? estimateNutritionWithDeepSeek;
  const groq = deps.groq ?? ((input) => estimateNutritionWithGroq(input));
  const hasDeepSeekKey = deps.hasDeepSeekKey ?? (() => Boolean(process.env.DEEPSEEK_API_KEY));

  return async (input) => {
    const t0 = performance.now();
    let deepseekCalls: ApiCallTraceRecord[] = [];
    if (hasDeepSeekKey()) {
      try {
        const out = await deepseek(input);
        if (out.rawContent && out.rawContent.trim()) return out;
        deepseekCalls = out.calls ?? [];
      } catch (err) {
        console.warn("[nutrition] DeepSeek estimation failed, trying Groq:", (err as Error)?.message || err);
      }
    }
    const elapsed = performance.now() - t0;
    const timeoutMs = input.timeoutMs === undefined ? undefined : Math.max(500, input.timeoutMs - elapsed);
    const out = await groq({ ...input, timeoutMs });
    return { ...out, calls: [...deepseekCalls, ...(out.calls ?? [])] };
  };
}

export const estimateNutritionWithBestProvider: ProviderFn = createNutritionEstimator();
