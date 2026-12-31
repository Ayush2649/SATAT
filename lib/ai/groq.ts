/**
 * lib/ai/groq.ts
 *
 * Single text-AI wrapper used by all API routes. Models named deepseek-* go to
 * DeepSeek, everything else to Groq.
 *
 * Features:
 * - 25s hard timeout per model, retries included (AbortController)
 * - Fallback chains share one time budget, so they finish inside the 30s routes
 * - One retry on HTTP 429, honouring Retry-After header (capped at 3s)
 * - finish_reason === "length" treated as distinct INVALID_OUTPUT, logged,
 *   and retried once with a 1.5x token cap before failing
 * - Typed error codes: RATE_LIMITED | MODEL_UNAVAILABLE | INVALID_OUTPUT | TIMEOUT | UNKNOWN
 * - reasoning_effort: "low" for gpt-oss models; "none" for qwen models (turns off thinking)
 * - JSON output requested; response validated with a caller-supplied Zod schema;
 *   one JSON-repair attempt on parse failure before throwing
 * - Structured usage logging via console.info({ type: "ai_usage", feature, model, ... }) with zero user content
 * - Returns usage (promptTokens, completionTokens, totalTokens, latencyMs, model)
 */

import Groq from "groq-sdk";
import OpenAI from "openai";
import { ZodType } from "zod";
import { isDeepSeek, isGptOss, isQwen, AiFeature } from "./models";

// ── Types ─────────────────────────────────────────────────────────────────────

export type AiErrorCode =
  | "RATE_LIMITED"
  | "MODEL_UNAVAILABLE"
  | "INVALID_OUTPUT"
  | "TIMEOUT"
  | "UNKNOWN";

export class AiError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    message: string,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export interface AiUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  model: string;
}

export interface AiResult<T> {
  data: T;
  usage: AiUsage;
  raw: string;
}

// ── Singleton Groq client ─────────────────────────────────────────────────────

let _groq: Groq | null = null;

function groqClient(): Groq {
  if (!_groq) {
    const key = process.env.GROQ_API_KEY;
    if (!key) throw new AiError("UNKNOWN", "GROQ_API_KEY env var is not set");
    _groq = new Groq({ apiKey: key });
  }
  return _groq;
}

let _deepseek: OpenAI | null = null;

function deepseekClient(): OpenAI {
  if (!_deepseek) {
    const key = process.env.DEEPSEEK_API_KEY?.trim();
    if (!key) throw new AiError("UNKNOWN", "DEEPSEEK_API_KEY env var is not set");
    _deepseek = new OpenAI({
      apiKey: key,
      baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
      maxRetries: 0,
    });
  }
  return _deepseek;
}

// ── Internal helpers ──────────────────────────────────────────────────────────

const CALL_TIMEOUT_MS = 25_000;
const MAX_RETRY_AFTER_MS = 3_000;
/** Shared by every model in a fallback chain; routes stop at 30s. */
const CHAIN_BUDGET_MS = 27_000;
const PRIMARY_TIMEOUT_MS = 14_000;
/** Kept back for the next model in the chain. */
const NEXT_MODEL_RESERVE_MS = 5_000;

/** Time left for one more attempt, or a TIMEOUT error when it is used up. */
function timeLeft(startedAt: number, timeoutMs = CALL_TIMEOUT_MS): number {
  const left = timeoutMs - (Date.now() - startedAt);
  if (left < 500) throw new AiError("TIMEOUT", `Request timed out after ${timeoutMs}ms`);
  return left;
}

