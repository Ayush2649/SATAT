import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";

vi.mock("firebase/firestore", () => ({}));
vi.mock("@/lib/firebase", () => ({ db: {} }));

import { getAllMeals, getMealsSince, historyStartDate, READ_LIMIT_MS } from "@/lib/firestore";
import { clearReadCache } from "@/lib/readCache";

const fetchMock = vi.fn();
const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const mine = { userId: "u1", meals: [{ id: "m0", date: "2026-12-01" }] };

describe("meal history", () => {
  beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); clearReadCache(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("comes from our server, limited to the start date", async () => {
    fetchMock.mockResolvedValue(answer(mine));
    expect(await getMealsSince("u1", "2025-11-11")).toEqual(mine.meals);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/meals/history?since=2025-11-11");
    await getAllMeals("u1");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/meals/history");
  });

  it("an answer for another account is refused, never shown", async () => {
    fetchMock.mockResolvedValue(answer({ userId: "u2", meals: [{ id: "x" }] }));
    await expect(getMealsSince("u1", "2025-11-11")).rejects.toThrow("not for this account");
  });

  it("a server error is tried once more; being signed out is not", async () => {
    fetchMock.mockResolvedValueOnce(answer({}, 500)).mockResolvedValueOnce(answer(mine));
    expect(await getMealsSince("u1", "2025-11-11")).toEqual(mine.meals);
    fetchMock.mockReset(); clearReadCache();
    fetchMock.mockResolvedValue(answer({}, 401));
    await expect(getMealsSince("u1", "2025-11-11")).rejects.toThrow("401");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a request that never answers is dropped and tried again", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce((_u: string, o: RequestInit) => new Promise((_, reject) => o.signal!.addEventListener("abort", () => reject(new Error("aborted")))))
      .mockResolvedValueOnce(answer(mine));
    const result = getMealsSince("u1", "2025-11-11");
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS + 1);
    expect(await result).toEqual(mine.meals);
  });

  it("is shared like other reads", async () => {
    fetchMock.mockResolvedValue(answer(mine));
    await Promise.all([getMealsSince("u1", "2025-11-11"), getMealsSince("u1", "2025-11-11")]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
