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
import { changeMemory } from "@/lib/orbit/memoryStore";
import { ASK_FOR_MS, MAX_PROMISES, applyPromises, askLine, keptLine, momentIn, nextAskAt, promisesBlock, readPromises, wasKept, whenWords, type OrbitPromise } from "@/lib/orbit/promises";
import { dateInTz } from "@/lib/push/reminderRules";

(globalThis as any).React = React;
const TZ = "Asia/Kolkata";
const ten = momentIn("2026-12-31", "10:00", TZ); // a Thursday
const evening = momentIn("2026-12-31", "19:30", TZ);
const heard = (said: string, now = ten, tz = TZ) => readPromises(said, [], now, tz).add;
const local = (ms: number, tz = TZ) => `${dateInTz(new Date(ms), tz)} ${new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(ms)}`;
/** What is saved, when it is asked, and the words. */
const told = (said: string, now = ten) => heard(said, now).map((p) => [`${p.text} ${whenWords(p, dateInTz(new Date(now), TZ))}`, local(p.askAt)]);
const promise = (over: Partial<OrbitPromise> = {}): OrbitPromise => ({ id: "p1", ...heard("I'll train at 7")[0], ...over });

describe("hearing a plan", () => {
  it("asks an hour after the time they gave", () => {
    expect(told("I'll train at 7")).toEqual([["train at 7 PM", "2026-12-31 20:00"]]);
    expect(told("I’ll finish the report by 5")).toEqual([["finish the report by 5 PM", "2026-12-31 18:00"]]);
    expect(told("I'm training in 2 hours")).toEqual([["train at 12 PM", "2026-12-31 13:00"]]);
    expect(told("Tomorrow I'll train chest at 6:30 am")).toEqual([["train chest at 6:30 AM tomorrow", "2027-01-01 07:30"]]);
    expect(told("I'll call my mom at 6pm")).toEqual([["call your mom at 6 PM", "2026-12-31 19:00"]]);
  });

  it("understands a part of the day, in Hinglish too", () => {
    expect(told("I'm going to the gym after work")).toEqual([["go to the gym this evening", "2026-12-31 20:30"]]);
    expect(told("kal subah gym jaunga")).toEqual([["go to the gym tomorrow morning", "2027-01-01 11:30"]]);
    expect(told("aaj shaam ko workout karungi")).toEqual([["work out this evening", "2026-12-31 20:30"]]);
    expect(told("I'll do yoga on Monday")).toEqual([["do yoga on Monday", "2027-01-04 20:30"]]);
  });

  it("asks about sleep, and anything late, the next morning", () => {
    expect(told("I'll sleep by 11")).toEqual([["sleep by 11 PM", "2027-01-01 08:30"]]);
    expect(told("I'll go to bed at 12")).toEqual([["go to bed by midnight", "2027-01-01 08:30"]]);
    expect(told("I'll train at 9:30 pm")).toEqual([["train at 9:30 PM", "2027-01-01 08:30"]]);
    expect(told("I'll do legs this evening", evening)).toEqual([["do legs this evening", "2027-01-01 08:30"]]);
  });

  it("does not say am or pm for tomorrow when they didn't, and never means the middle of the night", () => {
    expect(told("I'll go for a run tomorrow at 7")).toEqual([["go for a run at 7 tomorrow", "2027-01-01 20:00"]]);
    expect(told("I'll finish the report by 5", momentIn("2026-12-31", "00:15", TZ))).toEqual([["finish the report by 5 PM", "2026-12-31 18:00"]]);
    expect(told("I'll train at 7", momentIn("2026-12-31", "00:15", TZ))).toEqual([["train at 7 AM", "2026-12-31 08:00"]]);
  });

  it("ignores habits, questions, maybes, things with no time and things already past", () => {
    for (const said of [
      "I'll train every day at 7", "I'll train on Saturdays", "Should I train at 7?", "If I feel ok I'll train at 7", "Maybe I'll train at 7", "I'll do it later",
      "I'll do 3 sets of squats", "I'll run 5 km", "I trained at 7", "I will not train today", "What should I train at 7?", "I had 2 rotis at 8", "I'll be fine by tomorrow",
    ]) expect(heard(said), said).toEqual([]);
    expect(heard("I'll train at 7", evening)).toEqual([]);
  });

  it("never holds anyone to eating less, and never keeps a medicine", () => {
    for (const said of ["I'll skip dinner tonight", "I'll fast until 5", "I'll eat nothing tomorrow", "I'll run at 7 to burn off lunch", "I'll take my medicine at 9"]) expect(heard(said), said).toEqual([]);
  });

  it("hears the plan in front of a question", () => {
    expect(told("I'll train at 7, what should I eat before?")).toEqual([["train at 7 PM", "2026-12-31 20:00"]]);
    expect(told("I'll train legs at 7 and then have dinner")).toEqual([["train legs at 7 PM", "2026-12-31 20:00"]]);
  });

  it("goes by the clock where the person is, also across a clock change", () => {
    const now = Date.parse("2026-12-31T20:00:00Z"); // 3 pm in New York
    expect(local(heard("I'll train at 7", now, "America/New_York")[0].askAt, "America/New_York")).toBe("2026-12-31 20:00");
    // The clocks go forward at 2 am on 8 March 2026.
    expect(new Date(momentIn("2026-03-08", "07:00", "America/New_York")).toISOString()).toBe("2026-03-08T11:00:00.000Z");
  });

  it("never asks between ten at night and seven in the morning", () => {
    for (let h = 0; h < 24; h++) {
      const now = momentIn("2026-12-31", `${String(h).padStart(2, "0")}:10`, TZ);
      for (const said of ["I'll train at 7", "I'll train tonight", "I'll run in the morning", "I'll train today", "I'll call them in 3 hours", "I'll sleep by 1", "I'll train at 5 am tomorrow", "I'll finish it by midnight"]) {
        for (const p of heard(said, now)) {
          const at = Number(local(p.askAt).slice(11, 13));
          expect(at >= 7 && at < 22, `${said} at ${h}:10 asks ${local(p.askAt)}`).toBe(true);
          expect(p.askAt, said).toBeGreaterThan(now);
        }
      }
    }
  });
});

