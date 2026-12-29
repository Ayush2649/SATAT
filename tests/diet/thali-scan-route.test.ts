import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
const giveBack = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/ai/usageLimit", async (original) => ({ ...(await original<typeof import("@/lib/ai/usageLimit")>()), aiLimitGuard: async () => null, giveBackAiUse: giveBack }));
const see = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/providers", async (original) => ({ ...(await original<typeof import("@/lib/ai/providers")>()), getMealVisionProvider: () => ({ analyzeMeal: see }) }));
vi.mock("@/lib/nutrition/scanMemory", async (original) => {
  const actual = await original<typeof import("@/lib/nutrition/scanMemory")>();
  return { ...actual, loadScanMemory: async () => actual.EMPTY_SCAN_MEMORY };
});

import { POST } from "@/app/api/analyze-meal/route";
import { withUseGivenBack } from "@/lib/ai/usageLimit";
import { PhotoUnavailableError } from "@/lib/ai/providers";
import { componentsFromScan, summarizeComponents } from "@/lib/nutrition/scan-review";

const photo = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
const scan = () => POST(new NextRequest("http://localhost/api/analyze-meal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64: photo, mimeType: "image/jpeg" }) }));

describe("the thali from the 29 December recording", () => {
  beforeEach(() => { see.mockReset(); giveBack.mockClear(); });

  it("prices every dish, offers a choice on the unsure ones, and asks no false question", async () => {
    see.mockResolvedValueOnce({
      foods: [
        { name: "Steamed Rice", quantity: 180, unit: "g", confidence: 0.95 },
        { name: "Dal Tadka", quantity: 60, unit: "g", confidence: 0.6 },
        { name: "Plain Roti", quantity: 1, unit: "piece", confidence: 0.8 },
        { name: "Boondi Raita", quantity: 100, unit: "g", confidence: 0.7, couldBe: ["Sevaiyan Kheer"] },
        { name: "Kachumber Salad", quantity: 50, unit: "g", confidence: 0.9 },
        { name: "Mixed Vegetable Curry", quantity: 140, unit: "g", confidence: 0.5, couldBe: ["Chicken Curry", "Dal Tadka"] },
      ],
      candidates: [{ name: "North Indian Thali", confidence: "high", rawConfidence: 0.9 }],
      visibleItems: ["Steamed rice ~180 g", "Cucumber and carrot salad ~50 g"], ambiguity: "medium", notes: "", model: "m", provider: "deepseek",
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, latencyMs: 1 },
    });
    const res = await scan();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.reviewSuggestions).toEqual([]);
    const rows = componentsFromScan(body.foods);
    expect(summarizeComponents(rows).unresolved).toBe(0);
    const row = (name: string) => rows.find(item => item.name === name)!;
    expect(row("Mixed Vegetable Curry").alternatives).toEqual(["Chicken Curry"]);
    expect(row("Mixed Vegetable Curry").reviewNote).toMatch(/could also be Chicken Curry/);
    expect(row("Boondi Raita").alternatives).toEqual(["Sevaiyan Kheer"]);
    expect(row("Steamed Rice").alternatives).toBeUndefined();
    expect(giveBack).not.toHaveBeenCalled();
  });

  it("gives the scan back when the photo AI failed", async () => {
    see.mockRejectedValueOnce(new PhotoUnavailableError("slow"));
    expect((await scan()).status).toBe(503);
    expect(giveBack).toHaveBeenCalledWith(expect.anything(), "scan");
  });

  it("still answers when giving it back fails", async () => {
    see.mockRejectedValueOnce(new PhotoUnavailableError("slow"));
    giveBack.mockRejectedValueOnce(new Error("db down"));
    expect((await scan()).status).toBe(503);
  });
});

describe("withUseGivenBack", () => {
  const now = Date.UTC(2026, 11, 29, 9);
  const record = { day: "2026-12-29", counts: { scan: 3 }, month: "2026-12", monthCounts: { scan: 8, orbit: 2 }, windows: { scan: { start: now, n: 1 } } };
  it("lowers only this month's count, so bursts stay capped", () => {
    expect(withUseGivenBack(record, "scan", now)).toEqual({ ...record, monthCounts: { scan: 7, orbit: 2 } });
  });
  it("never goes below zero or touches another month", () => {
    expect(withUseGivenBack(record, "voice", now)).toBe(record);
    expect(withUseGivenBack(record, "scan", Date.UTC(2027, 0, 2))).toBe(record);
  });
});
