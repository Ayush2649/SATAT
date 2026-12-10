import { describe, it, expect } from "vitest";
import { ThinkingLevel } from "@google/genai";
import { resolveVisionThinkingLevel } from "@/lib/ai/providers/gemini";
import { VISION_SYSTEM_PROMPT } from "@/lib/ai/providers/common";
import { calculateMealNutrition } from "@/lib/ai/nutrition/calculator";

describe("meal scan portion accuracy", () => {
  it("defaults the primary vision model to MEDIUM thinking, overridable by env value", () => {
    expect(resolveVisionThinkingLevel(undefined)).toBe(ThinkingLevel.MEDIUM);
    expect(resolveVisionThinkingLevel("low")).toBe(ThinkingLevel.LOW);
    expect(resolveVisionThinkingLevel(" HIGH ")).toBe(ThinkingLevel.HIGH);
    expect(resolveVisionThinkingLevel("nonsense")).toBe(ThinkingLevel.MEDIUM);
  });

  it("asks the vision model to anchor portions to a scale reference and container fill", () => {
    expect(VISION_SYSTEM_PROMPT).toMatch(/PORTION ESTIMATION METHOD/);
    expect(VISION_SYSTEM_PROMPT).toMatch(/katori[^\n]*150 ml/);
    expect(VISION_SYSTEM_PROMPT).toMatch(/half full ~75 g/);
    expect(VISION_SYSTEM_PROMPT).not.toMatch(/no reliable gram scale/);
  });

  it("prices a ghee roti above a plain roti", () => {
    const plain = calculateMealNutrition([{ name: "Plain Roti", quantity: 2, unit: "piece" }]);
    const ghee = calculateMealNutrition([{ name: "Ghee Roti", quantity: 2, unit: "piece" }]);
    expect(ghee.items[0].matchedFoodId).toBe("roti_ghee");
    expect(ghee.calories - plain.calories).toBeGreaterThanOrEqual(40);
    expect(ghee.fatG).toBeGreaterThan(plain.fatG);
  });
});
