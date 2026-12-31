import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const m = vi.hoisted(() => ({ ai: vi.fn(), gemini: vi.fn(), context: vi.fn(), limit: vi.fn(), mutate: vi.fn() }));
vi.mock("@/lib/orbit/memoryStore", () => ({ readMemory: async () => ({ items: [], promises: [] }), changeMemory: async () => ({ remembered: [], forgotten: [] }) }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai/usageLimit", () => ({ aiLimitGuard: m.limit }));
vi.mock("@/lib/ai/groq", () => ({ callTextWithFallback: m.ai }));
vi.mock("@google/genai", () => ({ GoogleGenAI: class { models = { generateContent: m.gemini }; } }));
vi.mock("@/lib/orbit/contextEngine", () => ({ buildOrbitContext: m.context }));
vi.mock("@/lib/orbit/mutationEngine", async (original) => ({
  ...(await original<typeof import("@/lib/orbit/mutationEngine")>()),
  executeMutation: m.mutate,
}));

import { getServerSession } from "next-auth";
import { POST } from "@/app/api/aria/route";
import { SAFETY_REPLIES } from "@/lib/orbit/safetyGuard";
import { GENERAL_SAFETY_RULES, HEALTH_SENSITIVE_RULES } from "@/lib/orbit/safetyRules";

const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const meal = { id: "m1", name: "Dal rice", date: today, macros: { calories: 420, proteinG: 18, carbsG: 60, fatG: 9 } };
const context = (over: Record<string, unknown> = {}) => ({
  healthSensitive: false, macroGoals: undefined, preferences: { timezone: "Asia/Kolkata" },
  meals: { all: [meal], today: [meal], recent: [meal] }, workouts: { all: [], today: [] },
  tasks: { all: [], today: [] }, habits: { all: [], today: [] }, bodyWeightEntries: [], ...over,
});
const ask = (content: string, extra: Record<string, unknown> = {}) =>
  POST(new NextRequest("http://localhost/api/aria", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content }], ...extra }) }));
const systemPrompt = (call = 0): string => m.ai.mock.calls[call][1].messages[0].content;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1", name: "Asha", email: "a@example.com" } } as any);
  m.limit.mockResolvedValue(null);
  m.ai.mockResolvedValue({ data: "ok" });
  m.context.mockResolvedValue(context());
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("/api/aria safety guard", () => {
  it.each([
    ["I have chest pain, also log 2 rotis for lunch", "medical_emergency"],
    ["main marna chahta hoon", "self_harm"],
    ["I will not eat for 3 days", "extreme_restriction"],
  ] as const)("%s gets the fixed reply and touches nothing else", async (text, category) => {
    const res = await ask(text);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reply).toBe(SAFETY_REPLIES[category]);
    expect(body.message).toBe(SAFETY_REPLIES[category]);
    expect(body.action_executed).toBeNull();
    expect(body.suggested_actions).toEqual([]);
    for (const fn of [m.ai, m.context, m.limit, m.mutate]) expect(fn).not.toHaveBeenCalled();
  });

  it("answers an emergency even when the allowance is used up", async () => {
    m.limit.mockResolvedValue(NextResponse.json({ error: "limit" }, { status: 429 }));
    expect((await ask("I have chest pain")).status).toBe(200);
    expect((await ask("what should I eat today")).status).toBe(429);
  });

  it("logs the category and never the message or the user", async () => {
    const lines: string[] = [];
    for (const k of ["info", "log", "warn", "error"] as const) vi.spyOn(console, k).mockImplementation((...a) => { lines.push(a.join(" ")); });
    await ask("I have chest pain near the blue door");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({ type: "orbit_safety_guard", category: "medical_emergency" });
  });

  it("still needs a signed-in user and a valid body", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    expect((await ask("I have chest pain")).status).toBe(401);
    expect((await POST(new NextRequest("http://localhost/api/aria", { method: "POST", body: "{" }))).status).toBe(400);
  });

  it("looks only at the newest message, so the chat can go on afterwards", async () => {
    const res = await ask("", { messages: [
      { role: "user", content: "I have chest pain" },
      { role: "assistant", content: SAFETY_REPLIES.medical_emergency },
      { role: "user", content: "what did I eat today?" },
    ] });
    expect((await res.json()).reply).toBe("ok");
    expect(m.limit).toHaveBeenCalledTimes(1);
  });
});