function classifyError(err: unknown, timeoutMs = CALL_TIMEOUT_MS): AiError {
  if (err instanceof AiError) return err;

  const e = err as Record<string, unknown>;
  const status = typeof e["status"] === "number" ? e["status"] : 0;
  const msg = String(e["message"] ?? e["error"] ?? err);

  const isRequestTooLarge = (
    status === 413 ||
    /request\s+too\s+large/i.test(msg) ||
    /reduce\s+your\s+message\s+size/i.test(msg)
  );

  if (status === 429 || isRequestTooLarge) {
    let retryAfterMs: number | undefined;
    const headers = e["headers"] as Record<string, string> | undefined;
    if (headers?.["retry-after"]) {
      const secs = parseFloat(headers["retry-after"]);
      if (!Number.isNaN(secs)) retryAfterMs = Math.min(secs * 1000, MAX_RETRY_AFTER_MS);
    }
    return new AiError(
      "RATE_LIMITED",
      `Rate limited: ${msg}`,
      isRequestTooLarge ? 0 : (retryAfterMs ?? MAX_RETRY_AFTER_MS)
    );
  }

  if (
    status === 404 ||
    status === 502 ||
    status === 503 ||
    msg.includes("model_not_found") ||
    msg.includes("model_decommissioned") ||
    msg.includes("does not exist") ||
    msg.includes("Service Unavailable")
  ) {
    return new AiError("MODEL_UNAVAILABLE", `Model unavailable: ${msg}`);
  }

  const isAbort = err instanceof Error && (err.name === "AbortError" || err.message.includes("aborted"));
  if (isAbort) {
    return new AiError("TIMEOUT", `Request timed out after ${timeoutMs}ms`);
  }

  return new AiError("UNKNOWN", msg);
}

/** Strip markdown code fences and extract the first JSON object or array. */
function extractJson(raw: string): string {
  const stripped = raw.replace(/```(?:json)?\n?/g, "").replace(/\n?```/g, "").trim();
  const objIdx = stripped.indexOf("{");
  const arrIdx = stripped.indexOf("[");
  if (objIdx === -1 && arrIdx === -1) return stripped;
  const startIdx =
    objIdx === -1 ? arrIdx
    : arrIdx === -1 ? objIdx
    : Math.min(objIdx, arrIdx);
  return stripped.slice(startIdx);
}

// ── Core single-call primitive ────────────────────────────────────────────────

type ChatMessage = Groq.Chat.Completions.ChatCompletionMessageParam;

interface CoreCallOptions {
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}

interface CoreResult {
  content: string;
  finishReason: string | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
}

async function coreCall(opts: CoreCallOptions): Promise<CoreResult> {
  const timeoutMs = opts.timeoutMs ?? CALL_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const hasJsonWord = opts.messages.some(
      (m) => typeof m.content === "string" && /json/i.test(m.content)
    );
    const callMessages = (opts.jsonMode && !hasJsonWord)
      ? [{ role: "system" as const, content: "You must output valid JSON." }, ...opts.messages]
      : opts.messages;

    const params: Record<string, unknown> = {
      model: opts.model,
      messages: callMessages,
      max_tokens: opts.maxTokens,
      ...(opts.jsonMode ? { response_format: { type: "json_object" } } : {}),
    };

    const deepseek = isDeepSeek(opts.model);
    if (deepseek) {
      // Thinking is on by default and can use up the whole token cap.
      params["thinking"] = { type: "disabled" };
      params["temperature"] = opts.temperature ?? 0;
    } else if (isGptOss(opts.model)) {
      params["reasoning_effort"] = "low";
    } else if (isQwen(opts.model)) {
      // Disable Qwen thinking mode to prevent burning reasoning tokens on image analysis
      params["reasoning_effort"] = "none";
      params["temperature"] = opts.temperature ?? 0;
    } else {
      params["temperature"] = opts.temperature ?? 0;
    }

    const completions = (deepseek ? deepseekClient() : groqClient()).chat.completions as unknown as {
      create(body: Record<string, unknown>, opts?: Record<string, unknown>): Promise<Groq.Chat.ChatCompletion>;
    };
    const completion = await completions.create(params, { signal: controller.signal });

    const choice = completion.choices[0];
    const content = choice?.message?.content ?? "";
    const finishReason = choice?.finish_reason ?? null;
    const u = completion.usage;

    return {
      content,
      finishReason,
      promptTokens: u?.prompt_tokens ?? 0,
      completionTokens: u?.completion_tokens ?? 0,
      totalTokens: u?.total_tokens ?? 0,
      cachedTokens: (u as { prompt_cache_hit_tokens?: number } | undefined)?.prompt_cache_hit_tokens ?? 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

function logUsage(feature: string, model: string, result: CoreResult, latencyMs: number) {
  // Structured log with NO user content or prompt data
  console.info(
    JSON.stringify({
      type: "ai_usage",
      feature,
      provider: isDeepSeek(model) ? "deepseek" : "groq",
      model,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      totalTokens: result.totalTokens,
      cachedTokens: result.cachedTokens,
      latencyMs,
    })
  );
}

// ── Public API: plain text ────────────────────────────────────────────────────

export interface TextCallOptions {
  feature?: AiFeature | string;
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  /** The model may only answer with a JSON object. */
  jsonMode?: boolean;
  timeoutMs?: number;
}

export async function callText(opts: TextCallOptions): Promise<AiResult<string>> {
  const t0 = Date.now();
  const featureName = opts.feature ?? "text";
  let currentMaxTokens = opts.maxTokens;
  let hasRetriedLength = false;
  let lastErr: AiError | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await coreCall({ ...opts, maxTokens: currentMaxTokens, timeoutMs: timeLeft(t0, opts.timeoutMs) });

      if (res.finishReason === "length") {
        console.warn(
          `[ai/groq] Model ${opts.model} hit token limit (finish_reason === "length") with cap ${currentMaxTokens}.`
        );
        if (!hasRetriedLength) {
          hasRetriedLength = true;
          currentMaxTokens = Math.round(currentMaxTokens * 1.5);
          console.warn(`[ai/groq] Retrying with 1.5x cap (${currentMaxTokens} tokens)...`);
          continue;
        }
        throw new AiError(
          "INVALID_OUTPUT",
          `Output truncated: model reached max_tokens limit of ${currentMaxTokens}`
        );
      }

      if (!res.content.trim()) throw new AiError("INVALID_OUTPUT", "Model returned an empty reply");

      const latencyMs = Date.now() - t0;
      logUsage(featureName, opts.model, res, latencyMs);

      return {
        data: res.content,
        raw: res.content,
        usage: {
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          totalTokens: res.totalTokens,
          latencyMs,
          model: opts.model,
        },
      };
    } catch (err) {
      const ae = classifyError(err, opts.timeoutMs);
      lastErr = ae;
      if (ae.code === "RATE_LIMITED" && attempt === 0) {
        if (ae.retryAfterMs === 0) throw ae;
        await new Promise((r) => setTimeout(r, ae.retryAfterMs ?? MAX_RETRY_AFTER_MS));
        continue;
      }
      throw ae;
    }
  }

  throw lastErr!;
}

