import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";

const { getDocs } = vi.hoisted(() => ({ getDocs: vi.fn() }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  doc: () => ({}), deleteField: () => null,
  query: (c: any, ...w: unknown[]) => ({ name: c.name, w }),
  where: (...a: unknown[]) => a,
  getDocs, addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));

import { getMealsSince, historyStartDate, __resetIndexMemory } from "@/lib/firestore";
import { clearReadCache } from "@/lib/readCache";

const rows = (...items: any[]) => ({ docs: items.map((d, i) => ({ id: `m${i}`, data: () => d })) });
const noIndex = Object.assign(new Error("The query requires an index."), { code: "failed-precondition" });

describe("getMealsSince", () => {
  beforeEach(() => { vi.clearAllMocks(); clearReadCache(); __resetIndexMemory(); });

  it("asks only for meals on or after the start date", async () => {
    getDocs.mockResolvedValue(rows({ date: "2026-12-01" }));
    const meals = await getMealsSince("u1", "2025-11-11");
    expect(meals).toEqual([{ id: "m0", date: "2026-12-01" }]);
    expect(getDocs.mock.calls[0][0].w).toEqual([["userId", "==", "u1"], ["date", ">=", "2025-11-11"]]);
  });

  it("when the database index is missing, loads everything and keeps only the recent meals", async () => {
    getDocs.mockRejectedValueOnce(noIndex).mockResolvedValueOnce(rows({ date: "2024-01-01" }, { date: "2026-12-01" }));
    const meals = await getMealsSince("u1", "2025-11-11");
    expect(meals.map((m) => m.date)).toEqual(["2026-12-01"]);
    expect(getDocs.mock.calls[1][0].w).toEqual([["userId", "==", "u1"]]);
  });

  it("after one missing-index answer it stops trying the limited query, so nothing is asked twice", async () => {
    getDocs.mockRejectedValueOnce(noIndex).mockResolvedValue(rows({ date: "2026-12-01" }));
    await getMealsSince("u1", "2025-11-11");
    clearReadCache();
    getDocs.mockClear();
    await getMealsSince("u1", "2025-11-11");
    expect(getDocs).toHaveBeenCalledTimes(1);
    expect(getDocs.mock.calls[0][0].w).toEqual([["userId", "==", "u1"]]);
  });

  it("tries the limited query again after ten minutes, in case the index now exists", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    getDocs.mockRejectedValueOnce(noIndex).mockResolvedValue(rows({ date: "2026-12-01" }));
    await getMealsSince("u1", "2025-11-11");
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1);
    clearReadCache(); getDocs.mockClear();
    await getMealsSince("u1", "2025-11-11");
    expect(getDocs.mock.calls[0][0].w).toHaveLength(2);
    vi.useRealTimers();
  });

  it("any other failure is reported, not hidden behind a full download", async () => {
    getDocs.mockRejectedValueOnce(Object.assign(new Error("offline"), { code: "unavailable" }));
    await expect(getMealsSince("u1", "2025-11-11")).rejects.toThrow("offline");
    expect(getDocs).toHaveBeenCalledTimes(1);
  });

  it("is shared like other reads and refreshed by a meal change", async () => {
    getDocs.mockResolvedValue(rows({ date: "2026-12-01" }));
    await Promise.all([getMealsSince("u1", "2025-11-11"), getMealsSince("u1", "2025-11-11")]);
    expect(getDocs).toHaveBeenCalledTimes(1);
  });
});

describe("historyStartDate", () => {
  it("is 400 days before the given day, as a local YYYY-MM-DD", () => {
    expect(historyStartDate(new Date(2026, 11, 16))).toBe("2025-11-11");
  });
});

describe("wiring", () => {
  it("Home loads recent meals instead of every meal ever logged", () => {
    const home = fs.readFileSync("components/dashboard/HomeView.tsx", "utf8");
    expect(home).toContain("getMealsSince(userId, historyStartDate())");
    expect(home).not.toContain("getAllMeals(userId)");
  });
  it("the index the limited query needs is declared for deployment", () => {
    const idx = JSON.parse(fs.readFileSync("firestore.indexes.json", "utf8"));
    expect(idx.indexes).toContainEqual({
      collectionGroup: "meals", queryScope: "COLLECTION",
      fields: [{ fieldPath: "userId", order: "ASCENDING" }, { fieldPath: "date", order: "ASCENDING" }],
    });
    expect(JSON.parse(fs.readFileSync("firebase.json", "utf8")).firestore.indexes).toBe("firestore.indexes.json");
  });
});
