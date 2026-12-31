import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/orbit/memoryStore", () => ({ readMemory: async () => ({ items: [], promises: [] }), changeMemory: async () => ({ remembered: [], forgotten: [] }) }));
vi.mock("@/lib/ai/usageLimit", () => ({ aiLimitGuard: async () => null }));

/** Only the workouts collection matters here; everything else reads as empty. */
const { workouts, ai, context } = vi.hoisted(() => ({
  workouts: new Map<string, any>(), ai: vi.fn(), context: vi.fn(),
}));
vi.mock("@/lib/firebaseAdmin", () => {
  const collection = (name: string) => {
    const store = name === "workouts" ? workouts : new Map<string, any>();
    const query = (filters: [string, any][]): any => ({
      where: (f: string, _op: string, v: any) => query([...filters, [f, v]]),
      limit: () => query(filters),
      get: async () => {
        const docs = Array.from(store).filter(([, d]) => filters.every(([f, v]) => d[f] === v)).map(([id, d]) => ({ id, data: () => d }));
        return { docs, empty: docs.length === 0 };
      },
    });
    return {
      ...query([]),
      add: async (d: any) => { const id = `w${store.size + 1}`; store.set(id, d); return { id }; },
      doc: (id: string) => ({
        id,
        get: async () => ({ id, exists: store.has(id), data: () => store.get(id) }),
        set: async (d: any, o?: any) => { store.set(id, o?.merge ? { ...store.get(id), ...d } : d); },
        update: async (d: any) => { store.set(id, { ...store.get(id), ...d }); },
      }),
    };
  };
  return { adminDb: { collection }, default: {} };
});
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "u1", name: "Asha" } }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai/groq", () => ({ callTextWithFallback: ai }));
vi.mock("@/lib/orbit/contextEngine", () => ({ buildOrbitContext: context }));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/aria/route";
import { executeMutation, parseMutationIntents, parseStructuredLlmResponse } from "@/lib/orbit/mutationEngine";
import { cardioActivity, cardioDetail, estimateCardioCalories, readDistanceKm, readMinutes } from "@/lib/workouts/cardio";
import { extractOrComputeWorkoutCalories } from "@/lib/workouts/workoutMeta";

const DAY = "2026-12-29";
const only = () => { expect(workouts.size).toBe(1); return Array.from(workouts.values())[0]; };
const say = async (content: string, reply: unknown) => {
  ai.mockResolvedValueOnce({ data: typeof reply === "string" ? reply : JSON.stringify(reply) });
  const res = await POST(new NextRequest("http://localhost/api/aria", {
    method: "POST", body: JSON.stringify({ messages: [{ role: "user", content }], clientDate: DAY }),
  }));
  return res.json();
};
const log = (...movements: any[]) => ({ reply: "Logged it.", actions: [{ type: "log_workout", payload: { targetDate: "today", movements } }] });
const edit = (payload: any) => ({ reply: "Changed it.", actions: [{ type: "edit_workout", payload }] });

beforeEach(() => {
  workouts.clear();
  ai.mockReset();
  context.mockResolvedValue({
    profile: { id: "p" }, preferences: { timezone: "Asia/Kolkata" }, bodyWeightEntries: [],
    meals: { all: [], today: [], recent: [] }, workouts: { all: [], today: [] }, tasks: { all: [], today: [] }, habits: { all: [], today: [] },
  });
});

