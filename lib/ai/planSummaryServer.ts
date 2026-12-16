import { adminDb } from "@/lib/firebaseAdmin";
import { getUserKey, type SessionLike } from "@/lib/auth/userKey";
import { userPlan, usageDocId } from "@/lib/ai/usageLimit";
import { buildPlanSummary, type PlanSummary } from "@/lib/ai/planSummary";

/** The signed-in account's plan and this month's usage. Shows zero usage if the count cannot be read. */
export async function getPlanSummary(session: SessionLike, now = Date.now()): Promise<PlanSummary> {
  const plan = userPlan(session);
  const key = getUserKey(session);
  if (!key) return buildPlanSummary(undefined, plan, now);
  try {
    const snap = await adminDb.collection("aiUsage").doc(usageDocId(key)).get();
    return buildPlanSummary(snap.exists ? snap.data() : undefined, plan, now);
  } catch (err) {
    console.warn("[plan-summary] could not read usage:", (err as Error)?.message);
    return buildPlanSummary(undefined, plan, now);
  }
}
