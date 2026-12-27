import { adminDb } from "@/lib/firebaseAdmin";
import { getUserKey, type SessionLike } from "@/lib/auth/userKey";
import { userPlan, usageBeforeDeletion, usageDocId, type UsageRecord } from "@/lib/ai/usageLimit";
import { getProStatus } from "@/lib/billing/store";
import type { ProStatus } from "@/lib/billing/passes";
import { buildPlanSummary, type PlanSummary } from "@/lib/ai/planSummary";

const warn = (what: string) => (err: unknown) => {
  console.warn(`[plan-summary] could not read ${what}:`, (err as Error)?.message);
  return null;
};

async function readUsage(key: string): Promise<UsageRecord | undefined> {
  const snap = await adminDb.collection("aiUsage").doc(usageDocId(key)).get();
  return snap.exists ? (snap.data() as UsageRecord) : usageBeforeDeletion(key);
}

/** The signed-in account's plan and this month's usage. Shows zero usage if the count cannot be read. */
export async function getPlanSummary(session: SessionLike, now = Date.now()): Promise<PlanSummary & { access: ProStatus | null }> {
  const key = getUserKey(session);
  // Neither needs the other, so both are asked for at once.
  // Access is a paid pass or trial, if the account has one. Never read from the browser.
  const [access, usage] = await Promise.all([
    key ? getProStatus(key, now).catch(warn("billing")) : null,
    key ? readUsage(key).catch(warn("usage")) : null,
  ]);
  const plan = userPlan(session) === "pro" || access?.plan === "pro" ? "pro" : "free";
  return { ...buildPlanSummary(usage, plan, now), access };
}
