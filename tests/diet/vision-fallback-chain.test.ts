import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import OpenAI from "openai";
import {
  getMealVisionProvider,
  withVisionFallback,
  PhotoUnavailableError,
  type MealVisionProvider,
  type MealVisionResult,
} from "@/lib/ai/providers";
import { analyzeMealWithDeepSeek, resetCircuitBreaker } from "@/lib/ai/providers/deepseek";

vi.mock("openai", () => {
  const createMock = vi.fn();
  const mockOpenAI = vi.fn().mockImplementation(() => ({ chat: { completions: { create: createMock } } }));
  (mockOpenAI as any).createMock = createMock;
  return { default: mockOpenAI };
});

const result = (provider: MealVisionResult["provider"]): MealVisionResult => ({
  foods: [{ name: "Dal", quantity: 150, unit: "g", confidence: 0.9 }],
  candidates: [{ name: "Dal", confidence: "high", rawConfidence: 0.9 }],
  visibleItems: ["Dal ~150g"], ambiguity: "low", notes: "", model: "m", provider,
  usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, latencyMs: 1 },
});

const fake = (id: MealVisionProvider["id"], analyzeMeal: MealVisionProvider["analyzeMeal"]): MealVisionProvider => ({
  id, analyzeMeal,
  isCircuitOpen: () => false, recordSuccess: () => {}, recordFailure: () => {},
  resetCircuitBreaker: () => {},
  getCircuitBreakerState: () => ({ consecutiveFailures: 0, circuitOpenUntil: 0, halfOpenInFlight: false, isOpen: false }),
});

const input = { base64: "x", mimeType: "image/jpeg", userKey: "u", knownFoods: ["Egg Bhurji"] };

describe("vision provider chain (DeepSeek first, Gemini backup)", () => {
  it("returns the primary result and never calls the backup on success", async () => {
    const primary = vi.fn().mockResolvedValue(result("deepseek"));
    const backup = vi.fn();
    const chain = withVisionFallback(fake("deepseek", primary), fake("gemini", backup), { primaryBudgetMs: 15_000 });
    expect((await chain.analyzeMeal(input)).provider).toBe("deepseek");
    expect(primary.mock.calls[0][0]).toMatchObject({ budgetMs: 15_000, knownFoods: ["Egg Bhurji"] });
    expect(backup).not.toHaveBeenCalled();
  });

  it("falls back to the backup with the rest of the shared budget when the primary fails", async () => {
    let clock = 0;
    const primary = vi.fn().mockImplementation(async () => { clock = 6_000; throw new PhotoUnavailableError(); });
    const backup = vi.fn().mockResolvedValue(result("gemini"));
    const chain = withVisionFallback(fake("deepseek", primary), fake("gemini", backup), { totalBudgetMs: 25_000, primaryBudgetMs: 15_000, now: () => clock });
    const res = await chain.analyzeMeal(input);
    expect(res.provider).toBe("gemini");
    expect(backup.mock.calls[0][0]).toMatchObject({ budgetMs: 19_000, knownFoods: ["Egg Bhurji"] });
  });

  it("skips the backup and rethrows when too little time is left", async () => {
    let clock = 0;
    const err = new PhotoUnavailableError("slow");
    const primary = vi.fn().mockImplementation(async () => { clock = 22_000; throw err; });
    const backup = vi.fn();
    const chain = withVisionFallback(fake("deepseek", primary), fake("gemini", backup), { totalBudgetMs: 25_000, now: () => clock });
    await expect(chain.analyzeMeal(input)).rejects.toBe(err);
    expect(backup).not.toHaveBeenCalled();
  });

  it("surfaces the backup's error when both providers fail", async () => {
    const chain = withVisionFallback(
      fake("deepseek", vi.fn().mockRejectedValue(new Error("deepseek 500"))),
      fake("gemini", vi.fn().mockRejectedValue(new PhotoUnavailableError("gemini 429"))),
    );
    await expect(chain.analyzeMeal(input)).rejects.toThrow("gemini 429");
  });
});

describe("provider registry", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("defaults to DeepSeek primary; an explicit name returns a single provider", () => {
    vi.stubEnv("MEAL_VISION_PROVIDER", "");
    vi.stubEnv("MEAL_VISION_FALLBACK_PROVIDER", "");
    expect(getMealVisionProvider().id).toBe("deepseek");
    expect(getMealVisionProvider("gemini").id).toBe("gemini");
  });

  it("uses Gemini when DeepSeek has no key, instead of failing the scan", async () => {
    vi.stubEnv("MEAL_VISION_PROVIDER", "");
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    // Neither key is set here, so the chain must reach Gemini, whose own key check fails.
    await expect(getMealVisionProvider().analyzeMeal(input)).rejects.toThrow(/GEMINI_API_KEY/);
  });

  it("MEAL_VISION_FALLBACK_PROVIDER=none disables the backup", async () => {
    vi.stubEnv("MEAL_VISION_PROVIDER", "deepseek");
    vi.stubEnv("MEAL_VISION_FALLBACK_PROVIDER", "none");
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    await expect(getMealVisionProvider().analyzeMeal(input)).rejects.toThrow(/DEEPSEEK_API_KEY/);
  });
});

describe("DeepSeek prompt and budget", () => {
  let createMock: any;
  beforeEach(() => {
    vi.clearAllMocks();
    resetCircuitBreaker();
    vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
    createMock = (OpenAI as any).createMock;
  });
  afterEach(() => { vi.unstubAllEnvs(); resetCircuitBreaker(); });

  it("sends the user's usual foods to DeepSeek and respects a chain budget", async () => {
    createMock.mockResolvedValueOnce({
      id: "r1",
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ foods: [{ name: "Egg Bhurji", quantity: 120, unit: "g", confidence: 0.9 }], candidates: [{ name: "Egg Bhurji", confidence: 0.9 }], visibleItems: ["Egg bhurji ~120g"], ambiguity: "low", notes: "" }) } }],
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    });
    const res = await analyzeMealWithDeepSeek({ ...input, budgetMs: 9_000 });
    expect(res.provider).toBe("deepseek");
    const [request, options] = createMock.mock.calls[0];
    expect(request.messages[1].content[0].text).toContain("FOODS THIS USER OFTEN LOGS: Egg Bhurji");
    expect(options.timeout).toBeLessThanOrEqual(9_000);
  });
});
