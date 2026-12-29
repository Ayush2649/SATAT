import { NextResponse } from "next/server";
import type { DocumentReference, DocumentSnapshot } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { getUserKey, type SessionLike } from "@/lib/auth/userKey";
import { billingPlan } from "@/lib/billing/store";
import { deletedAccountRef, keptUsage, type DeletedAccountRecord } from "@/lib/account/deletedAccount";

/**
 * Per-user caps on the paid AI routes, so one account (or a script) cannot
 * drain the AI budget. Counts live in Firestore (`aiUsage/{user}`), so they
 * hold across every serverless instance. Days and months follow India time.
 *
 * The monthly allowance is the real budget cap. With every feature maxed out,
 * one account costs roughly ₹12 (Free) or ₹85 (Pro) a month in AI fees
 * (estimate, December 2026 prices). perDay and perMinute only stop bursts.
 */
// The numbers live in a pure module so the pricing page can show them too.
import { AI_LIMITS, MONTHLY_LIMITS, type AiFeature, type Plan } from "@/lib/ai/planLimits";
export { AI_LIMITS, MONTHLY_LIMITS, type AiFeature, type Plan };

/**
 * Everyone is Free unless they hold a paid pass or trial (see resolvePlan). AI_PRO_USERS (server env, comma
 * separated user ids or emails) lifts named accounts, such as the owner's, to
 * Pro. Never read the plan from anything the client can write.
 */
export function userPlan(session: SessionLike, env: Record<string, string | undefined> = process.env): Plan {
  const allow = (env.AI_PRO_USERS ?? "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!session || allow.length === 0) return "free";
  const user = ((session as { user?: { id?: string | null; email?: string | null } | null }).user ?? session) as { id?: string | null; email?: string | null };
  const ids = [user.id, user.email].filter((v): v is string => !!v).map(v => v.toLowerCase());
  return ids.some(v => allow.includes(v)) ? "pro" : "free";
}

/** The plan an account is really on: listed by the owner, or holding a running pass or trial. */
export async function resolvePlan(session: SessionLike, now = Date.now()): Promise<Plan> {
  if (userPlan(session) === "pro") return "pro";
  return billingPlan(getUserKey(session), now);
}

export interface UsageRecord {
  day: string;
  counts: Partial<Record<AiFeature, number>>;
  /** Absent on records written before monthly caps existed. */
  month?: string;
  monthCounts?: Partial<Record<AiFeature, number>>;
  windows: Partial<Record<AiFeature, { start: number; n: number }>>;
}

export type LimitReason = "minute" | "day" | "month";

export type UsageDecision =
  | { allowed: true; record: UsageRecord }
  | { allowed: false; reason: LimitReason; retryAfterSeconds: number; record: UsageRecord | undefined };

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function usageDay(now: number): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function usageMonth(now: number): string {
  return usageDay(now).slice(0, 7);
}

/** Start of the next India calendar month, as a UTC timestamp. */
function nextMonthStart(now: number): number {
  const ist = new Date(now + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - IST_OFFSET_MS;
}

export function usageDocId(userKey: string): string {
  return encodeURIComponent(userKey).slice(0, 700) || "anonymous";
}

/** The count to start from when an account has none: what it had used if it was deleted and came back. */
export async function usageBeforeDeletion(
  userKey: string, read: (ref: DocumentReference) => Promise<DocumentSnapshot> = ref => ref.get(),
): Promise<UsageRecord | undefined> {
  const snap = await read(deletedAccountRef(adminDb, userKey));
  return snap.exists ? keptUsage(snap.data() as DeletedAccountRecord) : undefined;
}

/** Pure decision: counts the call when it is allowed, leaves the record alone when it is not. */
export function decideUsage(record: UsageRecord | undefined, feature: AiFeature, now: number, plan: Plan = "free"): UsageDecision {
  const limit = AI_LIMITS[feature];
  const day = usageDay(now);
  const month = usageMonth(now);
  const base: UsageRecord = record && record.day === day ? record : { day, counts: {}, windows: record?.windows ?? {} };
  const monthCounts = record?.month === month ? record.monthCounts ?? {} : {};

  const usedThisMonth = monthCounts[feature] ?? 0;
  if (usedThisMonth >= MONTHLY_LIMITS[plan][feature]) {
    return { allowed: false, reason: "month", retryAfterSeconds: Math.ceil((nextMonthStart(now) - now) / 1000), record };
  }

  const used = base.counts[feature] ?? 0;
  if (used >= limit.perDay) {
    const nextMidnight = Math.floor((now + IST_OFFSET_MS) / DAY_MS) * DAY_MS + DAY_MS - IST_OFFSET_MS;
    return { allowed: false, reason: "day", retryAfterSeconds: Math.ceil((nextMidnight - now) / 1000), record };
  }

  const window = base.windows[feature];
  let nextWindow = { start: now, n: 1 };
  if (window && now - window.start < 60_000) {
    if (window.n >= limit.perMinute) {
      return { allowed: false, reason: "minute", retryAfterSeconds: Math.max(1, Math.ceil((window.start + 60_000 - now) / 1000)), record };
    }
    nextWindow = { start: window.start, n: window.n + 1 };
  }

  return {
    allowed: true,
    record: {
      day,
      counts: { ...base.counts, [feature]: used + 1 },
      month,
      monthCounts: { ...monthCounts, [feature]: usedThisMonth + 1 },
      windows: { ...base.windows, [feature]: nextWindow },
    },
  };
}

export function limitMessage(feature: AiFeature, reason: LimitReason, retryAfterSeconds = 60, now = Date.now(), plan: Plan = "free"): string {
  const { perDay, label } = AI_LIMITS[feature];
  if (reason === "month") {
    const resetMonth = new Date(nextMonthStart(now) + IST_OFFSET_MS).toLocaleString("en-IN", { month: "long", timeZone: "UTC" });
    const allowance = `${MONTHLY_LIMITS[plan][feature]} ${plan === "free" ? "free " : ""}${label}`;
    return `You've used this month's ${allowance}. They reset on 1 ${resetMonth}.`;
  }
  return reason === "day"
    ? `You've used today's ${perDay} ${label}. They reset at midnight.`
    : `Too many ${label} at once. Try again in ${retryAfterSeconds} seconds.`;
}

// Used only when Firestore is unreachable: still caps each server instance.
const fallback = new Map<string, UsageRecord>();
let warned = false;

export async function checkAiUsage(userKey: string, feature: AiFeature, now = Date.now(), plan: Plan = "free"): Promise<UsageDecision> {
  try {
    const ref = adminDb.collection("aiUsage").doc(usageDocId(userKey));
    return await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const record = snap.exists ? (snap.data() as UsageRecord) : await usageBeforeDeletion(userKey, r => tx.get(r));
      const decision = decideUsage(record, feature, now, plan);
      if (decision.allowed) tx.set(ref, decision.record);
      return decision;
    });
  } catch (err) {
    if (!warned) { warned = true; console.warn("[ai-usage] Firestore unavailable, using per-instance limits:", (err as Error)?.message); }
    const decision = decideUsage(fallback.get(userKey), feature, now, plan);
    if (decision.allowed) fallback.set(userKey, decision.record);
    return decision;
  }
}

