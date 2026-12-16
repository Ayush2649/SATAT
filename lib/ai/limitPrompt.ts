/**
 * Client side of the AI allowance: when a paid AI route answers 429 because a
 * Free account has used its month, tell the app so it can offer Pro.
 */
import { AI_LIMITS, MONTHLY_LIMITS, type AiFeature } from "@/lib/ai/planLimits";

export const AI_LIMIT_EVENT = "satat:ai-limit";

export interface UpgradeOffer { feature: AiFeature; label: string; freeLimit: number; proLimit: number; message: string }

/** An offer only when a Free account ran out of its monthly allowance; null for bursts, daily caps and Pro. */
export function upgradeOffer(body: unknown): UpgradeOffer | null {
  const b = body as { code?: unknown; upgrade?: unknown; feature?: unknown; error?: unknown } | null;
  if (!b || b.code !== "AI_LIMIT" || b.upgrade !== true) return null;
  const feature = b.feature as AiFeature;
  if (typeof feature !== "string" || !Object.prototype.hasOwnProperty.call(AI_LIMITS, feature)) return null;
  return {
    feature,
    label: AI_LIMITS[feature].label,
    freeLimit: MONTHLY_LIMITS.free[feature],
    proLimit: MONTHLY_LIMITS.pro[feature],
    message: typeof b.error === "string" ? b.error : "",
  };
}

/** Call right after an AI fetch. Reads a copy, so the caller can still read the response. */
export function notifyAiLimit(res: Response): void {
  if (res.status !== 429 || typeof window === "undefined") return;
  let copy: Response;
  try { copy = res.clone(); } catch { return; }
  copy.json().then(body => {
    const offer = upgradeOffer(body);
    if (offer) window.dispatchEvent(new CustomEvent<UpgradeOffer>(AI_LIMIT_EVENT, { detail: offer }));
  }).catch(() => { /* not JSON: nothing to offer */ });
}