// ── Public API: validated JSON ────────────────────────────────────────────────

export interface JsonCallOptions<T> {
  feature?: AiFeature | string;
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  schema: ZodType<T>;
  schemaName: string;
  timeoutMs?: number;
}

export async function callJsonStrict<T>(opts: JsonCallOptions<T>): Promise<AiResult<T>> {
  const t0 = Date.now();
  const featureName = opts.feature ?? opts.schemaName;
  let currentMaxTokens = opts.maxTokens;
  let hasRetriedLength = false;
  let lastErr: AiError | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let res = await coreCall({
        model: opts.model,
        messages: opts.messages,
        maxTokens: currentMaxTokens,
        temperature: opts.temperature ?? 0,
        jsonMode: true,
        timeoutMs: timeLeft(t0, opts.timeoutMs),
      });

      if (res.finishReason === "length") {
        console.warn(
          `[ai/groq] Model ${opts.model} hit token limit (finish_reason === "length") with cap ${currentMaxTokens}.`
        );
        if (!hasRetriedLength) {
          hasRetriedLength = true;
          currentMaxTokens = Math.round(currentMaxTokens * 1.5);
          console.warn(`[ai/groq] Retrying with 1.5x cap (${currentMaxTokens} tokens)...`);
          continue;
        }
        throw new AiError(
          "INVALID_OUTPUT",
          `Output truncated: model reached max_tokens limit of ${currentMaxTokens}`
        );
      }

      // --- Parse JSON ---
      let parsed: unknown;
      const extracted = extractJson(res.content);
      try {
        parsed = JSON.parse(extracted);
      } catch {
        // One repair round-trip
        const repairRes = await coreCall({
          model: opts.model,
          messages: [
            ...opts.messages,
            { role: "assistant" as const, content: res.content },
            {
              role: "user" as const,
              content: "The JSON you returned was malformed. Return ONLY valid JSON, nothing else.",
            },
          ],
          maxTokens: currentMaxTokens,
          temperature: 0,
          jsonMode: true,
          timeoutMs: timeLeft(t0, opts.timeoutMs),
        });

        if (repairRes.finishReason === "length") {
          throw new AiError(
            "INVALID_OUTPUT",
            `JSON repair truncated: model reached max_tokens limit of ${currentMaxTokens}`
          );
        }

        try {
          parsed = JSON.parse(extractJson(repairRes.content));
          res = repairRes; // update usage from repair
        } catch {
          throw new AiError(
            "INVALID_OUTPUT",
            `${opts.schemaName}: JSON parse failed after repair. Raw snippet: ${res.content.slice(0, 200)}`,
          );
        }
      }

      // --- Zod validation ---
      const result = opts.schema.safeParse(parsed);
      if (!result.success) {
        throw new AiError(
          "INVALID_OUTPUT",
          `${opts.schemaName}: schema mismatch — ${result.error.message.slice(0, 300)}`,
        );
      }

      const latencyMs = Date.now() - t0;
      logUsage(featureName, opts.model, res, latencyMs);

      return {
        data: result.data,
        raw: res.content,
        usage: {
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          totalTokens: res.totalTokens,
          latencyMs,
          model: opts.model,
        },
      };
    } catch (err) {
      const ae = classifyError(err);
      lastErr = ae;
      if (ae.code === "RATE_LIMITED" && attempt === 0) {
        if (ae.retryAfterMs === 0) throw ae;
        await new Promise((r) => setTimeout(r, ae.retryAfterMs ?? MAX_RETRY_AFTER_MS));
        continue;
      }
      throw ae;
    }
  }

  throw lastErr!;
}

