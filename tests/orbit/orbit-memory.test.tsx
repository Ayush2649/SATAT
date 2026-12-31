import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { fakeDb, type Store } from "../account/fakeFirestore";

const m = vi.hoisted(() => ({ db: {} as any, ai: vi.fn(), context: vi.fn(), session: vi.fn() }));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: new Proxy({}, { get: (_t, key) => m.db[key] }) }));
vi.mock("@/lib/ai/usageLimit", async (original) => ({ ...(await original<object>()), aiLimitGuard: async () => null }));
vi.mock("next-auth", () => ({ getServerSession: m.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai/groq", () => ({ callTextWithFallback: m.ai }));
vi.mock("@/lib/orbit/contextEngine", () => ({ buildOrbitContext: m.context }));

import { POST } from "@/app/api/aria/route";
import { DELETE, GET } from "@/app/api/orbit/memory/route";
import OrbitGot from "@/components/orbit/OrbitGot";
import { memoryCards } from "@/lib/orbit/gotCards";
import { heardFacts } from "@/lib/orbit/heardFacts";
import { MAX_MEMORIES, applyMemoryChange, careBlock, memoryBlock, readMemoryChange, type MemoryItem } from "@/lib/orbit/memory";
import { parseMutationIntents } from "@/lib/orbit/mutationEngine";

(globalThis as any).React = React;
const item = (id: string, text: string): MemoryItem => ({ id, text, savedAt: 1 });
const remember = (text: string, quote: string) => ({ remember: [{ text, quote }] });

describe("what Orbit may remember", () => {
  it("keeps what the person said, in any language", () => {
    expect(readMemoryChange(remember("Left knee hurts on squats", "my left knee hurts"), "Ugh, my LEFT knee hurts!", []).remember).toEqual(["Left knee hurts on squats"]);
    expect(readMemoryChange(remember("Knee pain", "ghutna dard"), "mera ghutna dard kar raha hai", []).remember).toEqual(["Knee pain"]);
    expect(readMemoryChange(remember("Doesn't eat eggs", "अंडे नहीं खाता"), "मैं अंडे नहीं खाता।", []).remember).toEqual(["Doesn't eat eggs"]);
    expect(readMemoryChange(remember("Allergic to peanuts", "allergic to peanuts"), "remember that I am allergic to peanuts", []).remember).toEqual(["Allergic to peanuts"]);
  });

  it("never keeps a guess, a medicine, a condition, a password or contact details", () => {
    expect(readMemoryChange(remember("Is vegetarian", "I am vegetarian"), "I had paneer for lunch", []).remember).toEqual([]);
    expect(readMemoryChange(remember("Hates running", ""), "I hate running", []).remember).toEqual([]);
    for (const said of ["I have diabetes", "I take 500 mg metformin", "I have high blood pressure", "I am pregnant", "my password is tiger22", "mail me at a@b.com", "call 9876543210 for me"]) {
      expect(readMemoryChange(remember(said, said), said, []).remember, said).toEqual([]);
    }
    // The model can't hide it by rewording.
    expect(readMemoryChange(remember("Avoids sugar", "I have diabetes"), "I have diabetes", []).remember).toEqual([]);
  });

  it("copes with anything the model sends", () => {
    for (const odd of [null, "text", [], { remember: "x", forget: 3 }, { remember: [null, "x", { text: 5, quote: 6 }] }]) {
      expect(readMemoryChange(odd, "hello there", [])).toEqual({ remember: [], forget: [] });
    }
    expect(readMemoryChange(remember("x".repeat(200), "hello there"), "hello there", []).remember).toEqual([]);
  });

  it("forgets only something on the list that the person mentioned", () => {
    const known = [item("k1", "Left knee hurts")];
    const said = "my knee is fine now";
    expect(readMemoryChange({ forget: [{ id: "k1", quote: said }] }, said, known).forget).toEqual(["k1"]);
    expect(readMemoryChange({ forget: [{ id: "zz", quote: said }] }, said, [item("k2", "Trains at 7 pm")]).forget).toEqual([]);
    expect(readMemoryChange({ forget: [{ id: "k1", quote: "forget my knee" }] }, "hi, what's for dinner?", known).forget).toEqual([]);
  });

  it("does not repeat itself, and drops the oldest harmless thing when full", () => {
    let n = 0;
    const same = applyMemoryChange([item("a", "Trains at 7 pm")], { remember: ["trains at 7 PM."], forget: [] }, 5, () => `n${n++}`);
    expect(same.items).toHaveLength(1);
    expect(same.note.remembered).toEqual([]);
    const full = [...Array.from({ length: MAX_MEMORIES - 1 }, (_, i) => item(`i${i}`, `Fact ${i}`)), item("nut", "Allergic to peanuts")];
    const after = applyMemoryChange(full, { remember: ["Hates running"], forget: [] }, 5, () => "new").items;
    expect(after).toHaveLength(MAX_MEMORIES);
    expect(after[0].text).toBe("Hates running");
    expect(after.some((i) => i.id === "nut")).toBe(true);
    expect(after.some((i) => i.text === `Fact ${MAX_MEMORIES - 2}`)).toBe(false);
  });

  it("shows a card for each, and says nothing when there is nothing", () => {
    const html = renderToStaticMarkup(<OrbitGot cards={memoryCards({ remembered: ["Left knee hurts"], forgotten: ["Trains at 7 pm"] }, "2026-12-31")} />);
    expect(html).toContain("I’ll remember this");
    expect(html).toContain("Forgotten");
    expect(html).toContain('href="/dashboard/settings#orbit-memory"');
    expect(memoryCards(undefined, "2026-12-31")).toEqual([]);
    expect(memoryBlock([], "Asha")).toBe("");
  });
});

describe("what is kept even when the model says nothing", () => {
  const heard = (said: string) => readMemoryChange(null, said, []).remember;
  it.each([
    ["I have knee pain", "Knee pain"],
    ["But didn't I say a while before that I have knee pain, and you are suggesting these exercises?", "Knee pain"],
    ["I have knee pain, give me a leg workout", "Knee pain"],
    ["I’ve been having lower back pain since Monday", "Lower back pain"],
    ["I have a bit of pain in my left knee", "Left knee pain"],
    ["my right shoulder still hurts when I bench", "Right shoulder pain"],
    ["I injured my ankle last month", "Ankle injury"],
    ["I have a bad knee", "Knee pain"],
    ["my back is fine now, but I have knee pain", "Knee pain"],
    ["Mujhe ghutne me dard hai", "Knee pain"],
    ["I'm allergic to peanuts", "Allergic to peanuts"],
    ["i am severely allergic to peanut butter", "Allergic to peanut butter"],
    ["I have a peanut allergy", "Allergic to peanut"],
    ["I don't eat eggs", "Doesn't eat eggs"],
    ["i never eat eggs or fish", "Doesn't eat eggs or fish"],
    ["I don't eat eggs in the morning", "Doesn't eat eggs"],
    ["I'm a pure vegetarian", "Vegetarian"],
  ])("%s", (said, kept) => expect(heard(said)).toEqual([kept]));

  it.each([
    "I don't have knee pain", "I have no knee pain", "my knee pain is gone", "my knee is fine now", "I used to have back pain", "my mom has knee pain",
    "what helps with knee pain?", "I have back day tomorrow", "I hurt my feelings", "I have hip thrusts today", "log my back workout",
    "I don't eat much", "I don't eat breakfast", "I can't eat eggs today", "I don't eat before training", "I'm allergic to it", "I have diabetes", "I ate 2 eggs",
  ])("nothing from: %s", (said) => expect(heard(said)).toEqual([]));

  it("does not repeat the model's own note or something already known", () => {
    const said = "my left knee hurts on squats";
    expect(readMemoryChange(remember("Left knee hurts on squats", said), said, []).remember).toEqual(["Left knee hurts on squats"]);
    expect(readMemoryChange(null, said, [item("k", "Bad knees")]).remember).toEqual([]);
    expect(heardFacts("")).toEqual([]);
  });
});

describe("training limits when something hurts", () => {
  it.each([
    ["Knee pain", "Knee: no squats"], ["Left knee hurts on squats", "Knee: no squats"], ["Lower back pain", "Back: no deadlifts"], ["Right shoulder injury", "Shoulder: no overhead"],
    ["Wrist pain", "Elbow or wrist"], ["Ankle injury", "Lower leg or foot"], ["Neck pain", "Neck: no shrugs"],
  ])("%s", (text, rule) => {
    const block = careBlock([item("k", text)], "");
    expect(block).toContain(rule);
    expect(block.match(/^- /gm)).toHaveLength(1);
  });
  it("counts pain said in this very message, and nothing else", () => {
    expect(careBlock([], "I have knee pain, give me a leg workout")).toContain("Knee: no squats");
    expect(careBlock([item("a", "Trains back on Mondays"), item("b", "Allergic to peanuts")], "give me a back workout")).toBe("");
    expect(careBlock([], "what helps with knee pain?")).toBe("");
  });
});

describe("things about the person are not logged as meals", () => {
  it.each(["I don't eat eggs", "i dont eat eggs", "I do not eat chicken", "I never eat breakfast", "I can’t have milk", "I usually have eggs for breakfast", "I eat dinner at 10 pm"])("%s", (text) => {
    expect(parseMutationIntents(text, {}, text, "2026-12-31").filter((x) => x.type === "UPSERT_MEAL")).toEqual([]);
  });
  it.each(["I ate 2 eggs", "I had dal and rice for lunch", "log 2 rotis and dal for dinner", "I eat 2 eggs"])("still logs: %s", (text) => {
    expect(parseMutationIntents(text, {}, text, "2026-12-31").some((x) => x.type === "UPSERT_MEAL")).toBe(true);
  });
});

describe("/api/aria with memory", () => {
  let store: Store;
  const USER = "user-a";
  const ask = async (text: string) => (await POST(new NextRequest("http://localhost/api/aria", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: text }], clientDate: "2026-12-31" }) }))).json();
  const answers = (a: object | string) => m.ai.mockResolvedValue({ data: typeof a === "string" ? a : JSON.stringify(a) });
  const prompt = () => m.ai.mock.calls.at(-1)![1].messages[0].content as string;

  beforeEach(() => {
    store = { orbitMemory: { [USER]: { items: [item("k1", "Left knee hurts on squats")] }, "user-b": { items: [item("b1", "Secret of another person")] } } };
    m.db = fakeDb(store);
    m.ai.mockReset();
    m.session.mockResolvedValue({ user: { id: USER, name: "Asha" } });
    m.context.mockResolvedValue({ preferences: { timezone: "Asia/Kolkata" }, meals: { all: [], today: [] }, workouts: { all: [], today: [] }, tasks: { all: [], today: [] } });
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  it("tells the model what this person said before, and nobody else's", async () => {
    answers({ reply: "Swap squats for hip thrusts today." });
    const body = await ask("what should I train today?");
    expect(prompt()).toContain("[k1] Left knee hurts on squats");
    expect(prompt()).not.toContain("Secret of another person");
    expect(body.reply).toBe("Swap squats for hip thrusts today.");
    expect(body.memory).toBeUndefined();
  });

  it("saves a new fact and reports exactly what was saved", async () => {
    answers({ reply: "Noted. What time do you train?", ...remember("Doesn't eat eggs", "I don't eat eggs") });
    const body = await ask("I don't eat eggs");
    expect(body.memory).toEqual({ remembered: ["Doesn't eat eggs"], forgotten: [] });
    expect(body.action_executed).toBeNull();
    expect((store.orbitMemory[USER].items as MemoryItem[]).map((i) => i.text)).toEqual(["Doesn't eat eggs", "Left knee hurts on squats"]);
  });

  it("keeps knee pain when the model answers in plain text, and the next chat knows it", async () => {
    store.orbitMemory = {};
    answers("Sorry to hear that. Where does it hurt?");
    expect((await ask("I have knee pain")).memory).toEqual({ remembered: ["Knee pain"], forgotten: [] });
    answers({ reply: "Hip thrusts today." });
    await ask("I want to train legs today, what should be the structure?");
    expect(prompt()).toMatch(/\[\w+\] Knee pain/);
    expect(prompt()).toContain("Knee: no squats of any kind");
  });

  it("asks every model for the structured answer that memory needs, even for a plain question", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.ai.mockRejectedValueOnce(Object.assign(new Error("limit"), { status: 429 })).mockResolvedValueOnce({ data: '{"reply":"Noted."}' });
    const body = await ask("my right shoulder hurts, what should I train?");
    expect(m.ai.mock.calls.map((c) => c[1].jsonMode)).toEqual([true, true]);
    expect(prompt()).toContain("ALWAYS answer with one JSON object");
    expect(body.memory).toEqual({ remembered: ["Right shoulder pain"], forgotten: [] });
  });

  it("shows the words, not code, when the structured answer is broken or has no words", async () => {
    answers('{"reply": "Squats are out.\nTry \\"hip thrusts\\"", "suggested_actions": [');
    expect((await ask("what should I train today?")).reply).toBe('Squats are out.\nTry "hip thrusts"');
    answers("{}");
    expect((await ask("what should I train today?")).reply).toMatch(/once more/);
  });

  it("replaces a fact that changed", async () => {
    answers({ reply: "Good to hear.", forget: [{ id: "k1", quote: "my knee is fine now" }] });
    expect((await ask("my knee is fine now")).memory).toEqual({ remembered: [], forgotten: ["Left knee hurts on squats"] });
    expect(store.orbitMemory[USER].items).toEqual([]);
  });

  it("still answers when the memory can't be read or saved, and claims nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.db = { collection: () => ({ doc: () => ({ get: async () => { throw new Error("down"); } }) }), runTransaction: async () => { throw new Error("down"); } };
    answers({ reply: "Ease off squats.", ...remember("Knee hurts", "my knee hurts") });
    const body = await ask("my knee hurts");
    expect(body.reply).toBe("Ease off squats.");
    expect(body.memory).toBeUndefined();
  });

  it("asks for a short, coach-like reply with one next step", async () => {
    answers("Fine.");
    await ask("what should I eat today?");
    expect(prompt()).toContain("1 to 3 short sentences, under 50 words");
    expect(prompt()).toContain("exactly one next step or one question");
    expect(prompt()).toContain("Suggest ONE next meal");
    expect(prompt()).not.toMatch(/200 words|3-meal action plan|type \/workout/);
  });

  it("never shows the person raw JSON when the backup model answers", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.ai.mockRejectedValueOnce(Object.assign(new Error("limit"), { status: 429 })).mockResolvedValueOnce({ data: '{"reply":"Have paneer tonight."}' });
    expect((await ask("what should I eat today?")).reply).toBe("Have paneer tonight.");
  });

  it("keeps every memory in the prompt when there is a lot of other data, on the backup models too", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.orbitMemory[USER].items = Array.from({ length: MAX_MEMORIES }, (_, i) => item(`m${i}`, `Fact ${i} `.padEnd(90, "x")));
    const tasks = Array.from({ length: 400 }, (_, i) => ({ id: `t${i}`, title: `Task ${i} `.repeat(8), status: "pending" }));
    m.context.mockResolvedValue({ preferences: { timezone: "Asia/Kolkata" }, tasks: { all: tasks, today: tasks } });
    m.ai.mockRejectedValueOnce(Object.assign(new Error("limit"), { status: 429 })).mockResolvedValueOnce({ data: "ok" });
    await ask("which tasks are pending?");
    for (const call of m.ai.mock.calls) {
      const text = call[1].messages[0].content as string;
      expect(text).toContain(`[m${MAX_MEMORIES - 1}]`);
      expect(text).toContain("WHAT TO REMEMBER:");
      expect(text.length).toBeLessThan(14_000);
    }
    expect(m.ai).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])("a very long message never pushes an allergy out of the prompt (extra care: %s)", async (healthSensitive) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    store.orbitMemory[USER].items = [...Array.from({ length: MAX_MEMORIES - 1 }, (_, i) => item(`m${i}`, `Fact ${i} `.padEnd(90, "x"))), item("nut", "Allergic to peanuts")];
    m.context.mockResolvedValue({ preferences: { timezone: "Asia/Kolkata" }, healthSensitive });
    answers("ok");
    await ask("what should I eat today? " + "x ".repeat(3900));
    expect(prompt()).toContain("[nut] Allergic to peanuts");
    expect(prompt()).toContain("never show the [id]");
  });

  it("lists and deletes only the signed-in person's own", async () => {
    const del = (body: unknown) => DELETE(new NextRequest("http://localhost/api/orbit/memory", { method: "DELETE", body: JSON.stringify(body) }));
    expect((await (await GET()).json()).items).toHaveLength(1);
    expect((await del({})).status).toBe(400);
    expect((await del({ id: "b1" })).status).toBe(200);
    expect(store.orbitMemory["user-b"].items).toHaveLength(1);
    expect((await del({ id: "k1" })).status).toBe(200);
    expect(store.orbitMemory[USER].items).toEqual([]);
    expect((await del({ all: true })).status).toBe(200);
    expect(store.orbitMemory[USER]).toBeUndefined();
    m.session.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await del({ all: true })).status).toBe(401);
    expect(store.orbitMemory["user-b"].items).toHaveLength(1);
  });
});

describe("a slow memory", () => {
  it("does not hold up the reply", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    m.session.mockResolvedValue({ user: { id: "user-a", name: "Asha" } });
    m.context.mockResolvedValue({ preferences: { timezone: "Asia/Kolkata" } });
    m.db = { collection: () => ({ doc: () => ({ get: () => new Promise(() => {}) }) }) };
    m.ai.mockReset().mockResolvedValue({ data: '{"reply":"Have paneer tonight."}' });
    const reply = POST(new NextRequest("http://localhost/api/aria", { method: "POST", body: JSON.stringify({ message: "what should I eat today?" }) }));
    await vi.advanceTimersByTimeAsync(2000);
    expect((await (await reply).json()).reply).toBe("Have paneer tonight.");
    vi.useRealTimers();
  });
});
