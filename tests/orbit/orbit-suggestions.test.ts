import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ ai: vi.fn(), session: vi.fn(), limit: vi.fn(), hear: vi.fn() }));
vi.mock("@/lib/orbit/memoryStore", () => ({ readMemory: async () => ({ items: [], promises: [] }), changeMemory: async () => ({ remembered: [], forgotten: [] }) }));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: {} }));
vi.mock("@/lib/ai/usageLimit", async (original) => ({ ...(await original<object>()), aiLimitGuard: m.limit }));
vi.mock("next-auth", () => ({ getServerSession: m.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai/groq", () => ({ callTextWithFallback: m.ai }));
vi.mock("@/lib/ai/transcribe", () => ({ transcribe: m.hear }));
vi.mock("@/lib/orbit/contextEngine", () => ({ buildOrbitContext: async () => ({ preferences: { timezone: "Asia/Kolkata" }, meals: { all: [], today: [] }, workouts: { all: [], today: [] }, tasks: { all: [], today: [] } }) }));

import { POST } from "@/app/api/aria/route";
import { POST as HEAR } from "@/app/api/orbit/voice/route";
import { generateContextualSuggestions } from "@/lib/orbit/mutationEngine";
import { followUps, topicsOf } from "@/lib/orbit/suggestions";

const text = (list: unknown) => JSON.stringify(list);
const FOOD_OR_WATER = /paneer|rice|egg|protein|water|meal|\beat\b/i;
const LEGS = "I want to train legs today, what should be the structure?";
const LEGS_REPLY = "For legs, open with squats, then lunges.\n\nWant me to write out the full session with sets and reps so you can log it after?";

beforeEach(() => {
  m.ai.mockReset();
  m.hear.mockReset();
  m.limit.mockReset().mockResolvedValue(null);
  m.session.mockResolvedValue({ user: { id: "u1", name: "Asha" } });
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("buttons under a reply", () => {
  it("a leg-day question gets leg-day buttons, starting with a yes to Orbit's offer", () => {
    const list = followUps(LEGS, LEGS_REPLY, undefined);
    expect(list[0]).toEqual({ label: "Yes, please", prompt: "Yes, write out the full session with sets and reps" });
    expect(list.length).toBeGreaterThan(1);
    expect(text(list)).not.toMatch(FOOD_OR_WATER);
  });

  it("drops the model's ideas about something else, and keeps the ones that fit", () => {
    const list = followUps(LEGS, LEGS_REPLY, [{ label: "Log 500ml water", prompt: "Log 500ml of water" }, { label: "Add home version", prompt: "Give me a version I can do at home" }, { label: "Add paneer", prompt: "Add paneer to dinner" }]);
    expect(list).toEqual([{ label: "Add home version", prompt: "Give me a version I can do at home" }]);
  });

  it.each([
    ["what should I eat for dinner?", /meal|protein/i, /train|task|water/i],
    ["which task should I do first?", /task/i, FOOD_OR_WATER],
    ["how much water did I drink?", /water/i, /protein|train|task/i],
  ])("stays on topic: %s", (question, wanted, unwanted) => {
    const list = followUps(question, "Here you go.", undefined);
    expect(text(list)).toMatch(wanted);
    expect(text(list)).not.toMatch(unwanted);
  });

  it("takes the topic from the reply when the message names none, and shows nothing when there is no topic", () => {
    expect(text(followUps("yes, go on", "Squats: 4 sets of 8 reps.", undefined))).toMatch(/workout/i);
    expect(followUps("I feel low today", "I'm sorry. What happened?", undefined)).toEqual([]);
  });

  it("does not turn a choice into a yes, and ignores broken ideas", () => {
    expect(text(followUps(LEGS, "Want me to write a gym version or a home version?", undefined))).not.toContain("Yes");
    expect(followUps("hmm", "Okay.", [{ label: "...", prompt: "..." }, { label: 4 }, null, "x"])).toEqual([]);
    expect(followUps("hmm", "Okay.", "nope")).toEqual([]);
  });

  it("knows a leg day from legumes", () => {
    expect(topicsOf("train legs today")).toEqual(["training"]);
    expect(topicsOf("absolutely runny legumes")).toEqual([]);
  });

  it("never names an exercise or task the person did not mention", () => {
    const after = (domain: string, type: string) => text(generateContextualSuggestions({ latestUserMessage: "done", actionExecuted: { type, status: "success", domain, details: {} } as any }));
    expect(after("workouts", "START_WORKOUT")).not.toMatch(/Incline Press|undefined/);
    expect(after("tasks", "CREATE_TASK")).not.toMatch(/coding sprint|undefined/);
    expect(after("meals", "UPSERT_MEAL")).not.toMatch(/paneer|rice|eggs/);
  });

  it("holds in the real route, when the model answers in plain text and when it offers a wrong button", async () => {
    const ask = async () => (await (await POST(new NextRequest("http://localhost/api/aria", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: LEGS }], clientDate: "2026-12-31", activeContext: { activeMealSlot: "dinner" } }) }))).json()).suggested_actions;
    m.ai.mockResolvedValue({ data: LEGS_REPLY });
    expect(text(await ask())).toContain("write out the full session");
    m.ai.mockResolvedValue({ data: JSON.stringify({ reply: LEGS_REPLY, suggested_actions: [{ label: "Log 500ml water", prompt: "Log 500ml of water" }] }) });
    const list = await ask();
    expect(list.length).toBeGreaterThan(0);
    expect(text(list)).not.toMatch(FOOD_OR_WATER);
  });
});

describe("/api/orbit/voice", () => {
  const send = (audio?: Blob) => {
    const body = new FormData();
    if (audio) body.append("audio", audio, "voice.webm");
    return HEAR(new NextRequest("http://localhost/api/orbit/voice", { method: "POST", body }));
  };
  const clip = new Blob(["sound"], { type: "audio/webm" });

  it("returns the words and nothing else", async () => {
    m.hear.mockResolvedValue("I trained legs");
    expect(await (await send(clip)).json()).toEqual({ text: "I trained legs" });
    expect(m.limit).toHaveBeenCalledWith(expect.anything(), "voice");
  });

  it("needs a signed-in person and a real recording, and spends no allowance on a bad one", async () => {
    expect((await send()).status).toBe(400);
    expect((await send(new Blob(["x"], { type: "text/plain" }))).status).toBe(400);
    m.session.mockResolvedValue(null);
    expect((await send(clip)).status).toBe(401);
    expect(m.limit).not.toHaveBeenCalled();
    expect(m.hear).not.toHaveBeenCalled();
  });

  it("stops at the limit, and says so plainly when it fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.hear.mockRejectedValue(new Error("down"));
    const failed = await send(clip);
    expect(failed.status).toBe(500);
    expect((await failed.json()).error).toMatch(/try again/i);
    m.limit.mockResolvedValue(Response.json({ error: "limit" }, { status: 429 }));
    m.hear.mockClear();
    expect((await send(clip)).status).toBe(429);
    expect(m.hear).not.toHaveBeenCalled();
  });
});
