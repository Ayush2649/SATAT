/**
 * The numbers on the private Owner page. Pure: no database.
 * Counts and dates only. Never add what someone logged, their body details or
 * their messages: the Privacy Policy (lib/legal.ts) promises this page has none.
 */
import { AI_LIMITS, MONTHLY_LIMITS, type AiFeature } from "@/lib/ai/planLimits";
import { usageDay, usageMonth, userPlan, type UsageRecord } from "@/lib/ai/usageLimit";
import { proStatus, type BillingRecord } from "@/lib/billing/core";
import { SOURCE_CHOICES } from "@/lib/onboarding/chatScript";

const DAY_MS = 24 * 60 * 60 * 1000;
export const CHART_DAYS = 14;
export const ROWS_SHOWN = 50;

export interface OwnerInput {
  /** Left out of every number, so the owner's own testing doesn't hide what users do. */
  ownerId: string;
  users: { id: string; joinedAt: number; openedAt: number }[];
  profiles: Record<string, { completedAt?: unknown; heardFrom?: unknown }>;
  usage: Record<string, UsageRecord>;
  billing: Record<string, BillingRecord>;
}

export interface OwnerRow {
  id: string;
  /** The end of the account id: enough to find it in Firebase. */
  shortId: string;
  joinedAt: number;
  openedAt: number;
  setup: boolean;
  plan: "Free" | "Trial" | "Pro";
  aiThisMonth: number;
}

export function buildOwnerReport(input: OwnerInput, now: number) {
  const today = usageDay(now);
  const month = usageMonth(now);
  const users = input.users.filter(u => u.id !== input.ownerId).sort((a, b) => b.openedAt - a.openedAt);
  const finished = users.filter(u => !!input.profiles[u.id]?.completedAt);
  const joinedAWeekAgo = users.filter(u => now - u.joinedAt >= 7 * DAY_MS);

  const planOf = (id: string): OwnerRow["plan"] => {
    const status = proStatus(input.billing[id], now);
    if (status.plan === "pro") return status.onTrial ? "Trial" : "Pro";
    return userPlan({ id }) === "pro" ? "Pro" : "Free";
  };
  const monthCounts = (id: string) => (input.usage[id]?.month === month ? input.usage[id].monthCounts ?? {} : {});
  const features = Object.keys(AI_LIMITS) as AiFeature[];

  const heard = new Map<string, number>();
  for (const u of finished) {
    const label = SOURCE_CHOICES.find(c => c.id === input.profiles[u.id].heardFrom)?.label ?? "Skipped";
    heard.set(label, (heard.get(label) ?? 0) + 1);
  }

  return {
    people: {
      total: users.length,
      newThisWeek: users.filter(u => now - u.joinedAt < 7 * DAY_MS).length,
      finishedSetup: finished.length,
      activeToday: users.filter(u => usageDay(u.openedAt) === today).length,
      activeThisWeek: users.filter(u => now - u.openedAt < 7 * DAY_MS).length,
    },
    cameBack: {
      returned: joinedAWeekAgo.filter(u => u.openedAt - u.joinedAt >= 7 * DAY_MS).length,
      eligible: joinedAWeekAgo.length,
    },
    ai: features.map(feature => ({
      feature,
      label: AI_LIMITS[feature].label,
      today: users.reduce((n, u) => n + (input.usage[u.id]?.day === today ? input.usage[u.id].counts[feature] ?? 0 : 0), 0),
      month: users.reduce((n, u) => n + (monthCounts(u.id)[feature] ?? 0), 0),
    })),
    atLimit: users.filter(u => {
      const limits = MONTHLY_LIMITS[planOf(u.id) === "Free" ? "free" : "pro"];
      return features.some(f => (monthCounts(u.id)[f] ?? 0) >= limits[f]);
    }).length,
    plans: {
      trial: users.filter(u => planOf(u.id) === "Trial").length,
      paid: users.filter(u => planOf(u.id) === "Pro").length,
      trialsStarted: users.filter(u => input.billing[u.id]?.trialUsed === true).length,
    },
    sources: Array.from(heard).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    rows: users.slice(0, ROWS_SHOWN).map((u): OwnerRow => ({
      id: u.id,
      shortId: u.id.slice(-6),
      joinedAt: u.joinedAt,
      openedAt: u.openedAt,
      setup: !!input.profiles[u.id]?.completedAt,
      plan: planOf(u.id),
      aiThisMonth: Object.values(monthCounts(u.id)).reduce((n: number, c) => n + (c ?? 0), 0),
    })),
  };
}
