/** Live production-route smoke evaluation. Photos have no weighed ground truth;
 * report recognition, review state and latency, never calorie MAPE as accuracy. */
import { afterAll, expect, test, vi } from "vitest";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import { createHash } from "crypto";
import { NextRequest } from "next/server";
import * as providers from "../lib/ai/providers";
import type { MealVisionResult } from "../lib/ai/providers/types";
import { comparisonMarkdown, compareScan, type ComparisonRow } from "../lib/nutrition/scan-comparison";
import { STATIC_INSTRUCTIONS_AND_VOCAB, VISION_SYSTEM_PROMPT } from "../lib/ai/providers/common";
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => ({ user: { id: "scan-evaluation" } })) }));
import { POST } from "../app/api/analyze-meal/route";

// Capture the response of the SAME vision request used by the production route.
let capturedVision: MealVisionResult | null = null;
const originalFactory = providers.getMealVisionProvider;
vi.spyOn(providers, "getMealVisionProvider").mockImplementation(name => {
  const provider = originalFactory(name);
  return { ...provider, analyzeMeal: async input => {
    capturedVision = await provider.analyzeMeal(input);
    return capturedVision;
  } };
});

// Visual category checks only. Several legacy filenames mislabel the actual food:
// 05 has idli/chutney, 06 pav bhaji, 12 mushroom pasta, 13 berry drinks.
// No species, hidden supplements, recipe or calorie truth is inferred from filenames.
const fixtures: [string, string][] = [
  ["01_north_indian_thali.jpg", "(?=.*rice)(?=.*(?:curry|paneer|masala))"],
  ["02_paneer_tikka_masala.jpg", "(?=.*(?:naan|flatbread|roti))(?=.*(?:curry|masala|paneer|butter chicken))"],
  ["03_chicken_biryani.jpg", "biryani"],
  ["04_masala_dosa_sambar.jpg", "(?=.*dosa)(?=.*(?:sambar|chutney))"],
  ["05_idli_vada_sambar.jpg", "(?=.*idli)(?=.*chutney)"],
  ["06_chole_bhature.jpg", "(?=.*(?:pav|bread|roll))(?=.*(?:bhaji|vegetable|curry))"],
  ["07_samosa_chutney.jpg", "samosa"],
  ["08_oats_berries_chia_bowl.jpg", "(?=.*(?:oat|porridge|yogurt|yoghurt|smoothie))(?=.*(?:berr|fruit))"],
  ["09_grilled_chicken_quinoa_bowl.jpg", "(?=.*(?:salad|bowl|vegetable))(?=.*(?:egg|edamame|tofu))"],
  ["10_eggs_avocado_toast.jpg", "(?=.*egg)(?=.*(?:toast|bread))"],
  ["11_salmon_rice_broccoli.jpg", "(?=.*(?:fish|salmon))(?=.*(?:vegetable|green|broccoli|asparagus))"],
  ["12_pasta_arrabbiata.jpg", "pasta|linguine|fettuccine|tagliatelle"],
  ["13_protein_shake_banana.jpg", "smoothie|berry|berries|fruit.*(?:drink|shake)"],
  ["14_edge_black_coffee_only.jpg", "coffee"],
  ["15_edge_non_food_laptop_desk.jpg", "no food"],
];
import { evaluateMeal, type MealReference } from "../lib/nutrition/scan-evaluation";
const references: MealReference[] = process.env.SCAN_EVAL_MANIFEST ? JSON.parse(readFileSync(process.env.SCAN_EVAL_MANIFEST, "utf8")) : [];
const profiles = (process.env.SCAN_EVAL_PROFILES || "deepseek:high").split(",").map(value => {
  const [provider, detail] = value.split(":");
  if (!["deepseek", "gemini", "openai"].includes(provider) || !["low", "high"].includes(detail)) throw new Error("Use profiles deepseek:low,deepseek:high,gemini:high,openai:high");
  return { provider, detail };
});
const results: unknown[] = [];
const comparisons: ComparisonRow[] = [];
const allowLive = process.env.SCAN_EVAL_ALLOW_LIVE === "true";
const hasKey = (provider: string) => Boolean(process.env[provider === "gemini" ? "GEMINI_API_KEY" : provider === "openai" ? "OPENAI_API_KEY" : "DEEPSEEK_API_KEY"]);
if (allowLive && process.env.GROQ_VISION_ENABLED === "true") throw new Error("Disable the legacy Groq override for a provider comparison.");
const cases: [string, string][] = references.length ? references.map(reference => [reference.file, ".*"]) : fixtures;
for (const profile of profiles) for (const [file, expected] of cases) {
  test.skipIf(!allowLive || !hasKey(profile.provider))(`${profile.provider}:${profile.detail} production scan: ${file}`, async () => {
    capturedVision = null;
    process.env.MEAL_VISION_PROVIDER = profile.provider;
    process.env.DEEPSEEK_IMAGE_DETAIL = profile.detail;
    process.env.OPENAI_IMAGE_DETAIL = profile.detail;
    process.env.MEAL_SCAN_MAX_DIMENSION = profile.detail === "low" ? "768" : "1536";
    const imageBase64 = readFileSync(path.isAbsolute(file) ? file : path.resolve(process.env.SCAN_EVAL_PHOTO_DIR || "scripts/photos/edge-cases", file)).toString("base64");
    const started = Date.now();
    const response = await POST(new NextRequest("http://localhost/api/analyze-meal", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64, mimeType: "image/jpeg" }),
    }));
    const data = await response.json();
    const recognitionMatch = new RegExp(expected, "i").test([data.name || "", ...(data.foods || []).map((food: { name: string }) => food.name)].join(" "));
    const reference = references.find(item => item.file === file);
    const comparison = compareScan(reference?.id || file, `${profile.provider}:${profile.detail}`, response.status, Date.now() - started, capturedVision, data, reference);
    comparisons.push(comparison);
    results.push({ file, profile, imageSha256: createHash("sha256").update(Buffer.from(imageBase64, "base64")).digest("hex"),
      maxImageDimension: Number(process.env.MEAL_SCAN_MAX_DIMENSION), hintsProvided: false,
      expectedVisualCategories: expected, recognitionMatch, status: response.status, latencyMs: Date.now() - started, ...data, metrics: reference ? evaluateMeal(reference, data) : null });
    expect(response.status).toBe(200);
    expect(recognitionMatch).toBe(true);
    expect(Number.isFinite(data.calories)).toBe(true);
    if (expected === "no food") expect(data.noFoodDetected).toBe(true);
    if (expected === "coffee") expect(data.calories).toBeLessThanOrEqual(15);
  });
}
afterAll(() => {
  mkdirSync("artifacts/scan-diagnosis/comparison", { recursive: true });
  const label = (process.env.SCAN_EVAL_LABEL || "latest").replace(/[^a-z0-9-]/gi, "");
  const skippedProfiles = profiles.filter(profile => !hasKey(profile.provider));
  writeFileSync(`artifacts/scan-diagnosis/comparison/${label}.json`, JSON.stringify({
    generatedAt: new Date().toISOString(),
    limitation: "Calorie accuracy is reported only for supplied measured references with provenance. Default photos are recognition/guardrail smoke tests, not measured nutrition accuracy.",
    liveRequestsEnabled: allowLive,
    plannedCasesPerProfile: cases.length,
    sharedPromptSha256: createHash("sha256").update(VISION_SYSTEM_PROMPT + STATIC_INSTRUCTIONS_AND_VOCAB).digest("hex"),
    referencesSha256: createHash("sha256").update(JSON.stringify(references)).digest("hex"),
    skippedProfiles,
    results, comparisons,
  }, null, 2));
  writeFileSync(`artifacts/scan-diagnosis/comparison/${label}.md`,
    comparisonMarkdown(comparisons, skippedProfiles.map(profile => `${profile.provider}:${profile.detail}`)) +
    (!allowLive ? "\nLive requests disabled. Set SCAN_EVAL_ALLOW_LIVE=true deliberately to run this paid API evaluation.\n" : ""));
});
