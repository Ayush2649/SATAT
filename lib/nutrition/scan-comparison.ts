/** Evaluation report only; never sends a second request or writes meal records. */
import type { MealVisionResult } from "@/lib/ai/providers/types";
import { evaluateMeal, type MealReference } from "./scan-evaluation";
import { componentsFromScan, summarizeComponents } from "./scan-review";

export interface ComparisonRow {
  id: string; profile: string; status: number; latencyMs: number;
  vision: MealVisionResult | null;
  metrics: ReturnType<typeof evaluateMeal> | null;
  visionMetrics: ReturnType<typeof evaluateMeal> | null;
  response: Record<string, any>;
  review: ReturnType<typeof summarizeComponents> | null;
  apiToReviewCaloriesDelta: number | null;
  apiToReviewProteinDelta: number | null;
}

export function compareScan(id: string, profile: string, status: number, latencyMs: number,
  vision: MealVisionResult | null, response: Record<string, any>, reference?: MealReference): ComparisonRow {
  const review = status === 200 && Array.isArray(response.foods)
    ? summarizeComponents(componentsFromScan(response.foods)) : null;
  return { id, profile, status, latencyMs, vision, response, review,
    metrics: reference && status === 200 ? evaluateMeal(reference, response) : null,
    visionMetrics: reference && vision ? evaluateMeal(reference, { foods: vision.foods }) : null,
    apiToReviewCaloriesDelta: review && Number.isFinite(response.calories) ? review.totals.calories - response.calories : null,
    apiToReviewProteinDelta: review && Number.isFinite(response.proteinG) ? review.totals.proteinG - response.proteinG : null };
}

const cell = (value: unknown) => String(value ?? "unavailable").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
export function comparisonMarkdown(rows: ComparisonRow[], skipped: string[]): string {
  const lines = ["# Meal scanner comparison", "",
    "Development diagnosis only. No provider winner or production qualification is established. Food references require review; nutrition accuracy requires measured quantities and provenance.",
    "Name checks use exact reviewed aliases, not semantic judgement: descriptive wording can appear unmatched even when the raw inventory names the food. Inspect both inventories below.", "",
    `Skipped profiles (missing API access): ${skipped.join(", ") || "none"}.`, "",
    "| Meal | Profile / actual model | HTTP | Seconds | Unmatched exact reference names | API → review kcal difference | Complete review nutrition |",
    "|---|---|---:|---:|---|---:|---|"];
  for (const row of rows) lines.push(`| ${cell(row.id)} | ${cell(row.profile)} / ${cell(row.vision?.model)} | ${row.status} | ${(row.latencyMs / 1000).toFixed(1)} | ${cell(row.metrics?.missed.join(", ") || (row.metrics ? "none" : "not scored"))} | ${cell(row.apiToReviewCaloriesDelta)} | ${cell(row.review?.complete)} |`);
  for (const row of rows) {
    lines.push("", `## ${cell(row.id)} — ${cell(row.profile)}`, "",
      `Vision inventory: ${cell(row.vision?.foods.map(food => `${food.name}: ${food.quantity} ${food.unit}`).join("; "))}.`,
      `Unmatched at vision stage (exact names): ${cell(row.visionMetrics?.missed.join(", ") || (row.visionMetrics ? "none" : "not scored"))}.`,
      `API inventory: ${cell(row.response.foods?.map((food: any) => `${food.name}: ${food.quantity} ${food.unit} [${food.nutritionStatus}]`).join("; "))}.`,
      `API total label: ${cell(row.response.totalLabel)}. Review unresolved components: ${cell(row.review?.unresolved)}.`,
      `Unexpected foods: ${cell(row.metrics?.unexpected?.join(", ") || (row.metrics?.unexpected ? "none" : "not scored (partial/no annotation)"))}.`,
      `Count checks: ${cell(row.metrics?.countErrors.map(item => `${item.name}: expected ${item.expected} ${item.unit}, got ${item.predicted ?? "different unit / unavailable"}`).join("; ") || "none available")}.`,
      `Measured nutrition accuracy available: ${row.metrics?.measuredAccuracyAvailable || false}.`,
      `Recorded API call traces: ${row.response.calls?.length ?? 0}. Failed attempts may lack traces; zero traces does not prove zero requests. Token/cost details and model names are preserved in the adjacent private JSON; unpriced calls are not free.`,
      `Failure: ${cell(row.response.error || "none")}.`);
  }
  return lines.join("\n") + "\n";
}
