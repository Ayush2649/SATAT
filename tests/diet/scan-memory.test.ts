import { describe, it, expect, vi, beforeEach } from "vitest";
// Request limits have their own tests (tests/ai); these tests send many calls as one user.
vi.mock("@/lib/ai/usageLimit", () => ({ aiLimitGuard: async () => null }));
import { NextRequest } from "next/server";
import {
  applyScanMemory,
  buildScanMemory,
  renameInLabels,
  EMPTY_SCAN_MEMORY,
  type MealWithScanReview,
} from "@/lib/nutrition/scanMemory";
import { buildGeminiUserPrompt } from "@/lib/ai/providers/gemini";
import { componentsForSave, componentsFromScan } from "@/lib/nutrition/scan-review";

vi.mock("next-auth", () => ({
  getServerSession: vi.fn().mockResolvedValue({ user: { id: "memory-user", email: "m@test.com" } }),
}));
vi.mock("@/lib/ai/providers/gemini", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/providers/gemini")>();
  return { ...actual, analyzeMealWithGemini: vi.fn() };
});
vi.mock("@/lib/nutrition/scanMemory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/nutrition/scanMemory")>();
  return { ...actual, loadScanMemory: vi.fn() };
});

import { analyzeMealWithGemini } from "@/lib/ai/providers/gemini";
import { loadScanMemory } from "@/lib/nutrition/scanMemory";
import { POST } from "@/app/api/analyze-meal/route";

const meal = (...components: Record<string, unknown>[]): MealWithScanReview => ({ scanReview: { components } });

describe("buildScanMemory", () => {
  it("learns a rename only when the correction is the user's majority outcome", () => {
    const memory = buildScanMemory([
      meal({ name: "Egg Bhurji", scanName: "Paneer Bhurji" }),
      meal({ name: "Egg Bhurji", scanName: "paneer bhurji" }),
      meal({ name: "Paneer Bhurji", scanName: "Paneer Bhurji" }),
      meal({ name: "Brown Rice", scanName: "Steamed Rice" }),
      meal({ name: "Steamed Rice", scanName: "Steamed Rice" }),
    ]);
    expect(memory.renames.get("paneer bhurji")).toBe("Egg Bhurji");
    // 1 correction vs 1 kept is not a majority
    expect(memory.renames.has("steamed rice")).toBe(false);
  });

  it("learns a clamped median gram ratio from repeated, same-identity edits", () => {
    const memory = buildScanMemory([
      meal({ name: "Steamed Rice", scanName: "Steamed Rice", scanGrams: 150, finalGrams: 220 }),
      meal({ name: "Steamed Rice", scanName: "Steamed Rice", scanGrams: 100, finalGrams: 150 }),
      meal({ name: "Steamed Rice", scanName: "Steamed Rice", scanGrams: 200, finalGrams: 290 }),
      meal({ name: "Dal Fry", scanName: "Dal Fry", scanGrams: 100, finalGrams: 500 }),
      meal({ name: "Dal Fry", scanName: "Dal Fry", scanGrams: 100, finalGrams: 450 }),
      meal({ name: "Curd", scanName: "Curd", scanGrams: 100, finalGrams: 105 }),
      meal({ name: "Curd", scanName: "Curd", scanGrams: 100, finalGrams: 104 }),
      // renamed rows say nothing about portions
      meal({ name: "Egg Bhurji", scanName: "Paneer Bhurji", scanGrams: 100, finalGrams: 300 }),
      meal({ name: "Egg Bhurji", scanName: "Paneer Bhurji", scanGrams: 100, finalGrams: 300 }),
    ]);
    expect(memory.portionRatios.get("steamed rice")).toBeCloseTo(1.467, 2);
    expect(memory.portionRatios.get("dal fry")).toBe(2);
    expect(memory.portionRatios.has("curd")).toBe(false);
    expect(memory.portionRatios.has("egg bhurji")).toBe(false);
  });

  it("needs at least two samples before adjusting a portion", () => {
    const memory = buildScanMemory([meal({ name: "Poha", scanName: "Poha", scanGrams: 100, finalGrams: 200 })]);
    expect(memory.portionRatios.size).toBe(0);
  });

  it("lists frequently logged foods, most frequent first, and ignores junk", () => {
    const memory = buildScanMemory([
      meal({ name: "Plain Roti" }, { name: "Dal Fry" }),
      meal({ name: "Plain Roti" }, { name: "Dal Fry" }, { name: 42 }),
      meal({ name: "Plain Roti" }, { name: "Samosa" }),
      { scanReview: null },
      {} as MealWithScanReview,
    ]);
    expect(memory.knownFoods).toEqual(["Plain Roti", "Dal Fry"]);
  });
});