// ── Multi-model fallback helpers ──────────────────────────────────────────────

export interface ChainOptions {
  /** Time for the whole chain. Lower it when the route has already used some of its 30s. */
  budgetMs?: number;
}

/** Runs the models in order until one answers, inside one shared time budget. */
async function runChain<T>(
  modelChain: string[],
  budgetMs: number,
  call: (model: string, timeoutMs: number) => Promise<AiResult<T>>,
): Promise<AiResult<T>> {
  const startedAt = Date.now();
  let lastErr: AiError | null = null;

  for (let i = 0; i < modelChain.length; i++) {
    const model = modelChain[i];
    const isLast = i === modelChain.length - 1;
    const left = budgetMs - (Date.now() - startedAt);
    if (lastErr && left < 1_000) break;
    const timeoutMs = isLast
      ? Math.min(CALL_TIMEOUT_MS, left)
      : Math.min(PRIMARY_TIMEOUT_MS, Math.max(1_000, left - NEXT_MODEL_RESERVE_MS));

    try {
      return await call(model, timeoutMs);
    } catch (err) {
      const ae = classifyError(err, timeoutMs);
      lastErr = ae;
      // Groq is a separate service, so any DeepSeek failure (an empty balance
      // included) is worth trying there. Between Groq models only these are.
      const tryNext =
        isDeepSeek(model) ||
        ae.code === "MODEL_UNAVAILABLE" || ae.code === "TIMEOUT" || ae.code === "RATE_LIMITED";
      if (isLast || !tryNext) throw ae;
      console.warn(`[ai/text] Model ${model} failed (${ae.code}: ${ae.message}). Falling back to ${modelChain[i + 1]}...`);
    }
  }
  throw lastErr ?? new AiError("UNKNOWN", "All models in fallback chain failed");
}

export async function callTextWithFallback(
  modelChain: string[],
  opts: Omit<TextCallOptions, "model" | "timeoutMs"> & ChainOptions,
): Promise<AiResult<string>> {
  return runChain(modelChain, opts.budgetMs ?? CHAIN_BUDGET_MS, (model, timeoutMs) =>
    callText({ ...opts, model, timeoutMs }));
}

export async function callJsonStrictWithFallback<T>(
  modelChain: string[],
  opts: Omit<JsonCallOptions<T>, "model" | "timeoutMs"> & ChainOptions,
): Promise<AiResult<T>> {
  return runChain(modelChain, opts.budgetMs ?? CHAIN_BUDGET_MS, (model, timeoutMs) =>
    callJsonStrict({ ...opts, model, timeoutMs }));
}
