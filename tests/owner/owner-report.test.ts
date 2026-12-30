import { beforeEach, describe, expect, it, vi } from "vitest";
import { isOwner } from "@/lib/owner/access";
import { buildOwnerReport, type OwnerInput } from "@/lib/owner/report";
import { PRIVACY_SECTIONS } from "@/lib/legal";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 30, 6); // 30 Dec, 11:30 am in India
const ago = (days: number) => NOW - days * DAY;

describe("who can open the Owner page", () => {
  const env = { OWNER_ACCOUNTS: " Owner@Example.com , 12345 " };
  it("opens for a listed email or account id only", () => {
    expect(isOwner({ user: { id: "9", email: "owner@example.com" } }, env)).toBe(true);
    expect(isOwner({ user: { id: "12345", email: null } }, env)).toBe(true);
    expect(isOwner({ user: { id: "9", email: "friend@example.com" } }, env)).toBe(false);
    expect(isOwner({ user: { id: "123", email: "owner@example.com.evil.test" } }, env)).toBe(false);
  });
  it("stays shut when nobody is listed or signed in", () => {
    expect(isOwner({ user: { id: "9", email: "owner@example.com" } }, {})).toBe(false);
    expect(isOwner({ user: { id: "", email: "" } }, { OWNER_ACCOUNTS: " , ," })).toBe(false);
    expect(isOwner(null, env)).toBe(false);
  });
});

const input = (over: Partial<OwnerInput> = {}): OwnerInput => ({
  ownerId: "owner",
  users: [
    { id: "owner", joinedAt: ago(90), openedAt: NOW },
    { id: "user-stayed", joinedAt: ago(20), openedAt: ago(0.1) },
    { id: "user-left", joinedAt: ago(20), openedAt: ago(18) },
    { id: "user-new", joinedAt: ago(2), openedAt: ago(1.2) },
  ],
  profiles: {
    owner: { completedAt: ago(90), heardFrom: "google" },
    "user-stayed": { completedAt: ago(20), heardFrom: "friend" },
    "user-left": { completedAt: ago(20) },
  },
  usage: {
    owner: { day: "2026-12-30", counts: { scan: 9 }, month: "2026-12", monthCounts: { scan: 30 }, windows: {} },
    "user-stayed": { day: "2026-12-30", counts: { scan: 2 }, month: "2026-12", monthCounts: { scan: 30, orbit: 4 }, windows: {} },
    "user-left": { day: "2026-11-12", counts: { scan: 5 }, month: "2026-11", monthCounts: { scan: 30 }, windows: {} },
  },
  billing: { "user-stayed": { proUntil: ago(3), trialUsed: true }, "user-new": { proUntil: NOW + 5 * DAY, trialUsed: true } },
  ...over,
});

describe("the numbers on the Owner page", () => {
  const r = () => buildOwnerReport(input(), NOW);

  it("counts people without the owner", () => {
    expect(r().people).toEqual({ total: 3, newThisWeek: 1, finishedSetup: 2, activeToday: 1, activeThisWeek: 2 });
  });
  it("counts who came back 7 days after joining, only among people who joined that long ago", () => {
    expect(r().cameBack).toEqual({ returned: 1, eligible: 2 });
  });
  it("adds up AI use for today and this month, ignoring old days, old months and the owner", () => {
    const ai = Object.fromEntries(r().ai.map(a => [a.feature, [a.today, a.month]]));
    expect(ai).toMatchObject({ scan: [2, 30], orbit: [0, 4], voice: [0, 0] });
  });
  it("counts people at a limit using the plan they are on", () => {
    expect(r().atLimit).toBe(1);
    const pro = input({ billing: { "user-stayed": { proUntil: NOW + DAY, paidOnce: true } } });
    expect(buildOwnerReport(pro, NOW).atLimit).toBe(0);
  });
  it("splits running trials from paid Pro", () => {
    expect(r().plans).toEqual({ trial: 1, paid: 0, trialsStarted: 2 });
  });
  it("lists where people heard about SATAT, with those who skipped", () => {
    expect(r().sources).toEqual([{ label: "A friend", count: 1 }, { label: "Skipped", count: 1 }]);
  });
  it("lists people by last opened, with a short id and no owner", () => {
    expect(r().rows.map(x => x.id)).toEqual(["user-stayed", "user-new", "user-left"]);
    expect(r().rows[0]).toMatchObject({ shortId: "stayed", plan: "Free", setup: true, aiThisMonth: 34 });
    expect(r().rows[1]).toMatchObject({ plan: "Trial", setup: false, aiThisMonth: 0 });
  });
  it("copes with an empty app", () => {
    const empty = buildOwnerReport({ ownerId: "owner", users: [], profiles: {}, usage: {}, billing: {} }, NOW);
    expect(empty.people.total).toBe(0);
    expect(empty.rows).toEqual([]);
  });
});