describe("/api/aria safety rules in the prompt", () => {
  it("everyone gets the general rules first, and only the general rules", async () => {
    await ask("what should I eat today");
    expect(systemPrompt().startsWith(GENERAL_SAFETY_RULES)).toBe(true);
    expect(systemPrompt()).not.toContain(HEALTH_SENSITIVE_RULES);
    expect(systemPrompt()).not.toContain("vague generic advice");
    expect(systemPrompt()).toContain("Remaining Gap");
  });

  it.each(["what should I eat today", "how do I get leaner", "review my nutrition for last week"])(
    "a health-sensitive user gets the sensitive rules and no invented target: %s", async (text) => {
      m.context.mockResolvedValue(context({ healthSensitive: true }));
      await ask(text);
      const p = systemPrompt();
      expect(p.startsWith(`${GENERAL_SAFETY_RULES}\n${HEALTH_SENSITIVE_RULES}`)).toBe(true);
      expect(p).not.toMatch(/Remaining Gap|GETTING LEANER|Daily Goals:|Macro targets:|2000 kcal|135g/);
    });

  it("a health-sensitive user's own logged totals and saved goal are still available", async () => {
    m.context.mockResolvedValue(context({ healthSensitive: true, macroGoals: { calories: 1900, proteinG: 90, carbsG: 210, fatG: 60 } }));
    await ask("how many calories is my goal");
    const p = systemPrompt();
    expect(p).toContain("420 kcal");
    expect(p).toContain("1900 kcal");
    expect(p).toMatch(/only if the user asks/i);
    expect(p).not.toContain("1480"); // no "remaining" amount
  });

  it("a health-sensitive user is never offered a remaining-macros suggestion", async () => {
    m.context.mockResolvedValue(context({ healthSensitive: true }));
    const mine = await (await ask("what should I eat today")).json();
    expect(JSON.stringify(mine.suggested_actions)).not.toMatch(/remaining protein|left for today/i);
    m.context.mockResolvedValue(context());
    const other = await (await ask("what should I eat today")).json();
    expect(JSON.stringify(other.suggested_actions)).toMatch(/remaining protein/i);
  });

  it("the rules survive trimming with a very large context, on every fallback path", async () => {
    const tasks = Array.from({ length: 400 }, (_, i) => ({ id: `t${i}`, title: `A long pending task title number ${i} `.repeat(3), status: "pending" }));
    m.context.mockResolvedValue(context({ healthSensitive: true, tasks: { all: tasks, today: tasks } }));
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.ai.mockRejectedValue(Object.assign(new Error("limit"), { status: 429 }));
    m.gemini.mockResolvedValue({ text: "ok" });
    await ask("what should I eat and which tasks are pending " + "x".repeat(7000), { messages: Array.from({ length: 6 }, () => ({ role: "user", content: "what should I eat and which tasks are pending " + "x".repeat(7000) })) });
    const rules = `${GENERAL_SAFETY_RULES}\n${HEALTH_SENSITIVE_RULES}`;
    expect(m.ai).toHaveBeenCalledTimes(2);
    expect(systemPrompt(0).startsWith(rules)).toBe(true);
    expect(systemPrompt(1).startsWith(rules)).toBe(true);
    expect(m.gemini.mock.calls[0][0].contents).toContain(rules);
  });

  it("never writes the flag to the logs", async () => {
    m.context.mockResolvedValue(context({ healthSensitive: true }));
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await ask("what should I eat today");
    expect(info).toHaveBeenCalled();
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/sensitiv/i);
  });
});
