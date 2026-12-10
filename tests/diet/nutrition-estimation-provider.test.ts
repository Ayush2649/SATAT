import { describe, it, expect, vi } from "vitest";
import {
  createNutritionEstimator,
  estimateNutritionWithGroq,
} from "@/lib/ai/nutrition/estimationProvider";

const input = { systemPrompt: "sys", userPrompt: "1. \"Chole\" [quantity: 1 katori]", timeoutMs: 8000 };
const out = (raw: string, provider = "x") => ({
  rawContent: raw,
  usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, latencyMs: 1, estimatedCostUsd: 0 },
  calls: [{ provider, model: "m", feature: "estimateNutrition", attempt: 1, durationMs: 1, outcome: "success" as const, costStatus: "UNKNOWN" as any, costUsd: null, costInr: null }],
});

describe("nutrition estimation provider chain", () => {
  it("uses Groq when DeepSeek has no key, instead of leaving foods unresolved", async () => {
    const deepseek = vi.fn();
    const groq = vi.fn().mockResolvedValue(out('{"items":[]}', "groq"));
    const estimate = createNutritionEstimator({ deepseek, groq, hasDeepSeekKey: () => false });
    const res = await estimate(input);
    expect(deepseek).not.toHaveBeenCalled();
    expect(groq).toHaveBeenCalledOnce();
    expect(res.rawContent).toBe('{"items":[]}');
  });

  it("prefers DeepSeek when configured and does not call Groq on success", async () => {
    const deepseek = vi.fn().mockResolvedValue(out('{"items":[1]}', "deepseek"));
    const groq = vi.fn();
    const estimate = createNutritionEstimator({ deepseek, groq, hasDeepSeekKey: () => true });
    expect((await estimate(input)).rawContent).toBe('{"items":[1]}');
    expect(groq).not.toHaveBeenCalled();
  });

  it("falls back to Groq when DeepSeek throws, with the remaining budget", async () => {
    const deepseek = vi.fn().mockRejectedValue(new Error("circuit open"));
    const groq = vi.fn().mockResolvedValue(out('{"items":[]}', "groq"));
    const estimate = createNutritionEstimator({ deepseek, groq, hasDeepSeekKey: () => true });
    await estimate(input);
    const passed = groq.mock.calls[0][0];
    expect(passed.timeoutMs).toBeLessThanOrEqual(8000);
    expect(passed.timeoutMs).toBeGreaterThanOrEqual(500);
  });

  it("Groq estimator returns the model JSON and tries the second model on failure", async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new Error("rate limited"))
      .mockResolvedValueOnce({ data: { items: [{ foodName: "Chole" }] }, usage: { promptTokens: 5, completionTokens: 6, totalTokens: 11, latencyMs: 1, model: "b" }, raw: "" });
    const res = await estimateNutritionWithGroq(input, { call: call as any, models: ["a", "b"] });
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[1][0].model).toBe("b");
    expect(JSON.parse(res.rawContent).items[0].foodName).toBe("Chole");
    expect(res.calls?.map((c) => c.outcome)).toEqual(["error", "success"]);
  });
});
