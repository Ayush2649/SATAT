/** Opt-in vision alternative. Uses the same image, prompt and parser as DeepSeek.
 * Direct Responses HTTP avoids upgrading the application's older OpenAI SDK.
 * No automatic provider fallback, request storage, or hidden SDK retries. */
import type { MealVisionInput, MealVisionProvider, MealVisionResult } from "./types";
import { PhotoUnavailableError } from "./types";
import { cleanDishName, computeEffectiveAmbiguity, createUserCircuitBreaker,
  parseVisionJsonWithDefaults, STATIC_INSTRUCTIONS_AND_VOCAB, VISION_SYSTEM_PROMPT } from "./common";
import { calculateApiCost } from "../cost-accounting";

const circuit = createUserCircuitBreaker("openai");
const object = (properties: Record<string, unknown>) => ({ type: "object", properties,
  required: Object.keys(properties), additionalProperties: false });
const confidence = { type: "number", minimum: 0, maximum: 1 };
const schema = object({
  foods: { type: "array", items: object({ name: { type: "string", minLength: 1 },
    quantity: { type: "number", minimum: .1 }, unit: { type: "string" }, confidence }) },
  candidates: { type: "array", items: object({ name: { type: "string", minLength: 1 }, confidence }) },
  visibleItems: { type: "array", items: { type: "string" } },
  ambiguity: { type: "string", enum: ["low", "medium", "high"] }, notes: { type: "string" },
});

export async function analyzeMealWithOpenAI(input: MealVisionInput): Promise<MealVisionResult> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new PhotoUnavailableError("OPENAI_API_KEY is not configured on the server.");
  const userKey = input.userKey || "global";
  if (circuit.isCircuitOpen(userKey)) throw new PhotoUnavailableError();
  const model = process.env.OPENAI_VISION_MODEL || "gpt-6.2-sol";
  const detail = process.env.OPENAI_IMAGE_DETAIL === "low" ? "low" : "high";
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, store: false, max_output_tokens: 4000,
        instructions: VISION_SYSTEM_PROMPT, reasoning: { effort: "low" },
        input: [{ role: "user", content: [
          { type: "input_text", text: STATIC_INSTRUCTIONS_AND_VOCAB +
            (input.hint?.trim() ? `\n\nUSER HINT: "${input.hint.trim()}" (Take this into account if compatible with the image)` : "") },
          { type: "input_image", image_url: `data:${input.mimeType};base64,${input.base64}`, detail },
        ] }], text: { format: { type: "json_schema", name: "meal_inventory", strict: true, schema } },
      }),
    });
    // Do not propagate provider bodies: they can contain request content.
    if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}`);
    const payload = await response.json();
    if (payload.status !== "completed") throw new Error("Incomplete vision response");
    const content: { type: string; text?: string }[] = (payload.output || [])
      .filter((item: { type: string }) => item.type === "message")
      .flatMap((item: { content?: { type: string; text?: string }[] }) => item.content || []);
    if (content.some(item => item.type === "refusal")) throw new Error("Vision refusal");
    const data = parseVisionJsonWithDefaults(content.filter(item => item.type === "output_text").map(item => item.text || "").join(""));
    if (!data.foods.length && !data.visibleItems.length && !data.candidates.some(item => /no food|not food|non-food|no edible/i.test(item.name))) {
      throw new Error("Empty vision inventory");
    }
    const latencyMs = Math.round(performance.now() - started);
    const promptTokens = payload.usage?.input_tokens ?? 0;
    const completionTokens = payload.usage?.output_tokens ?? 0;
    const totalTokens = payload.usage?.total_tokens ?? promptTokens + completionTokens;
    // Unknown pricing remains UNKNOWN, never a fabricated zero-dollar estimate.
    const cost = calculateApiCost({ provider: "openai", model, operation: "analyzeMeal",
      promptTokens, completionTokens, totalTokens, latencyMs });
    circuit.recordSuccess(userKey);
    return { provider: "openai", model, foods: data.foods.map(item => ({ ...item, name: cleanDishName(item.name) })),
      candidates: data.candidates.map(item => ({ name: cleanDishName(item.name), rawConfidence: item.confidence,
        confidence: item.confidence >= .75 ? "high" : item.confidence >= .5 ? "medium" : "low" })),
      visibleItems: data.visibleItems, ambiguity: computeEffectiveAmbiguity(data.candidates, data.ambiguity), notes: data.notes,
      usage: { promptTokens, completionTokens, totalTokens, latencyMs, costStatus: cost.costStatus,
        ...(cost.totalCostUsd !== null ? { estimatedCostUsd: cost.totalCostUsd } : {}) },
      calls: [{ provider: "openai", model, feature: "analyzeMeal", attempt: 0, durationMs: latencyMs,
        outcome: "success", promptTokens, completionTokens, totalTokens, costStatus: cost.costStatus,
        costUsd: cost.totalCostUsd, costInr: cost.totalCostInr, requestId: payload.id }], retryBackoffMs: 0 };
  } catch {
    circuit.recordFailure(userKey);
    throw new PhotoUnavailableError();
  } finally { clearTimeout(timer); }
}

export const openaiVisionProvider: MealVisionProvider = {
  id: "openai", analyzeMeal: analyzeMealWithOpenAI, ...circuit,
};