describe("keeping the list right", () => {
  const change = (said: string, open = [promise()], now = ten) => readPromises(said, open, now, TZ);

  it("replaces a plan when the time changes", () => {
    const moved = change("Actually I'll train at 8");
    expect(moved.drop).toEqual(["p1"]);
    expect(moved.add.map((p) => p.time)).toEqual(["20:00"]);
  });

  it("lets go when they can't, when they already have, and when they ask to be left alone", () => {
    for (const said of ["I can't train today", "I trained legs, it was great", "I won’t make it to the gym", "Stop reminding me"]) expect(change(said).drop, said).toEqual(["p1"]);
    expect(change("What should I eat after?").drop).toEqual([]);
    // Tomorrow's plan stands when today's is off.
    expect(change("I can't train today", [promise({ date: "2027-01-01" })]).drop).toEqual([]);
    expect(change("I can't train tomorrow", [promise({ date: "2027-01-01" })]).drop).toEqual(["p1"]);
  });

  it("drops what is too old, keeps the list short, and knows when to look next", () => {
    const old = promise({ id: "old", askAt: ten - ASK_FOR_MS - 1 });
    const many = Array.from({ length: 12 }, (_, i) => promise({ id: `m${i}`, askAt: ten + i * 1000 }));
    const { promises } = applyPromises([old, ...many], { add: [], drop: ["m0"] }, ten, () => "n");
    expect(promises).toHaveLength(MAX_PROMISES);
    expect(promises[0].id).toBe("m1");
    expect(nextAskAt(promises)).toBe(ten + 1000);
    expect(nextAskAt([promise({ pushed: true })])).toBeNull();
  });
});

describe("saying it", () => {
  it("says when it was, seen from today", () => {
    const p = promise();
    expect(askLine(p, "2026-12-31")).toBe("You said you’d train at 7 PM. How did it go?");
    expect(askLine(p, "2027-01-01")).toBe("You said you’d train at 7 PM yesterday. How did it go?");
    const bed = { ...heard("I'll sleep by 12")[0], id: "s" };
    expect(askLine(bed, "2027-01-01")).toBe("You said you’d sleep by midnight last night. How did you sleep?");
  });

  it("praises only when the log shows it, and only for what was logged after they said it", () => {
    const p = promise();
    const session = (over: object) => [{ date: "2026-12-31", status: "completed", createdAt: ten + 9 * 3_600_000, ...over }];
    expect(wasKept(p, session({}))).toBe(true);
    expect(wasKept(p, session({ createdAt: ten - 3_600_000 }))).toBe(false);
    expect(wasKept(p, session({ status: "in-progress" }))).toBe(false);
    expect(wasKept(p, session({ date: "2026-12-30" }))).toBe(false);
    expect(wasKept(p, undefined)).toBeNull();
    expect(keptLine(p, "2026-12-31")).toBe("You said you’d train at 7 PM, and you did. That’s how it’s done.");
  });

  it("shows a card for it", () => {
    const html = renderToStaticMarkup(<OrbitGot cards={memoryCards({ promised: [promise()] }, "2026-12-31")} />);
    expect(html).toContain("Train at 7 PM");
    expect(html).toContain("I’ll ask how it went");
    expect(html).toContain("/dashboard/settings#orbit-memory");
  });

  it("tells the model about open plans only", () => {
    expect(promisesBlock([], ten, TZ)).toBe("");
    expect(promisesBlock([promise({ askAt: ten - ASK_FOR_MS - 1 })], ten, TZ)).toBe("");
    expect(promisesBlock([promise()], ten, TZ)).toContain("- train at 7 PM");
  });
});

