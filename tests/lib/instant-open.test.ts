import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const m = vi.hoisted(() => ({
  getDocs: vi.fn(), addDoc: vi.fn(), disable: vi.fn(async () => {}), enable: vi.fn(async () => {}),
}));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, name: string) => ({ name }), doc: () => ({}), query: (c: unknown) => c, where: () => null,
  deleteField: () => null, getDocsFromServer: m.getDocs, getDocFromServer: vi.fn(), addDoc: m.addDoc,
  updateDoc: vi.fn(), deleteDoc: vi.fn(), setDoc: vi.fn(), disableNetwork: m.disable, enableNetwork: m.enable,
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));

import * as store from "@/lib/firestore";
import { clearReadCache, readSettled } from "@/lib/readCache";
import { clearSavedCopies, keepOnlyCopiesOf, readCopy, saveCopy, SAVED_MAX_AGE_MS } from "@/lib/savedCopy";
import { setSigningIn, whenSignedIn } from "@/lib/auth/whenSignedIn";
import { mealsWithPhotos, settleTodayLoad } from "@/components/dashboard/todayData";

class MemoryStorage {
  map = new Map<string, string>();
  get length() { return this.map.size; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}
const rows = (...items: any[]) => ({ docs: items.map((d, i) => ({ id: `id${i}`, data: () => d })) });
const task = { title: "Read", createdAt: 1, status: "pending" };
let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal("window", { localStorage: storage, dispatchEvent: () => true, addEventListener() {}, removeEventListener() {} });
  vi.clearAllMocks(); m.getDocs.mockReset(); m.addDoc.mockReset();
  clearReadCache(); setSigningIn(false); keepOnlyCopiesOf("u1");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("saved copies", () => {
  it("a downloaded list is there the next time the app opens, for that user only", async () => {
    m.getDocs.mockResolvedValue(rows(task));
    await store.getAllTasks("u1");
    clearReadCache();
    expect(store.saved.tasks("u1")).toEqual([{ id: "id0", ...task }]);
    expect(store.saved.tasks("u2")).toBeUndefined();
  });
  it("signing out removes them and a late download cannot put them back", () => {
    saveCopy("tasks:getAllTasks:u1", [1]);
    storage.setItem("theme", "dark");
    clearSavedCopies();
    saveCopy("tasks:getAllTasks:u1", [2]);
    expect(Array.from(storage.map.keys())).toEqual(["theme"]);
  });
  it("another account signing in removes the first one's", () => {
    saveCopy("tasks:getAllTasks:u1", [1]);
    keepOnlyCopiesOf("u2");
    expect(readCopy("tasks:getAllTasks:u1")).toBeUndefined();
  });
  it("old, oversized and broken copies are not used; null is a real value", () => {
    saveCopy("a:b:u1", null);
    expect(readCopy("a:b:u1")).toBeNull();
    storage.setItem("satat_saved:v1:a:b:u1", "{oops");
    expect(readCopy("a:b:u1")).toBeUndefined();
    storage.setItem("satat_saved:v1:a:b:u1", JSON.stringify({ at: Date.now() - SAVED_MAX_AGE_MS - 1, value: [1] }));
    expect(readCopy("a:b:u1")).toBeUndefined();
    saveCopy("a:b:u1", "x".repeat(1_300_000));
    expect(readCopy("a:b:u1")).toBeUndefined();
  });
  it("a change drops the copy it made out of date", async () => {
    m.getDocs.mockResolvedValue(rows(task)); m.addDoc.mockResolvedValue({ id: "n" });
    await store.getAllTasks("u1");
    await store.createTask(task as any);
    expect(store.saved.tasks("u1")).toBeUndefined();
  });
});

describe("reads cannot hang", () => {
  it("a read that never answers restarts the connection once and is tried again", async () => {
    vi.useFakeTimers();
    m.getDocs.mockImplementationOnce(() => new Promise(() => {})).mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue(rows(task));
    const both = Promise.all([store.getAllTasks("u1"), store.getProjects("u1")]);
    await vi.advanceTimersByTimeAsync(store.READ_LIMIT_MS + 10);
    expect((await both)[0]).toHaveLength(1);
    expect(m.disable).toHaveBeenCalledTimes(1);
  });
  it("fails after the second limit, so the screen can offer Retry", async () => {
    vi.useFakeTimers();
    m.getDocs.mockImplementation(() => new Promise(() => {}));
    const result = store.getAllTasks("u1").catch((e) => e.code);
    await vi.advanceTimersByTimeAsync(store.READ_LIMIT_MS + store.SECOND_READ_LIMIT_MS + 10);
    expect(await result).toBe("read-timed-out");
  });
  it("a refused read is reported straight away", async () => {
    m.getDocs.mockRejectedValue(Object.assign(new Error("no"), { code: "permission-denied" }));
    await expect(store.getAllTasks("u1")).rejects.toThrow("no");
    expect(m.getDocs).toHaveBeenCalledTimes(1);
  });
});

describe("changes made while the screen is still refreshing", () => {
  it("a change waits for the sign-in instead of being refused", async () => {
    m.addDoc.mockResolvedValue({ id: "n" });
    setSigningIn(true);
    const adding = store.createTask(task as any);
    await Promise.resolve(); await Promise.resolve();
    expect(m.addDoc).not.toHaveBeenCalled();
    setSigningIn(false);
    await adding;
    expect(m.addDoc).toHaveBeenCalledTimes(1);
    await whenSignedIn();
  });
  it("a list requested before a change is read again, so the new task is not lost", async () => {
    let finish!: (v: unknown) => void;
    m.getDocs.mockImplementationOnce(() => new Promise((r) => { finish = r; })).mockResolvedValue(rows(task, task));
    m.addDoc.mockResolvedValue({ id: "n" });
    const list = readSettled(["tasks"], () => store.getAllTasks("u1"));
    await new Promise((r) => setTimeout(r, 0));
    await store.createTask(task as any);
    finish(rows(task));
    expect(await list).toHaveLength(2);
  });
});

describe("Today", () => {
  it("keeps what was on screen when a refresh fails, and says it is outdated", () => {
    const ok = { status: "fulfilled", value: null } as const, bad = { status: "rejected", reason: 0 } as const;
    const load = settleTodayLoad([ok, ok, bad, bad, ok, ok, ok], { tasks: [task as any] });
    expect(load.tasks).toEqual([task]);
    expect(load.outdated).toEqual(["tasks"]);
    expect(load.failed).toEqual(["sessions"]);
  });
  it("adds the photo from the day's own read to the history entry", () => {
    const list = mealsWithPhotos([{ id: "a" }, { id: "b" }] as any, [{ id: "b", photoUrl: "data:x" }] as any);
    expect(list).toEqual([{ id: "a" }, { id: "b", photoUrl: "data:x" }]);
  });
});
