/**
 * AI allowances per plan. Pure data: safe to import from client components.
 * The server enforces these in lib/ai/usageLimit.ts; the pricing page shows them.
 */
export type AiFeature = "scan" | "orbit" | "voice" | "estimate" | "summary";
export type Plan = "free" | "pro";

export const AI_LIMITS: Record<AiFeature, { perMinute: number; perDay: number; label: string }> = {
  scan: { perMinute: 4, perDay: 30, label: "meal scans" },
  orbit: { perMinute: 12, perDay: 150, label: "Orbit messages" },
  voice: { perMinute: 6, perDay: 40, label: "voice logs" },
  estimate: { perMinute: 10, perDay: 60, label: "meal estimates" },
  summary: { perMinute: 6, perDay: 30, label: "summaries" },
};

export const MONTHLY_LIMITS: Record<Plan, Record<AiFeature, number>> = {
  free: { scan: 30, orbit: 30, voice: 15, estimate: 20, summary: 4 },
  pro: { scan: 180, orbit: 240, voice: 90, estimate: 120, summary: 40 },
};
