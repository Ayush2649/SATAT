import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { z } from "zod";

const { groq, deepseek, clientOptions } = vi.hoisted(() => ({
  groq: vi.fn(),
  deepseek: vi.fn(),
  clientOptions: [] as Array<Record<string, unknown>>,
}));

vi.mock("groq-sdk", () => ({ default: class { chat = { completions: { create: groq } }; } }));
vi.mock("openai", () => ({
  default: class {
    constructor(options: Record<string, unknown>) { clientOptions.push(options); }
    chat = { completions: { create: deepseek } };
  },
}));

import { callJsonStrictWithFallback, callTextWithFallback } from "@/lib/ai/groq";
import { TEXT_FALLBACK, textModels } from "@/lib/ai/models";

const GROQ = "openai/gpt-oss-120b";
const reply = (content: string, finish_reason = "stop") => ({
  choices: [{ message: { content }, finish_reason }],
  usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, prompt_cache_hit_tokens: 64 },
});
const ask = { messages: [{ role: "user" as const, content: "Hello" }], maxTokens: 300, temperature: 0.6 };

beforeEach(() => {
  groq.mockReset();
  deepseek.mockReset();
  vi.stubEnv("GROQ_API_KEY", "test-groq");
  vi.stubEnv("DEEPSEEK_API_KEY", "test-deepseek");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("textModels", () => {
  it("puts DeepSeek first and keeps Groq as the backup", () => {
    expect(textModels(TEXT_FALLBACK)).toEqual(["deepseek-flash", ...TEXT_FALLBACK]);
  });
  it("uses only Groq when DeepSeek has no key", () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    expect(textModels([GROQ])).toEqual([GROQ]);
  });
});

describe("text on DeepSeek", () => {
  it("asks for JSON only when the caller needs it", async () => {
    deepseek.mockResolvedValue(reply('{"reply":"Hi"}'));
    await callTextWithFallback(textModels([GROQ]), { ...ask, jsonMode: true });
    expect(deepseek.mock.calls[0][0]).toMatchObject({ response_format: { type: "json_object" } });
    await callTextWithFallback(textModels([GROQ]), ask);
    expect(deepseek.mock.calls[1][0]).not.toHaveProperty("response_format");
  });

  it("answers from DeepSeek without touching Groq, with thinking off", async () => {
    deepseek.mockResolvedValueOnce(reply("Hi there"));
    const res = await callTextWithFallback(textModels([GROQ]), ask);
    expect(res.data).toBe("Hi there");
    expect(res.usage.model).toBe("deepseek-flash");
    expect(groq).not.toHaveBeenCalled();
    expect(deepseek.mock.calls[0][0]).toMatchObject({
      model: "deepseek-flash", max_tokens: 300, temperature: 0.6, thinking: { type: "disabled" },
    });
    expect(deepseek.mock.calls[0][0]).not.toHaveProperty("reasoning_effort");
    expect(clientOptions.at(-1)).toMatchObject({ baseURL: "https://api.deepseek.com", maxRetries: 0 });
  });

  it.each([
    ["the balance has run out", Object.assign(new Error("402 Insufficient Balance"), { status: 402 })],
    ["the key is refused", Object.assign(new Error("401 Authentication Fails"), { status: 401 })],
    ["the server breaks", Object.assign(new Error("500 Server Error"), { status: 500 })],
    ["the connection drops", new Error("Connection error.")],
    ["it is too slow", new Error("Request was aborted.")],
  ])("falls back to Groq when %s", async (_why, error) => {
    deepseek.mockRejectedValueOnce(error);
    groq.mockResolvedValueOnce(reply("From the backup"));
    const res = await callTextWithFallback(textModels([GROQ]), ask);
    expect(res.data).toBe("From the backup");
    expect(res.usage.model).toBe(GROQ);
    expect(deepseek).toHaveBeenCalledTimes(1);
  });

  it("falls back to Groq instead of showing a blank reply", async () => {
    deepseek.mockResolvedValueOnce(reply("  "));
    groq.mockResolvedValueOnce(reply("From the backup"));
    expect((await callTextWithFallback(textModels([GROQ]), ask)).data).toBe("From the backup");
  });

  it("logs the provider and tokens but never the message", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    deepseek.mockResolvedValueOnce(reply("Private reply"));
    await callTextWithFallback(textModels([GROQ]), { ...ask, messages: [{ role: "user", content: "Private question" }] });
    const line = info.mock.calls.map((c) => String(c[0])).join("\n");
    expect(JSON.parse(line)).toMatchObject({ provider: "deepseek", model: "deepseek-flash", cachedTokens: 64 });
    expect(line).not.toContain("Private");
  });

  it("keeps the whole chain inside the 30 second route limit", async () => {
    vi.useFakeTimers();
    const hang = (_body: unknown, opts: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => opts.signal.addEventListener("abort", () => reject(new Error("Request was aborted."))));
    deepseek.mockImplementation(hang);
    groq.mockImplementation(hang);
    const started = Date.now();
    let took = 0;
    const done = callTextWithFallback(textModels(TEXT_FALLBACK), ask).catch(() => { took = Date.now() - started; });
    await vi.advanceTimersByTimeAsync(60_000);
    await done;
    expect(groq).toHaveBeenCalledTimes(2);
    expect(took).toBeGreaterThan(20_000);
    expect(took).toBeLessThanOrEqual(27_500);
  });
});

describe("JSON on DeepSeek", () => {
  const json = { ...ask, schema: z.object({ meals: z.array(z.string()) }), schemaName: "meals" };

  it("asks for JSON and validates it", async () => {
    deepseek.mockResolvedValueOnce(reply('{"meals":["dal"]}'));
    const res = await callJsonStrictWithFallback(textModels([GROQ]), json);
    expect(res.data).toEqual({ meals: ["dal"] });
    expect(deepseek.mock.calls[0][0].response_format).toEqual({ type: "json_object" });
  });

  it("falls back to Groq when DeepSeek returns the wrong shape", async () => {
    deepseek.mockResolvedValueOnce(reply('{"food":1}'));
    groq.mockResolvedValueOnce(reply('{"meals":["roti"]}'));
    const res = await callJsonStrictWithFallback(textModels([GROQ]), json);
    expect(res.data).toEqual({ meals: ["roti"] });
  });
});

describe("every text feature starts with DeepSeek", () => {
  it.each(["aria", "summarize-nutrition", "summarize-workout", "voice-meal", "voice-workout"])("/api/%s", async (route) => {
    const { readFileSync } = await import("fs");
    expect(readFileSync(`app/api/${route}/route.ts`, "utf8")).toMatch(/WithFallback\(textModels\(/);
  });
  it("typed dish estimates", async () => {
    const { readFileSync } = await import("fs");
    expect(readFileSync("lib/ai/nutrition-calculator.ts", "utf8")).toMatch(/WithFallback\(textModels\(/);
  });
});

describe("privacy policy matches the AI services", () => {
  it("names what DeepSeek and Groq do, and where DeepSeek keeps data", async () => {
    const { AI_PROCESSORS, PRIVACY_SECTIONS } = await import("@/lib/legal");
    const use = (name: string) => AI_PROCESSORS.find((p) => p.name === name)!.use;
    expect(use("DeepSeek")).toMatch(/Orbit replies.*summaries.*voice log/);
    expect(use("Groq")).toMatch(/voice recordings into text.*backup/);
    const ai = PRIVACY_SECTIONS.find((s) => s.heading === "AI services we use")!.body.join(" ");
    expect(ai).toMatch(/DeepSeek is a company in China/);
    expect(ai).toMatch(/body weight/);
  });
});
