import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
const guard = vi.fn(async () => null as NextResponse | null);
vi.mock("@/lib/ai/usageLimit", () => ({ aiLimitGuard: (...args: unknown[]) => guard(...(args as [])) }));
const ai = vi.fn(async () => ({ calories: 400, proteinG: 20, carbsG: 40, fatG: 18, fiberG: 3, calorieRange: { low: 350, high: 450 } }));
vi.mock("@/lib/ai/nutrition-calculator", () => ({ estimateMealMacros: (...args: unknown[]) => ai(...(args as [])) }));

import { POST } from "@/app/api/estimate-meal/route";
import { applyDishEstimate, dishEstimateQuery, componentNutrition, UNKNOWN_MICROS, type ScanComponent } from "@/lib/nutrition/scan-review";

const ask = (dishName: string) => POST(new NextRequest("http://localhost/api/estimate-meal", { method: "POST", body: JSON.stringify({ dishName }) }));

describe("estimate-meal allowance", () => {
  beforeEach(() => { guard.mockClear(); ai.mockClear(); });

  it("answers a food-table match without using an estimate", async () => {
    const res = await ask("2 rotis");
    expect(res.status).toBe(200);
    expect((await res.json()).verified).toBe(true);
    expect(guard).not.toHaveBeenCalled();
    expect(ai).not.toHaveBeenCalled();
  });

  it("uses an estimate only when the AI is asked", async () => {
    const res = await ask("grandma's special mystery curry");
    expect(res.status).toBe(200);
    expect(guard).toHaveBeenCalledWith(expect.anything(), "estimate");
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it("stops before the AI when the allowance is used up", async () => {
    guard.mockResolvedValueOnce(NextResponse.json({ error: "limit", code: "AI_LIMIT" }, { status: 429 }));
    const res = await ask("grandma's special mystery curry");
    expect(res.status).toBe(429);
    expect(ai).not.toHaveBeenCalled();
  });
});

const row = (over: Partial<ScanComponent>): ScanComponent => ({
  id: "r1", name: "Mystery curry", amount: "200", unit: "g", per100g: null, micros: { ...UNKNOWN_MICROS },
  source: "Nutrition unavailable", confirmed: false, portionSource: "user", ...over,
});
const total = { calories: 300, proteinG: 12, carbsG: 30, fatG: 14, fiberG: 4 };

describe("dish estimate in Edit dish", () => {
  it("asks for the amount the user entered", () => {
    expect(dishEstimateQuery(row({}))).toBe("200g Mystery curry");
    expect(dishEstimateQuery(row({ unit: "ml", amount: "250" }))).toBe("250ml Mystery curry");
    expect(dishEstimateQuery(row({ unit: "piece", amount: "2", name: "Aloo paratha" }))).toBe("2 Aloo paratha");
    expect(dishEstimateQuery(row({ unit: "bowl", amount: "1", name: "Rajma" }))).toBe("1 bowl Rajma");
  });

  it("needs a name and a valid amount", () => {
    expect(dishEstimateQuery(row({ name: "  " }))).toBeNull();
    expect(dishEstimateQuery(row({ amount: "" }))).toBeNull();
    expect(dishEstimateQuery(row({ amount: "0" }))).toBeNull();
  });

  it("stores grams as per 100 g, so the dish total matches and rescales", () => {
    const next = applyDishEstimate(row({}), total, true)!;
    expect(next.per100g?.calories).toBeCloseTo(150);
    expect(componentNutrition(next)?.calories).toBeCloseTo(300);
    expect(componentNutrition({ ...next, amount: "100" })?.calories).toBeCloseTo(150);
    expect(next.confirmed).toBe(false);
    expect(next.source).toMatch(/database/i);
  });

  it("stores counts with no known weight as per piece", () => {
    const next = applyDishEstimate(row({ unit: "bowl", amount: "2" }), total, false)!;
    expect(next.per100g).toBeNull();
    expect(next.perUnit).toEqual({ unit: "bowl", values: { calories: 150, proteinG: 6, carbsG: 15, fatG: 7, fiberG: 2 } });
    expect(componentNutrition({ ...next, amount: "3" })?.calories).toBeCloseTo(450);
    expect(next.source).toMatch(/AI estimate/);
  });

  it("refuses an estimate it cannot place", () => {
    expect(applyDishEstimate(row({ amount: "" }), total, true)).toBeNull();
    expect(applyDishEstimate(row({}), { ...total, calories: NaN }, true)).toBeNull();
  });
});
