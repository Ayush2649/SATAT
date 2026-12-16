import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cachedRead, invalidateReads, clearReadCache, READ_TTL_MS } from "@/lib/readCache";

describe("cachedRead", () => {
  beforeEach(() => { clearReadCache(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-16T10:00:00Z")); });
  afterEach(() => vi.useRealTimers());

  it("two callers at the same moment share one request", async () => {
    const load = vi.fn(async () => [{ id: "a" }]);
    const [x, y] = await Promise.all([cachedRead("tasks:all:u1", load), cachedRead("tasks:all:u1", load)]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(x).toEqual(y);
  });

  it("a second read within the time limit is served without a request, after it a new one is made", async () => {
    const load = vi.fn(async () => [1]);
    await cachedRead("k", load);
    vi.setSystemTime(Date.now() + READ_TTL_MS - 1);
    await cachedRead("k", load);
    expect(load).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2);
    await cachedRead("k", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("different users and different arguments never share data", async () => {
    const a = await cachedRead("meals:all:u1", async () => ["u1"]);
    const b = await cachedRead("meals:all:u2", async () => ["u2"]);
    expect(a).toEqual(["u1"]);
    expect(b).toEqual(["u2"]);
  });

  it("each caller gets its own copy, so changing one never changes another", async () => {
    const load = async () => [{ id: "a", sets: [{ reps: 5 }] }];
    const first = await cachedRead("w", load);
    first[0].sets[0].reps = 99;
    first.push({ id: "b", sets: [] });
    const second = await cachedRead("w", load);
    expect(second).toEqual([{ id: "a", sets: [{ reps: 5 }] }]);
  });

  it("keeps class instances such as dates intact", async () => {
    const when = new Date("2026-01-01T00:00:00Z");
    const [row] = await cachedRead("d", async () => [{ when }]);
    expect(row.when).toBeInstanceOf(Date);
    expect(row.when.getTime()).toBe(when.getTime());
  });

  it("a failed request is not remembered", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([1]);
    await expect(cachedRead("k", load)).rejects.toThrow("offline");
    expect(await cachedRead("k", load)).toEqual([1]);
  });

  it("invalidateReads drops only that collection", async () => {
    const tasks = vi.fn(async () => [1]), meals = vi.fn(async () => [2]);
    await cachedRead("tasks:all:u1", tasks); await cachedRead("meals:all:u1", meals);
    invalidateReads("tasks");
    await cachedRead("tasks:all:u1", tasks); await cachedRead("meals:all:u1", meals);
    expect(tasks).toHaveBeenCalledTimes(2);
    expect(meals).toHaveBeenCalledTimes(1);
  });

  it("a request that was already running when the data changed is not kept", async () => {
    let finish!: (v: number[]) => void;
    const slow = vi.fn(() => new Promise<number[]>((r) => { finish = r; }));
    const pending = cachedRead("tasks:all:u1", slow);
    invalidateReads("tasks"); // a task was added while the list was loading
    finish([1]);
    await pending;
    const fresh = vi.fn(async () => [1, 2]);
    expect(await cachedRead("tasks:all:u1", fresh)).toEqual([1, 2]);
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it("null results are cached too", async () => {
    const load = vi.fn(async () => null);
    await cachedRead("goals:u1", load); await cachedRead("goals:u1", load);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

import { registerCacheListeners } from "@/lib/readCache";
import fs from "node:fs";

describe("the cache is dropped when data may have changed elsewhere", () => {
  const target = () => {
    const handlers: Record<string, () => void> = {};
    return { handlers, addEventListener: (name: string, fn: () => void) => { handlers[name] = fn; } };
  };
  beforeEach(() => clearReadCache());

  it("on Orbit's data-refresh event", async () => {
    const win = target(), doc = { ...target(), visibilityState: "visible" };
    registerCacheListeners(win as any, doc as any);
    const load = vi.fn(async () => [1]);
    await cachedRead("tasks:all:u1", load);
    win.handlers["satat:data-refresh"]();
    await cachedRead("tasks:all:u1", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("when the app comes back to the front, but not when it is hidden", async () => {
    const win = target(), doc: any = { ...target(), visibilityState: "hidden" };
    registerCacheListeners(win as any, doc);
    const load = vi.fn(async () => [1]);
    await cachedRead("k:1", load);
    doc.handlers["visibilitychange"]();
    await cachedRead("k:1", load);
    expect(load).toHaveBeenCalledTimes(1);
    doc.visibilityState = "visible";
    doc.handlers["visibilitychange"]();
    await cachedRead("k:1", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("Orbit clears it after every request, even one that fails or is cancelled", () => {
    const src = fs.readFileSync("components/orbit/OrbitView.tsx", "utf8").replace(/\r\n/g, "\n");
    expect(src.match(/\} finally \{\n\s+\/\/ Orbit may have changed data[^\n]*\n\s+clearReadCache\(\);/g)?.length).toBe(2);
  });

  it("adding a task builds Orbit's task context from the latest list, not an old snapshot", () => {
    const src = fs.readFileSync("components/tasks/TaskBoard.tsx", "utf8");
    expect(src).toContain("allTasksRef.current = allTasks;");
    expect(src).toContain("computeTaskContext([created, ...allTasksRef.current], projects, todayString())");
  });

  it("the sign-in wait is capped so a stuck browser store cannot hold the app", () => {
    const src = fs.readFileSync("components/FirebaseAuthProvider.tsx", "utf8");
    expect(src).toContain("Promise.race([auth.authStateReady(), new Promise((resolve) => setTimeout(resolve, 5000))])");
  });
});
