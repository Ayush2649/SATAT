import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import webpush from "web-push";

vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: { collection: vi.fn() } }));
vi.mock("web-push", () => ({
  default: { setVapidDetails: vi.fn(), sendNotification: vi.fn().mockResolvedValue({ statusCode: 201 }) },
}));

import { GET } from "@/app/api/push/cron/route";

const NOW = new Date("2026-12-16T07:30:00Z"); // 13:00 in India
const sub = (userId: string, n = 1) => ({
  id: `sub-${userId}-${n}`,
  data: () => ({ userId, subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${userId}-${n}`, keys: { p256dh: "k", auth: "a" } } }),
});

/** In-memory Firestore: rows per collection, equality filters only. Records every filter used. */
function fakeDb(data: Record<string, any[]>, opts: { failOn?: string } = {}) {
  const queries: Array<{ col: string; filters: Record<string, unknown> }> = [];
  vi.mocked(adminDb.collection).mockImplementation(((col: string) => {
    const make = (filters: Record<string, unknown>): any => ({
      where: (f: string, _op: string, v: unknown) => make({ ...filters, [f]: v }),
      get: async () => {
        if (Object.keys(filters).length) queries.push({ col, filters });
        if (opts.failOn === col && Object.keys(filters).length) throw new Error("firestore down");
        const rows = (data[col] ?? []).filter((r) => Object.entries(filters).every(([k, v]) => (r.data ? r.data()[k] : r[k]) === v));
        return { docs: rows.map((r, i) => (r.data ? r : { id: `${col}-${i}`, data: () => r })) };
      },
      doc: () => ({ set: vi.fn().mockResolvedValue(undefined), delete: vi.fn().mockResolvedValue(undefined) }),
    });
    return make({});
  }) as any);
  return queries;
}

const run = async () => {
  const res = await GET(new NextRequest("http://localhost/api/push/cron", { headers: { authorization: "Bearer s3cret" } }));
  return res.json();
};
const sentBodies = () => vi.mocked(webpush.sendNotification).mock.calls.map((c) => JSON.parse(c[1] as string));
const prefs = (id: string, p: Record<string, unknown>) => ({ id, data: () => ({ timezone: "Asia/Kolkata", ...p }) });

describe("cron sends a reminder only when the thing is not done", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    process.env.CRON_SECRET = "s3cret";
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub";
    process.env.VAPID_PRIVATE_KEY = "priv";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("skips lunch when lunch is logged today, and reads only that user's meals for their own day", async () => {
    const queries = fakeDb({
      push_subscriptions: [sub("u1")],
      notificationPrefs: [prefs("u1", { lunchTime: "13:00" })],
      meals: [{ userId: "u1", date: "2026-12-16", mealType: "lunch" }, { userId: "u2", date: "2026-12-16", mealType: "lunch" }],
    });
    const body = await run();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
    expect(body.sent).toBe(0);
    expect(body.notNeeded).toBe(1);
    expect(queries).toEqual([{ col: "meals", filters: { userId: "u1", date: "2026-12-16" } }]);
  });

  it("sends lunch when only breakfast is logged, or when the lunch was logged yesterday", async () => {
    fakeDb({
      push_subscriptions: [sub("u1")],
      notificationPrefs: [prefs("u1", { lunchTime: "13:00" })],
      meals: [{ userId: "u1", date: "2026-12-16", mealType: "breakfast" }, { userId: "u1", date: "2026-12-15", mealType: "lunch" }],
    });
    await run();
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(sentBodies()[0].url).toBe("/dashboard/diet");
  });

  it("skips the workout reminder when a session is dated today", async () => {
    fakeDb({
      push_subscriptions: [sub("u1")],
      notificationPrefs: [prefs("u1", { workoutTime: "13:00", lunchTime: "09:00" })],
      workouts: [{ userId: "u1", date: "2026-12-16", status: "in-progress" }],
    });
    await run();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });

  it("task reminder: silent with nothing due, otherwise says how many, on every device", async () => {
    fakeDb({
      push_subscriptions: [sub("u1", 1), sub("u1", 2), sub("u2")],
      notificationPrefs: [prefs("u1", { taskReminderTime: "13:00", lunchTime: "09:00" }), prefs("u2", { taskReminderTime: "13:00", lunchTime: "09:00" })],
      tasks: [
        { userId: "u1", status: "pending" }, { userId: "u1", status: "pending", dueDate: "2026-12-16" },
        { userId: "u1", status: "pending", dueDate: "2026-12-20" }, { userId: "u1", status: "completed" },
        { userId: "u2", status: "pending", dueDate: "2026-12-25" },
      ],
    });
    await run();
    expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    for (const b of sentBodies()) expect(b.body).toBe("You have 2 tasks pending. Knock them out before bed.");
  });

  it("ignores saved off switches: a user who turned meals off still gets the lunch reminder", async () => {
    fakeDb({ push_subscriptions: [sub("u1")], notificationPrefs: [prefs("u1", { lunchTime: "13:00", mealReminders: false })] });
    await run();
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("a user with no saved settings gets the default times in India time", async () => {
    fakeDb({ push_subscriptions: [sub("u9")], notificationPrefs: [] }); // default lunch 13:00 IST = NOW
    await run();
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("sends anyway when the day's data cannot be read", async () => {
    fakeDb({ push_subscriptions: [sub("u1")], notificationPrefs: [prefs("u1", { lunchTime: "13:00" })], meals: [{ userId: "u1", date: "2026-12-16", mealType: "lunch" }] }, { failOn: "meals" });
    await run();
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("uses the user's own calendar day: late evening in Los Angeles is still the 15th", async () => {
    // NOW is 23:30 on 15 Dec in Los Angeles
    const queries = fakeDb({
      push_subscriptions: [sub("u1")],
      notificationPrefs: [{ id: "u1", data: () => ({ timezone: "America/Los_Angeles", dinnerTime: "23:30" }) }],
      meals: [{ userId: "u1", date: "2026-12-15", mealType: "dinner" }],
    });
    await run();
    expect(queries[0].filters.date).toBe("2026-12-15");
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });
});

describe("cron run stays on the minute it started in, and one user cannot stop another", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    process.env.CRON_SECRET = "s3cret";
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub";
    process.env.VAPID_PRIVATE_KEY = "priv";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("a slow read that runs past the minute does not drop the user's later reminders", async () => {
    fakeDb({
      push_subscriptions: [sub("u1")],
      notificationPrefs: [prefs("u1", { lunchTime: "13:00", taskReminderTime: "13:00" })],
      tasks: [{ userId: "u1", status: "pending" }],
    });
    const realSend = vi.mocked(webpush.sendNotification);
    realSend.mockImplementation((async () => { vi.setSystemTime(new Date(Date.now() + 61_000)); return { statusCode: 201 }; }) as any);
    await run();
    expect(sentBodies().map((b) => b.url)).toEqual(["/dashboard/diet", "/dashboard/tasks"]);
  });

  it("a user whose data breaks the run does not stop the next user", async () => {
    fakeDb({
      push_subscriptions: [
        { id: "bad", data: () => ({ userId: "u1", subscription: { get endpoint(): string { throw new Error("corrupt"); }, keys: {} } }) },
        sub("u2"),
      ],
      notificationPrefs: [prefs("u1", { lunchTime: "13:00" }), prefs("u2", { lunchTime: "13:00" })],
    });
    const body = await run();
    expect(body.ok).toBe(true);
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  });
});
