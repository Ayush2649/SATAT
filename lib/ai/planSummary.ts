/**
 * What an account has used of its monthly AI allowance. Pure: safe on the
 * client and in tests. The server fills it in (lib/ai/planSummaryServer.ts).
 */
import { AI_LIMITS, MONTHLY_LIMITS, type AiFeature, type Plan } from "@/lib/ai/planLimits";

export const PLAN_NAMES: Record<Plan, string> = { free: "Free", pro: "Pro" };

export const FEATURE_ORDER: AiFeature[] = ["scan", "orbit", "voice", "estimate", "summary"];

export interface FeatureUsage { feature: AiFeature; label: string; used: number; limit: number; left: number }
export interface PlanSummary { plan: Plan; planName: string; resetsOn: string; features: FeatureUsage[] }

interface MonthRecord { month?: string; monthCounts?: Partial<Record<AiFeature, number>> }

const IST_OFFSET_MS = 330 * 60 * 1000;

/** "1 January": the day allowances reset, in India time. */
export function resetDateLabel(now: number): string {
  const ist = new Date(now + IST_OFFSET_MS);
  const next = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1));
  return `1 ${next.toLocaleString("en-IN", { month: "long", timeZone: "UTC" })}`;
}

export function buildPlanSummary(record: MonthRecord | undefined | null, plan: Plan, now: number): PlanSummary {
  const month = new Date(now + IST_OFFSET_MS).toISOString().slice(0, 7);
  const counts = record?.month === month ? record.monthCounts ?? {} : {};
  return {
    plan,
    planName: PLAN_NAMES[plan],
    resetsOn: resetDateLabel(now),
    features: FEATURE_ORDER.map(feature => {
      const limit = MONTHLY_LIMITS[plan][feature];
      const raw = Number(counts[feature]);
      const used = Math.min(limit, Math.max(0, Number.isFinite(raw) ? Math.floor(raw) : 0));
      return { feature, label: AI_LIMITS[feature].label, used, limit, left: limit - used };
    }),
  };
}
