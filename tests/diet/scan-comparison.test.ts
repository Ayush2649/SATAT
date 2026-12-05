import { expect, it } from "vitest";
import { compareScan, comparisonMarkdown } from "@/lib/nutrition/scan-comparison";
import { evaluateMeal, type MealReference } from "@/lib/nutrition/scan-evaluation";

const reference: MealReference = { id: "egg-plate", file: "local.jpg", split: "development",
  foods: [{ name: "Boiled Egg", quantity: 3, unit: "piece" }, { name: "Khaman" }] };

it("separates recognition failures from measured nutrition and count errors", () => {
  const result = evaluateMeal(reference, { foods: [{ name: "Boiled Egg", quantity: 1, unit: "piece" }], calories: 51 });
  expect(result.missed).toEqual(["Khaman"]);
  expect(result.countErrors).toEqual([{ name: "Boiled Egg", expected: 3, predicted: 1, unit: "piece" }]);
  expect(result.measuredAccuracyAvailable).toBe(false);
  expect(result.calorieAbsoluteError).toBeNull();
  const differentUnit = evaluateMeal(reference, { foods: [{ name: "Boiled Egg", quantity: 150, unit: "g" }] });
  expect(differentUnit.countErrors[0].predicted).toBeNull();
});

it("does not penalize extra components when the reference only lists some visible foods", () => {
  const result = evaluateMeal({ ...reference, annotationCompleteness: "partial" }, { foods: [{ name: "Boiled Egg" }, { name: "Khaman" }, { name: "Dahi" }] });
  expect(result.recall).toBe(1); expect(result.precision).toBeNull(); expect(result.unexpected).toBeNull();
});

it("replays counted-unit nutrition without silently discarding it in the review", () => {
  const response = { calories: 210, proteinG: 18, totalLabel: "Estimated total",
    foods: [{ name: "Unlisted prepared snack", quantity: 3, unit: "piece", source: "ai_estimate", nutritionStatus: "estimated", calories: 210, proteinG: 18, carbsG: 6, fatG: 12 }] };
  const result = compareScan("counted", "deepseek:high", 200, 500, null, response);
  expect(result.review?.complete).toBe(true); expect(result.apiToReviewCaloriesDelta).toBe(0);
  expect(result.apiToReviewProteinDelta).toBe(0);
});

it("preserves partial meals and failed requests as failures in a report with skipped alternatives", () => {
  const result = compareScan("egg|plate", "deepseek:high", 503, 900, null, { error: "PHOTO_UNAVAILABLE" }, reference);
  const report = comparisonMarkdown([result], ["openai:high"]);
  expect(result.review).toBeNull(); expect(result.metrics).toBeNull();
  expect(report).toContain("openai:high"); expect(report).toContain("No provider winner");
  expect(report).toContain("egg\\|plate"); expect(report).toContain("PHOTO_UNAVAILABLE");
});
