import { describe, it, expect, vi, afterEach } from "vitest";

const RETIRED = ["llama-3.3-70b-versatile", "meta-llama/llama-4-maverick-17b-128e-instruct", "meta-llama/llama-4-scout-17b-16e-instruct"];

async function load(env: Record<string, string | undefined> = {}) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v as string);
  return import("@/lib/ai/models");
}

afterEach(() => vi.unstubAllEnvs());

describe("TEXT_FALLBACK", () => {
  it("defaults to gpt-oss-120b then gpt-oss-20b, with no retired models", async () => {
    const { TEXT_FALLBACK, TEXT_RECOVERY_FALLBACK } = await load();
    expect(TEXT_FALLBACK).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
    expect(TEXT_RECOVERY_FALLBACK).toEqual(["openai/gpt-oss-20b"]);
    for (const id of RETIRED) expect(TEXT_FALLBACK).not.toContain(id);
  });

  it("deduplicates when overrides repeat a model", async () => {
    const { TEXT_FALLBACK } = await load({
      GROQ_MODEL_TEXT_FALLBACK: "openai/gpt-oss-120b",
      GROQ_MODEL_TEXT_FALLBACK_INSTANT: "",
    });
    expect(TEXT_FALLBACK).toEqual(["openai/gpt-oss-120b"]);
  });

  it("accepts an optional third model via env", async () => {
    const { TEXT_FALLBACK } = await load({ GROQ_MODEL_TEXT_FALLBACK_INSTANT: "some/other-model" });
    expect(TEXT_FALLBACK).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b", "some/other-model"]);
  });
});
