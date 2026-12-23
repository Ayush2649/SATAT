import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";

const { getDocs, addDoc, updateDoc, deleteDoc, getDoc, setDoc } = vi.hoisted(() => ({
  getDocs: vi.fn(), addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn(),
}));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  doc: (_db: unknown, name: string, id: string) => ({ name, id }),
  query: (c: unknown, ...w: unknown[]) => ({ c, w }),
  where: (...a: unknown[]) => a,
  deleteField: () => "__delete__",
  getDocsFromServer: getDocs, getDocFromServer: getDoc, addDoc, updateDoc, deleteDoc, setDoc,
  disableNetwork: vi.fn(async () => {}), enableNetwork: vi.fn(async () => {}),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));

import * as store from "@/lib/firestore";
import { clearReadCache } from "@/lib/readCache";

const rows = (...items: any[]) => ({ docs: items.map((d, i) => ({ id: `id${i}`, data: () => d })) });

describe("lib/firestore reads are shared and writes refresh them", () => {
  beforeEach(() => {
    vi.clearAllMocks(); clearReadCache();
    getDocs.mockResolvedValue(rows({ title: "t", createdAt: 1, status: "pending" }));
    addDoc.mockResolvedValue({ id: "new" }); updateDoc.mockResolvedValue(undefined); deleteDoc.mockResolvedValue(undefined);
  });

  it("Home, Plan and the menu asking for the same lists cause one download each", async () => {
    await Promise.all([store.getAllTasks("u1"), store.getAllTasks("u1"), store.getProjects("u1"), store.getProjects("u1")]);
    await store.getAllTasks("u1");
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it("another user's request is never answered from the first user's data", async () => {
    await store.getWorkoutSessions("u1"); await store.getWorkoutSessions("u2");
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it("meals of different days are separate", async () => {
    await store.getMeals("u1", "2026-12-16"); await store.getMeals("u1", "2026-12-15"); await store.getMeals("u1", "2026-12-16");
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["createTask", () => store.createTask({ title: "x" } as any), () => store.getAllTasks("u1")],
    ["updateTask", () => store.updateTask("id0", { status: "completed" } as any), () => store.getAllTasks("u1")],
    ["deleteTask", () => store.deleteTask("id0"), () => store.getTasks("u1", "p1")],
    ["addMeal", () => store.addMeal({ name: "dal", macros: { calories: 100, proteinG: 5, carbsG: 10, fatG: 2 } } as any), () => store.getMeals("u1", "2026-12-16")],
    ["deleteMeal", () => store.deleteMeal("id0"), () => store.getMeals("u1", "2026-12-16")],
    ["saveWorkoutSession", () => store.saveWorkoutSession({ date: "2026-12-16" } as any), () => store.getWorkoutSessions("u1")],
    ["updateWorkoutSession", () => store.updateWorkoutSession("id0", {}), () => store.getWorkoutSessions("u1")],
    ["logBodyWeight", () => store.logBodyWeight({ weightKg: 70 } as any), () => store.getBodyWeightEntries("u1")],
    ["createProject", () => store.createProject("u1", "p", "#000"), () => store.getProjects("u1")],
    ["deleteProject", () => store.deleteProject("p1"), () => store.getProjects("u1")],
    ["updateMeal", () => store.updateMeal("id0", { name: "x" }), () => store.getMeals("u1", "2026-12-16")],
    ["saveMealTemplate", () => store.saveMealTemplate({ name: "t" } as any), () => store.getMealTemplates("u1")],
    ["updateMealTemplate", () => store.updateMealTemplate("id0", {} as any), () => store.getMealTemplates("u1")],
    ["deleteMealTemplate", () => store.deleteMealTemplate("id0"), () => store.getMealTemplates("u1")],
    ["saveWorkoutTemplate", () => store.saveWorkoutTemplate({ name: "t" } as any), () => store.getWorkoutTemplates("u1")],
    ["deleteWorkoutTemplate", () => store.deleteWorkoutTemplate("id0"), () => store.getWorkoutTemplates("u1")],
  ])("after %s the next read downloads fresh data", async (_name, write, read) => {
    await read();
    await write();
    await read();
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it("a write that fails still clears the list, so a half-applied change is never hidden", async () => {
    await store.getAllTasks("u1");
    updateDoc.mockRejectedValueOnce(new Error("offline"));
    await expect(store.updateTask("id0", {})).rejects.toThrow("offline");
    await store.getAllTasks("u1");
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it("deleting a project also refreshes tasks", async () => {
    await store.getAllTasks("u1");
    await store.deleteProject("p1");
    await store.getAllTasks("u1");
    expect(getDocs.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("saving macro goals refreshes them", async () => {
    getDoc.mockResolvedValue({ exists: () => true, data: () => ({ calories: 2000 }) });
    setDoc.mockResolvedValue(undefined);
    await store.getMacroGoals("u1"); await store.getMacroGoals("u1");
    expect(getDoc).toHaveBeenCalledTimes(1);
    await store.saveMacroGoals("u1", { calories: 2200 } as any);
    await store.getMacroGoals("u1");
    expect(getDoc).toHaveBeenCalledTimes(2);
  });

  it("every function in lib/firestore.ts that changes data is wrapped", () => {
    const src = fs.readFileSync("lib/firestore.ts", "utf8");
    const direct = Array.from(src.matchAll(/^async function (\w+)Direct\(/gm)).map((m) => m[1]);
    const writers = direct.filter((n) => /^(create|update|delete|save|add|log|ensure)/.test(n));
    expect(writers.length).toBeGreaterThanOrEqual(15);
    for (const n of writers) expect(src).toMatch(new RegExp(`export const ${n} = writes\\(\\[`));
    // Nothing that touches Firestore is exported unwrapped, except the two deliberately uncached reads.
    const rawExports = Array.from(src.matchAll(/^export async function (\w+)\(/gm)).map((m) => m[1]).sort();
    expect(rawExports).toEqual(["getAllHabits", "getNotificationPrefs", "getUserProfile", "saveNotificationPrefs"].sort());
  });
});