describe("applyScanMemory", () => {
  const memory = buildScanMemory([
    meal({ name: "Egg Bhurji", scanName: "Paneer Bhurji" }),
    meal({ name: "Steamed Rice", scanName: "Steamed Rice", scanGrams: 100, finalGrams: 150 }),
    meal({ name: "Steamed Rice", scanName: "Steamed Rice", scanGrams: 100, finalGrams: 150 }),
  ]);

  it("renames, scales gram portions, and explains both", () => {
    const { foods, applied } = applyScanMemory(
      [
        { name: "Paneer Bhurji", quantity: 120, unit: "g", confidence: 0.8 },
        { name: "Steamed Rice", quantity: 160, unit: "g", confidence: 0.9 },
        { name: "Plain Roti", quantity: 2, unit: "piece", confidence: 0.9 },
      ],
      memory,
    );
    expect(foods[0]).toMatchObject({ name: "Egg Bhurji", quantity: 120, confidence: 0.8 });
    expect(applied[0].originalName).toBe("Paneer Bhurji");
    expect(applied[0].memoryNote).toMatch(/corrected before/);
    expect(foods[1].quantity).toBe(240);
    expect(applied[1]).toMatchObject({ photoGrams: 160 });
    expect(applied[1].memoryNote).toMatch(/\+50%/);
    expect(foods[2]).toMatchObject({ name: "Plain Roti", quantity: 2 });
    expect(applied[2]).toEqual({});
  });

  it("never scales counted units", () => {
    const m = { ...EMPTY_SCAN_MEMORY, portionRatios: new Map([["plain roti", 1.5]]) };
    const { foods, applied } = applyScanMemory([{ name: "Plain Roti", quantity: 2, unit: "piece" }], m);
    expect(foods[0].quantity).toBe(2);
    expect(applied[0]).toEqual({});
  });

  it("rewrites the old name in display labels so it is not flagged as missing", () => {
    const foods = [{ name: "Egg Bhurji" }];
    expect(renameInLabels(["Paneer bhurji ~120g", "Rice ~150g"], [{ originalName: "Paneer Bhurji" }], foods)).toEqual([
      "Egg Bhurji ~120g",
      "Rice ~150g",
    ]);
  });
});

describe("prompt and saved review", () => {
  it("adds known foods after the static prefix and before the hint", () => {
    const prompt = buildGeminiUserPrompt("no sugar", ["Egg Bhurji", 'bad"name\nline']);
    const known = prompt.indexOf("FOODS THIS USER OFTEN LOGS: Egg Bhurji, bad name line");
    expect(prompt.startsWith("Identify all visible food items")).toBe(true);
    expect(known).toBeGreaterThan(0);
    expect(prompt.indexOf("USER HINT")).toBeGreaterThan(known);
    expect(buildGeminiUserPrompt()).not.toMatch(/OFTEN LOGS|USER HINT/);
  });

  it("keeps the photo's original name and grams through review and save", () => {
    const [row] = componentsFromScan([
      { componentId: "scan-0", name: "Egg Bhurji", originalName: "Paneer Bhurji", memoryNote: "Changed", quantity: 120, unit: "g", grams: 120, calories: 200, proteinG: 14, carbsG: 2, fatG: 15 },
    ]);
    expect(row).toMatchObject({ scanName: "Paneer Bhurji", scanGrams: 120, memoryNote: "Changed" });
    const [saved] = componentsForSave([{ ...row, amount: "150" }]);
    expect(saved).toMatchObject({ scanName: "Paneer Bhurji", scanGrams: 120, finalGrams: 150, confirmed: true });
    expect("memoryNote" in saved).toBe(false);
  });
});

describe("/api/analyze-meal with scan memory", () => {
  beforeEach(() => vi.clearAllMocks());

  it("applies the user's past corrections and sends their usual foods to the vision model", async () => {
    vi.mocked(loadScanMemory).mockResolvedValue(
      buildScanMemory([
        meal({ name: "Egg Bhurji", scanName: "Paneer Bhurji" }),
        meal({ name: "Egg Bhurji", scanName: "Paneer Bhurji" }),
        meal({ name: "Steamed Rice", scanName: "Steamed Rice", scanGrams: 100, finalGrams: 150 }),
        meal({ name: "Steamed Rice", scanName: "Steamed Rice", scanGrams: 100, finalGrams: 150 }),
      ]),
    );
    vi.mocked(analyzeMealWithGemini).mockResolvedValueOnce({
      foods: [
        { name: "Paneer Bhurji", quantity: 120, unit: "g", confidence: 0.85 },
        { name: "Steamed Rice", quantity: 160, unit: "g", confidence: 0.9 },
      ],
      candidates: [{ name: "Bhurji with rice", confidence: "medium", rawConfidence: 0.8 }],
      visibleItems: ["Paneer bhurji ~120g", "Steamed rice ~160g"],
      ambiguity: "medium", notes: "", model: "gemini-test", provider: "gemini",
      usage: { promptTokens: 1, completionTokens: 1, thinkingTokens: 0, cachedTokens: 0, totalTokens: 2, latencyMs: 1 },
    });
    const res = await POST(new NextRequest("http://localhost/api/analyze-meal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", mimeType: "image/jpeg" }),
    }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(loadScanMemory).toHaveBeenCalledWith("memory-user");
    expect(vi.mocked(analyzeMealWithGemini).mock.calls[0][0]).toMatchObject({ knownFoods: ["Egg Bhurji", "Steamed Rice"] });
    const bhurji = body.foods.find((f: any) => f.name === "Egg Bhurji");
    expect(bhurji).toMatchObject({ originalName: "Paneer Bhurji" });
    expect(bhurji.memoryNote).toMatch(/corrected before/);
    const rice = body.foods.find((f: any) => /rice/i.test(f.name));
    expect(rice).toMatchObject({ quantity: 240, photoGrams: 160 });
    // the old label must not reappear as a "possibly missing" dish
    expect(body.reviewSuggestions).toEqual([]);
  });
});
