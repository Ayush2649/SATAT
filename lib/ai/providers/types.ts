/**
 * lib/ai/providers/types.ts
 *
 * Core interfaces and types for Stage 1 (Vision) Meal Analysis Providers.
 * All vision providers implement these identical contracts.
 */

export interface MealVisionInput {
  base64: string;
  mimeType: string;
  hint?: string;
  userKey?: string;
  /** Foods this user logs often; only to choose between visually similar options. */
  knownFoods?: string[];
  /** Total time this provider may spend, when it runs inside a fallback chain. */
  budgetMs?: number;
}

export interface MealVisionFoodItem {
  name: string;
  quantity: number;
  unit: string;
  confidence: number;
  /** Other dishes this food could be, when the model was unsure. */
  couldBe?: string[];
}

export interface MealVisionCandidate {
  name: string;
  confidence: "high" | "medium" | "low";
  rawConfidence: number;
}

export interface MealVisionUsage {
  promptTokens: number;
  completionTokens: number;
  thinkingTokens?: number;
  reasoningTokens?: number;
  cachedTokens?: number;
  totalTokens: number;
  latencyMs: number;
  estimatedCostUsd?: number;
  estimatedCostInr?: number;
  costStatus?: string;
}

import type { ApiCallTraceRecord } from "../cost-accounting";

export interface MealVisionResult {
  foods: MealVisionFoodItem[];
  candidates: MealVisionCandidate[];
  visibleItems: string[];
  ambiguity: "low" | "medium" | "high";
  notes: string;
  model: string;
  provider: "gemini" | "deepseek" | "nemotron" | "openai";
  usage: MealVisionUsage;
  calls?: ApiCallTraceRecord[];
  retryBackoffMs?: number;
}

export interface CircuitBreakerState {
  consecutiveFailures: number;
  circuitOpenUntil: number;
  halfOpenInFlight: boolean;
  isOpen: boolean;
}

export interface MealVisionProvider {
  readonly id: "gemini" | "deepseek" | "nemotron" | "openai";
  analyzeMeal(input: MealVisionInput): Promise<MealVisionResult>;
  isCircuitOpen(userKey?: string): boolean;
  recordSuccess(userKey?: string): void;
  recordFailure(userKey?: string): void;
  resetCircuitBreaker(userKey?: string): void;
  getCircuitBreakerState(userKey?: string): CircuitBreakerState;
}

export class PhotoUnavailableError extends Error {
  readonly code = "PHOTO_UNAVAILABLE";
  constructor(message = "Photo scan is busy. Type or speak your meal instead.", options?: { cause?: unknown }) {
    super(message);
    this.name = "PhotoUnavailableError";
    if (options?.cause) {
      (this as any).cause = options.cause;
    }
  }
}