/** Pure: one fewer use this month. The day and minute counts stay, so failing calls still cannot be spammed. */
export function withUseGivenBack(record: UsageRecord, feature: AiFeature, now: number): UsageRecord {
  const used = record.monthCounts?.[feature] ?? 0;
  if (record.month !== usageMonth(now) || used <= 0) return record;
  return { ...record, monthCounts: { ...record.monthCounts, [feature]: used - 1 } };
}

/** Returns one use of the monthly allowance after a call that gave the user nothing. */
export async function giveBackAiUse(session: SessionLike, feature: AiFeature, now = Date.now()): Promise<void> {
  const userKey = getUserKey(session) ?? "anonymous";
  try {
    const ref = adminDb.collection("aiUsage").doc(usageDocId(userKey));
    await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (snap.exists) tx.set(ref, withUseGivenBack(snap.data() as UsageRecord, feature, now));
    });
  } catch {
    const record = fallback.get(userKey);
    if (record) fallback.set(userKey, withUseGivenBack(record, feature, now));
  }
}

/** Returns a 429 response when the user is over their limit, otherwise null. */
export async function aiLimitGuard(session: SessionLike, feature: AiFeature): Promise<NextResponse | null> {
  const now = Date.now();
  const plan = await resolvePlan(session, now);
  const decision = await checkAiUsage(getUserKey(session) ?? "anonymous", feature, now, plan);
  if (decision.allowed) return null;
  return NextResponse.json(
    {
      error: limitMessage(feature, decision.reason, decision.retryAfterSeconds, now, plan),
      code: "AI_LIMIT",
      retryAfterSeconds: decision.retryAfterSeconds,
      feature,
      reason: decision.reason,
      plan,
      // Only a Free account that has used its month is offered Pro; bursts and daily caps just wait.
      upgrade: plan === "free" && decision.reason === "month",
    },
    { status: 429, headers: { "Retry-After": String(decision.retryAfterSeconds) } },
  );
}
