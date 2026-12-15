import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { getUserKey, type SessionLike } from "@/lib/auth/userKey";

/**
 * Per-user caps on the paid AI routes, so one account (or a script) cannot
 * drain the AI budget. Counts live in Firestore (`aiUsage/{user}`), so they
 * hold across every serverless instance. Days follow India time.
 */
export type AiFeature = "scan" | "orbit" | "voice" | "estimate" | "summary";

export const AI_LIMITS: Record<AiFeature, { perMinute: number; perDay: number; label: string }> = {
  scan: { perMinute: 4, perDay: 30, label: "meal scans" },
  orbit: { perMinute: 12, perDay: 150, label: "Orbit messages" },
  voice: { perMinute: 6, perDay: 40, label: "voice logs" },
  estimate: { perMinute: 10, perDay: 60, label: "meal estimates" },
  summary: { perMinute: 6, perDay: 30, label: "summaries" },
};

export interface UsageRecord {
  day: string;
  counts: Partial<Record<AiFeature, number>>;
  windows: Partial<Record<AiFeature, { start: number; n: number }>>;
}

export type UsageDecision =
  | { allowed: true; record: UsageRecord }
  | { allowed: false; reason: "minute" | "day"; retryAfterSeconds: number; record: UsageRecord | undefined };

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function usageDay(now: number): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function usageDocId(userKey: string): string {
  return encodeURIComponent(userKey).slice(0, 700) || "anonymous";
}

/** Pure decision: counts the call when it is allowed, leaves the record alone when it is not. */
export function decideUsage(record: UsageRecord | undefined, feature: AiFeature, now: number): UsageDecision {
  const limit = AI_LIMITS[feature];
  const day = usageDay(now);
  const base: UsageRecord = record && record.day === day ? record : { day, counts: {}, windows: record?.windows ?? {} };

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
    record: { day, counts: { ...base.counts, [feature]: used + 1 }, windows: { ...base.windows, [feature]: nextWindow } },
  };
}

export function limitMessage(feature: AiFeature, reason: "minute" | "day", retryAfterSeconds = 60): string {
  const { perDay, label } = AI_LIMITS[feature];
  return reason === "day"
    ? `You've used today's ${perDay} ${label}. They reset at midnight.`
    : `Too many ${label} at once. Try again in ${retryAfterSeconds} seconds.`;
}

// Used only when Firestore is unreachable: still caps each server instance.
const fallback = new Map<string, UsageRecord>();
let warned = false;

export async function checkAiUsage(userKey: string, feature: AiFeature, now = Date.now()): Promise<UsageDecision> {
  try {
    const ref = adminDb.collection("aiUsage").doc(usageDocId(userKey));
    return await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const decision = decideUsage(snap.exists ? (snap.data() as UsageRecord) : undefined, feature, now);
      if (decision.allowed) tx.set(ref, decision.record);
      return decision;
    });
  } catch (err) {
    if (!warned) { warned = true; console.warn("[ai-usage] Firestore unavailable, using per-instance limits:", (err as Error)?.message); }
    const decision = decideUsage(fallback.get(userKey), feature, now);
    if (decision.allowed) fallback.set(userKey, decision.record);
    return decision;
  }
}

/** Returns a 429 response when the user is over their limit, otherwise null. */
export async function aiLimitGuard(session: SessionLike, feature: AiFeature): Promise<NextResponse | null> {
  const decision = await checkAiUsage(getUserKey(session) ?? "anonymous", feature);
  if (decision.allowed) return null;
  return NextResponse.json(
    { error: limitMessage(feature, decision.reason, decision.retryAfterSeconds), code: "AI_LIMIT", retryAfterSeconds: decision.retryAfterSeconds },
    { status: 429, headers: { "Retry-After": String(decision.retryAfterSeconds) } },
  );
}