/** Fails if the page ever downloads a meal or workout, or asks for more of a profile than it needs. */
const db = vi.hoisted(() => ({ data: {} as Record<string, Record<string, any>>, selected: [] as string[][] }));
vi.mock("@/lib/firebaseAdmin", () => {
  const PRIVATE = ["meals", "workouts"];
  const query = (name: string, filters: [string, unknown][] = [], fields?: string[]): any => ({
    where: (f: string, op: string, v: unknown) => { if (op !== "==") throw new Error("needs an index"); return query(name, [...filters, [f, v]], fields); },
    select: (...f: string[]) => { db.selected.push([name, ...f]); return query(name, filters, f); },
    count: () => ({ get: async () => ({ data: () => ({ count: Object.values(db.data[name] ?? {}).filter(d => filters.every(([f, v]) => d[f] === v)).length }) }) }),
    get: async () => {
      if (PRIVATE.includes(name)) throw new Error(`${name} must only be counted`);
      if (name === "userProfiles" && !fields) throw new Error("profile read without select");
      return { docs: Object.entries(db.data[name] ?? {}).map(([id, d]) => ({ id, data: () => d, get: (p: string) => p.split(".").reduce((o: any, k) => o?.[k], d) })) };
    },
  });
  const auth = {
    listUsers: async (_n: number, page?: string) => page
      ? { users: [{ uid: "u2", metadata: { creationTime: new Date(ago(1)).toUTCString(), lastSignInTime: new Date(ago(1)).toUTCString(), lastRefreshTime: null } }] }
      : { users: [{ uid: "u1", metadata: { creationTime: new Date(ago(10)).toUTCString(), lastSignInTime: new Date(ago(10)).toUTCString(), lastRefreshTime: new Date(ago(1)).toUTCString() } }], pageToken: "2" },
  };
  return { adminDb: { collection: (n: string) => query(n) }, default: { auth: () => auth } };
});

describe("loading the numbers", () => {
  beforeEach(() => { db.selected = []; });

  it("only counts meals and workouts, and leaves out the owner's", async () => {
    const { loadOwnerReport } = await import("@/lib/owner/load");
    db.data = {
      meals: {
        a: { userId: "u1", date: "2026-12-30", name: "secret thali" }, b: { userId: "u1", date: "2026-12-29" },
        c: { userId: "owner", date: "2026-12-30" }, d: { userId: "u1", date: "2026-10-01" },
      },
      workouts: { w: { userId: "u2", date: "2026-12-30" } },
      userProfiles: { u1: { completedAt: 1, baseline: { heardFrom: "instagram", weightKg: 71 } } },
      aiUsage: { [encodeURIComponent("u1")]: { day: "2026-12-30", counts: { orbit: 3 }, month: "2026-12", monthCounts: { orbit: 3 }, windows: {} } },
      billing: {},
    };
    const report = await loadOwnerReport("owner", NOW);
    expect(report.people.total).toBe(2); // both pages of accounts
    expect(report.people.activeThisWeek).toBe(2);
    expect(report.daily).toHaveLength(14);
    expect(report.daily.at(-1)).toEqual({ date: "2026-12-30", meals: 1, workouts: 1 });
    expect(report.daily.at(-2)).toEqual({ date: "2026-12-29", meals: 1, workouts: 0 });
    expect(report.rows.find(r => r.id === "u1")).toMatchObject({ meals: 3, workouts: 0 });
    expect(db.selected).toEqual([["userProfiles", "completedAt", "baseline.heardFrom"]]);
    expect(JSON.stringify(report)).not.toMatch(/secret|thali|71/);
  });
});

describe("the Privacy Policy", () => {
  it("says what the owner can and can't see", () => {
    const text = PRIVACY_SECTIONS.find(s => s.heading === "How we see SATAT being used")!.body.join(" ");
    for (const part of [/last opened/, /how many meals and workouts/, /AI requests/, /where you heard about SATAT/, /doesn't show/, /messages to Orbit/]) expect(text).toMatch(part);
  });
});
