import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeMealWithDeepSeek, estimateNutritionWithDeepSeek, resetCircuitBreaker } from "@/lib/ai/providers/deepseek";

/**
 * A busy DeepSeek answers 200 at once, then sends blank lines until it is ready.
 * The OpenAI library stops its own timer at the first byte, so the limit must
 * also cover the reply itself, or the scan outlives the 30 s server limit.
 */
let requests = 0;
const server = http.createServer((_req, res) => {
  requests++;
  res.writeHead(200, { "Content-Type": "application/json" });
  const drip = setInterval(() => res.write("\n"), 100);
  const answer = setTimeout(() => res.end("{}"), 8_000);
  res.on("close", () => { clearInterval(drip); clearTimeout(answer); });
});

beforeAll(() => new Promise<void>(done => server.listen(0, "127.0.0.1", done)));
afterAll(() => { vi.unstubAllEnvs(); server.closeAllConnections(); server.close(); });
beforeEach(() => {
  requests = 0;
  resetCircuitBreaker();
  vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
  vi.stubEnv("DEEPSEEK_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});

describe("DeepSeek holds the line open", () => {
  it("drops a stalled photo scan at its time limit", async () => {
    const start = Date.now();
    await expect(analyzeMealWithDeepSeek({ base64: "x", mimeType: "image/jpeg", budgetMs: 2_100 })).rejects.toThrow(/busy/);
    expect(Date.now() - start).toBeLessThan(3_000);
    expect(requests).toBe(1);
  }, 12_000);

  it("drops a stalled nutrition estimate at its time limit", async () => {
    const start = Date.now();
    await expect(estimateNutritionWithDeepSeek({ systemPrompt: "s", userPrompt: "u", timeoutMs: 800 })).rejects.toThrow();
    expect(Date.now() - start).toBeLessThan(2_000);
  }, 12_000);
});