describe("a run told to Orbit is saved as it was said", () => {
  it("30 minutes, no distance: saves 30 minutes and invents no distance, sets or weight", async () => {
    await say("I went for a 30 minute run", log({ name: "Running", movementType: "cardio", durationMinutes: 30 }));
    const s = only();
    expect(s.cardioLogs).toEqual([{ id: expect.any(String), activity: "running", durationMinutes: 30 }]);
    expect(s.exercises).toEqual([]);
    expect(s.durationMinutes).toBe(30);
    // It is already done: nothing is left for the person to finish.
    expect(s.status).not.toBe("in-progress");
  });

  it("keeps both numbers when both were said", async () => {
    await say("ran 5 km in 28 minutes", log({ name: "Running", movementType: "cardio", durationMinutes: 28, distanceKm: 5 }));
    expect(only().cardioLogs[0]).toMatchObject({ durationMinutes: 28, distanceKm: 5 });
  });

  it("a distance alone is saved without a made-up time", async () => {
    await say("ran 5 km", log({ name: "Running", movementType: "cardio", distanceKm: 5 }));
    expect(only().cardioLogs[0]).toMatchObject({ durationMinutes: 0, distanceKm: 5 });
  });

  it.each([
    ["no cardio label", { name: "Running", durationMinutes: 30 }, "running", 30, undefined],
    ["seconds", { name: "Morning Jog", durationSeconds: 1500 }, "running", 25, undefined],
    ["filler sets and reps", { name: "Running", sets: 1, reps: 1, weight: 0, durationMinutes: 30 }, "running", 30, undefined],
    ["numbers inside sets", { name: "Cycling", sets: [{ durationSeconds: 2400, distance: 12, distanceUnit: "km" }] }, "cycling", 40, 12],
    ["text numbers", { name: "Swimming", duration: "1 hour 10 min", distance: "800 m" }, "swimming", 70, 0.8],
    ["miles", { name: "Running", movementType: "cardio", distance: 3, distanceUnit: "miles" }, "running", 0, 4.83],
    ["skipping for time", { name: "Skipping", durationMinutes: 10 }, "jump_rope", 10, undefined],
    ["treadmill walk", { name: "Treadmill Walk", durationMinutes: 20 }, "walking", 20, undefined],
  ])("understands %s", async (_n, movement, activity, minutes, km) => {
    await say("log it", log(movement));
    const [c] = only().cardioLogs;
    expect([c.activity, c.durationMinutes, c.distanceKm]).toEqual([activity, minutes, km]);
  });

  it("lifting is saved as before, next to the run", async () => {
    await say("bench and a run", log({ name: "Bench Press", sets: 4, reps: 10, weight: 60 }, { name: "Running", movementType: "cardio", durationMinutes: 15 }));
    const s = only();
    expect(s.exercises.map((e: any) => [e.name, e.sets.length, e.sets[0].reps, e.sets[0].weight])).toEqual([["Bench Press", 4, 10, 60]]);
    expect(s.cardioLogs).toHaveLength(1);
    expect(s.status).toBe("in-progress");
  });

  it("walking lunges and counted skipping stay exercises", async () => {
    await say("log", log({ name: "Walking Lunges", sets: 3, reps: 12, weight: 10 }, { name: "Skipping", movementType: "calisthenics", sets: 3, reps: 30 }));
    const s = only();
    expect(s.exercises.map((e: any) => [e.name, e.sets.length, e.sets[0].reps])).toEqual([["Walking Lunges", 3, 12], ["Skipping", 3, 30]]);
    expect(s.cardioLogs ?? []).toEqual([]);
  });

  it("an activity SATAT has no cardio type for keeps its time, not 3 sets of 10", async () => {
    await say("yoga for 30 min", log({ name: "Yoga", movementType: "cardio", durationMinutes: 30 }));
    const s = only();
    expect(s.exercises[0].sets).toEqual([expect.objectContaining({ durationSeconds: 1800 })]);
    expect(s.cardioLogs ?? []).toEqual([]);
  });

  it("asks when neither time nor distance was said, and does not claim it was logged", async () => {
    const body = await say("I went for a run", log({ name: "Running", movementType: "cardio" }));
    expect(workouts.size).toBe(0);
    expect(body.reply).toMatch(/how long|how far/i);
    expect(body.reply).not.toMatch(/logged it/i);
    expect(body.action_executed).toBeNull();
  });
});

describe("changing and removing a run", () => {
  const start = () => say("run", log({ name: "Running", movementType: "cardio", durationMinutes: 30, distanceKm: 5 }));
  it.each([
    ["named", { exerciseName: "Running", durationMinutes: 40 }],
    ["in a list", { movements: [{ name: "Running", movementType: "cardio", durationMinutes: 40 }] }],
  ])("a correction (%s) replaces the time and keeps the distance", async (_n, payload) => {
    await start();
    await say("it was 40 minutes", edit(payload));
    const s = only();
    expect(s.cardioLogs).toEqual([{ id: expect.any(String), activity: "running", durationMinutes: 40, distanceKm: 5 }]);
    expect(s.durationMinutes).toBe(40);
    expect(s.exercises).toEqual([]);
  });

  it("removing it takes it off the day, and leaves other cardio", async () => {
    await start();
    await say("walk", log({ name: "Walking", durationMinutes: 20 }));
    await executeMutation("u1", { type: "DELETE_EXERCISE", domain: "workouts", params: { exerciseName: "run", date: DAY } }, {}, DAY);
    expect(only().cardioLogs.map((c: any) => c.activity)).toEqual(["walking"]);
  });
});

