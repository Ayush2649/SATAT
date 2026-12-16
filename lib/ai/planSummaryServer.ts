import { adminDb } from "@/lib/firebaseAdmin";
import { getUserKey, type SessionLike } from "@/lib/auth/userKey";
import { userPlan, usageDocId } from "@/lib/ai/usageLimit";
import { getProStatus } from "@/lib/billing/store";
import type { ProStatus } from "@/lib/billing/passes";
import { buildPlanSummary, type PlanSummary } from "@/lib/ai/planSummary";

/** The signed-in account's plan and this month's usage. Shows zero usage if the count cannot be read. */
export async function getPlanSummary(session: SessionLike, now = Date.now()): Promise<PlanSummary & { access: ProStatus | null }> {
  const key = getUserKey(session);
  // A paid pass or trial, if the account has one. Never read from the browser.
  let access: ProStatus | null = null;
  if (key) {
    try { access = await getProStatus(key, now); } catch (err) { console.warn("[plan-summary] could not read billing:", (err as Error)?.message); }
  }
  const plan = userPlan(session) === "pro" || access?.plan === "pro" ? "pro" : "free";
  if (!key) return { ...buildPlanSummary(undefined, plan, now), access };
  try {
    const snap = await adminDb.collection("aiUsage").doc(usageDocId(key)).get();
    return { ...buildPlanSummary(snap.exists ? snap.data() : undefined, plan, now), access };
  } catch (err) {
    console.warn("[plan-summary] could not read usage:", (err as Error)?.message);
    return { ...buildPlanSummary(undefined, plan, now), access };
  }
}