describe("/api/aria with plans", () => {
  const USER = "user-a";
  let store: Store;
  const ask = (text: string, body: object = {}) => POST(new NextRequest("http://localhost/api/aria", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: text }], timezone: TZ, ...body }) }));
  const record = () => store.orbitMemory?.[USER] as { items: unknown[]; promises?: OrbitPromise[]; nextAskAt?: number } | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(ten);
    store = { orbitMemory: { [USER]: { items: [{ id: "k1", text: "Left knee hurts", savedAt: 1 }] } } };
    m.db = fakeDb(store);
    m.session.mockResolvedValue({ user: { id: USER, name: "Asha Rao" } });
    m.context.mockResolvedValue({});
    m.ai.mockResolvedValue({ data: JSON.stringify({ reply: "Good plan.", actions: [], suggested_actions: [] }), modelUsed: "test", tokens: {} });
    return () => { vi.useRealTimers(); };
  });

  it("saves the plan beside what it remembers, whatever format the model answers in", async () => {
    m.ai.mockResolvedValue({ data: "Good plan.", modelUsed: "test", tokens: {} });
    const body = await (await ask("I'll train at 7")).json();
    expect(body.memory.promised[0]).toMatchObject({ text: "train", time: "19:00" });
    expect(record()!.promises).toHaveLength(1);
    expect(record()!.nextAskAt).toBe(momentIn("2026-12-31", "20:00", TZ));
    expect(record()!.items).toHaveLength(1);
    // Nothing is logged for something that hasn't happened.
    expect(body.action_executed ?? null).toBeNull();
    expect(store.workouts ?? {}).toEqual({});
  });

  it("uses the phone's timezone, and falls back when it is nonsense", async () => {
    await ask("I'll train tomorrow at 9 am", { timezone: "America/New_York" });
    expect(record()!.promises![0].tz).toBe("America/New_York");
    const res = await ask("I'll run at 6 pm", { timezone: "Mars/Base" });
    expect(res.status).toBe(200);
    expect(record()!.promises!.some((p) => p.tz === TZ)).toBe(true);
  });

  it("knows the plan in the next message, and keeps it when something else is remembered", async () => {
    await ask("I'll train at 7");
    await ask("my shoulder hurts");
    expect(record()!.promises).toHaveLength(1);
    expect(m.ai.mock.calls[1][1].messages[0].content).toContain("- train at 7 PM");
  });

  it("answers as usual when the plan can't be saved, and claims nothing", async () => {
    m.db.runTransaction = async () => { throw new Error("down"); };
    const body = await (await ask("I'll train at 7")).json();
    expect(body.reply).toBe("Good plan.");
    expect(body.memory).toBeUndefined();
  });

  it("lists plans, forgets one, and leaves out what is too old", async () => {
    await ask("I'll train at 7");
    const list = await (await GET()).json();
    expect(list.promises).toHaveLength(1);
    const del = await DELETE(new NextRequest("http://localhost/api/orbit/memory", { method: "DELETE", body: JSON.stringify({ id: list.promises[0].id }) }));
    expect(del.status).toBe(200);
    expect(record()!.promises).toBeUndefined();
    expect(record()!.nextAskAt).toBeUndefined();
    expect(record()!.items).toHaveLength(1);
    await ask("I'll train at 7");
    vi.setSystemTime(ten + 3 * 86_400_000);
    expect((await (await GET()).json()).promises).toEqual([]);
  });

  it("two changes at once don't undo each other", async () => {
    await changeMemory(USER, { remember: ["Hates running"], forget: [] });
    await ask("I'll train at 7");
    expect(record()!.items).toHaveLength(2);
    expect(record()!.promises).toHaveLength(1);
  });
});