describe("only a run that happened is saved", () => {
  it.each([
    "Should I go for a run today?", "How was my run yesterday?", "Is running 5 km every day bad for my knees?",
    "I want to start cycling next month", "I want to run 10 km by March", "My period cycle is late", "I went for a run",
    "Rate my 5 km run", "My 5 km run felt hard today",
  ])("saves nothing for: %s", async (text) => {
    expect(parseMutationIntents(text, {}, text, DAY)).toEqual([]);
    await say(text, { reply: "Here is my answer." });
    expect(workouts.size).toBe(0);
  });

  it.each([
    ["I went for a 30 minute run", 1800, undefined], ["log 20 minutes of cycling", 1200, undefined],
    ["add running 2.5 km", undefined, 2.5], ["log 1 hour 15 minutes of cycling", 4500, undefined], ["log swimming 400 m", undefined, 0.4],
  ])("still reads: %s", (text, seconds, km) => {
    const [m] = parseMutationIntents(text, {}, text, DAY) as any[];
    expect([m.type, m.params.durationSeconds, m.params.distance]).toEqual(["ADD_EXERCISE", seconds, km]);
  });
});

describe("the instructions Orbit gets", () => {
  it("show how to describe cardio", async () => {
    await say("how is my training going this week", { reply: "Well." });
    const system = JSON.stringify(ai.mock.calls[0][1].messages).replace(/\\"/g, '"');
    expect(system).toContain('"movementType": "cardio"');
    expect(system).toMatch(/never (guess|estimate)/i);
  });
});

describe("cardio facts", () => {
  it("names", () => {
    expect(["Evening walk", "Rowing machine", "Stairmaster", "Trek", "Spinning"].map(cardioActivity)).toEqual(["walking", "rowing", "stair_climbing", "hiking", "cycling"]);
    expect(["Barbell Row", "Walking Lunges", "Bicycle Crunches", "Farmer's Walk", "Mountain Climbers", "Yoga", ""].map(cardioActivity)).toEqual(Array(7).fill(undefined));
  });
  it("reads times and distances from text", () => {
    expect(["30", "30 min", "1.5 hours", "1 hr 10 mins", "90 seconds", "soon"].map((t) => readMinutes(t))).toEqual([30, 30, 90, 70, 1.5, undefined]);
    expect(["5 km", "5k", "400 m", "2 miles", "10k steps", "30 min"].map((t) => readDistanceKm(t))).toEqual([5, 5, 0.4, 3.22, undefined, undefined]);
  });
  it("shows only what is known", () => {
    expect(cardioDetail({ durationMinutes: 30 })).toBe("30 min");
    expect(cardioDetail({ durationMinutes: 0, distanceKm: 5 })).toBe("5 km");
    expect(cardioDetail({ durationMinutes: 28, distanceKm: 5 })).toBe("28 min · 5 km");
  });
  it("a 30 minute run burns about what the app's own cardio form says, with no lifting added", () => {
    expect(estimateCardioCalories("running", 30, 70)).toBe(343);
    const run: any = { exercises: [], cardioLogs: [{ id: "c", activity: "running", durationMinutes: 30 }], durationMinutes: 30 };
    expect(extractOrComputeWorkoutCalories(run, 70)).toBe(343);
  });
  it("ignores impossible numbers from the AI", () => {
    const r = parseStructuredLlmResponse(JSON.stringify(log({ name: "Running", movementType: "cardio", durationMinutes: -5, distanceKm: 99999 })), {}, DAY) as any[];
    expect([r[0].params.durationSeconds, r[0].params.distance]).toEqual([undefined, undefined]);
  });
});
