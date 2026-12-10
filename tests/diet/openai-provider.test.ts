import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeMealWithOpenAI, openaiVisionProvider } from "@/lib/ai/providers/openai";
import { getMealVisionProvider, PhotoUnavailableError } from "@/lib/ai/providers";

const inventory = { foods: [{ name: "other: Boiled Egg", quantity: 3, unit: "pieces", confidence: .95 }],
  candidates: [{ name: "Egg plate", confidence: .9 }], visibleItems: ["3 eggs"], ambiguity: "low", notes: "Check portions." };
const payload = (text = JSON.stringify(inventory), status = "completed") => ({ id: "test-request", status,
  output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text }] }],
  usage: { input_tokens: 1000, output_tokens: 100, total_tokens: 1100 } });
const respond = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

describe("opt-in OpenAI vision", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset();
    vi.stubEnv("OPENAI_API_KEY", "test-secret"); vi.stubEnv("OPENAI_VISION_MODEL", "gpt-6.2-sol");
    vi.stubEnv("MEAL_VISION_PROVIDER", "deepseek"); openaiVisionProvider.resetCircuitBreaker();
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); openaiVisionProvider.resetCircuitBreaker(); });

  it("keeps the selected provider and default unchanged until explicitly selected", () => {
    expect(getMealVisionProvider().id).toBe("deepseek");
    expect(getMealVisionProvider("openai").id).toBe("openai");
    vi.stubEnv("MEAL_VISION_PROVIDER", "");
    expect(getMealVisionProvider().id).toBe("deepseek");
  });

  it("sends an image and shared prompt, disables storage and parses real Responses envelopes", async () => {
    fetchMock.mockResolvedValueOnce(respond(payload()));
    const result = await analyzeMealWithOpenAI({ base64: "photo", mimeType: "image/jpeg", userKey: "isolated" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    const request = JSON.parse(options.body);
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(request).toMatchObject({ store: false, model: "gpt-6.2-sol", text: { format: { strict: true, type: "json_schema" } } });
    expect(request.instructions).toContain("Do NOT calculate macros");
    expect(request.input[0].content[1]).toEqual({ type: "input_image", image_url: "data:image/jpeg;base64,photo", detail: "high" });
    expect(result.foods).toEqual([{ name: "Boiled Egg", quantity: 3, unit: "piece", confidence: .95 }]);
    expect(result.usage).toMatchObject({ promptTokens: 1000, completionTokens: 100, totalTokens: 1100, costStatus: "ESTIMATED_FROM_USAGE" });
    expect(result.calls?.[0]).toMatchObject({ provider: "openai", outcome: "success", requestId: "test-request" });
  });

  it.each([payload("{}"), payload('{"foods":['), payload(JSON.stringify(inventory), "incomplete"),
    { ...payload(), output: [{ type: "message", content: [{ type: "refusal", refusal: "Cannot process" }] }] }
  ])("rejects empty, malformed, incomplete and refused outputs without hidden retries", async value => {
    fetchMock.mockResolvedValueOnce(respond(value));
    await expect(analyzeMealWithOpenAI({ base64: "photo", mimeType: "image/jpeg" })).rejects.toBeInstanceOf(PhotoUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not expose provider error bodies or send an image without a key", async () => {
    fetchMock.mockResolvedValueOnce(respond({ error: { message: "test-secret and private image" } }, 429));
    await expect(analyzeMealWithOpenAI({ base64: "photo", mimeType: "image/jpeg" })).rejects.toThrow("Photo scan is busy");
    vi.stubEnv("OPENAI_API_KEY", "");
    await expect(analyzeMealWithOpenAI({ base64: "photo", mimeType: "image/jpeg" })).rejects.toThrow("not configured");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("aborts the bounded request and isolates circuit failures from other users", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new Error("aborted")));
      }));
      const assertion = expect(analyzeMealWithOpenAI({ base64: "photo", mimeType: "image/jpeg", userKey: "a" })).rejects.toThrow(PhotoUnavailableError);
      await vi.advanceTimersByTimeAsync(25_000); await assertion;
      expect(openaiVisionProvider.getCircuitBreakerState("a").consecutiveFailures).toBe(1);
      expect(openaiVisionProvider.getCircuitBreakerState("b").consecutiveFailures).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("accepts an explicit non-food result and leaves unknown-model pricing unknown", async () => {
    vi.stubEnv("OPENAI_VISION_MODEL", "unpriced-model");
    fetchMock.mockResolvedValueOnce(respond(payload(JSON.stringify({ foods: [], candidates: [{ name: "No Food Detected", confidence: .99 }] }))));
    const result = await analyzeMealWithOpenAI({ base64: "photo", mimeType: "image/jpeg" });
    expect(result.foods).toEqual([]); expect(result.usage.estimatedCostUsd).toBeUndefined();
    expect(result.calls?.[0].costUsd).toBeNull();
  });
});
