/**
 * The one small record kept after an account is deleted, so deleting and signing
 * in again cannot give a second free trial or a fresh month of AI requests.
 * Server only. The Privacy Policy (lib/legal.ts) describes exactly what is here:
 * change both together.
 */
import { createHmac } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import type { UsageRecord } from "@/lib/ai/usageLimit";

/** `deletedAccounts/{scrambled id}`. No name, email, user id or deletion date. */
export interface DeletedAccountRecord {
  /** True after a trial or a purchase: either one ends the offer of a free trial. */
  trialUsed: boolean;
  /** The India calendar month the counts belong to, and the AI requests made in it. */
  month?: string;
  monthCounts?: UsageRecord["monthCounts"];
}

/**
 * Keyed with the server's secret, so the id cannot be traced back to a Google
 * account from the database alone. Changing NEXTAUTH_SECRET makes every kept
 * record unreadable, which hands deleted accounts a new trial.
 */
export function deletedAccountId(userId: string, secret = process.env.NEXTAUTH_SECRET): string {
  if (!secret) throw new Error("NEXTAUTH_SECRET is not set");
  return createHmac("sha256", secret).update(`deleted-account:${userId}`).digest("hex");
}

export function deletedAccountRef(db: Pick<Firestore, "collection">, userId: string) {
  return db.collection("deletedAccounts").doc(deletedAccountId(userId));
}

/**
 * What to keep, or null when there is nothing worth keeping. `prior` is the
 * record from an earlier deletion of the same account.
 */
export function recordToKeep(
  live: { trialUsed: boolean; usage: Pick<UsageRecord, "month" | "monthCounts"> | undefined },
  prior: DeletedAccountRecord | undefined,
  month: string,
): DeletedAccountRecord | null {
  const trialUsed = live.trialUsed || prior?.trialUsed === true;
  // A returning account's live count already started from the kept one.
  const usage = [live.usage, prior].find(u => u?.month === month && Object.keys(u.monthCounts ?? {}).length > 0);
  if (!trialUsed && !usage) return null;
  return { trialUsed, ...(usage ? { month, monthCounts: usage.monthCounts } : {}) };
}

/** A returning account's AI count, in the shape the limits use. */
export function keptUsage(kept: DeletedAccountRecord | undefined): UsageRecord | undefined {
  if (!kept?.month) return undefined;
  return { day: "", counts: {}, windows: {}, month: kept.month, monthCounts: kept.monthCounts ?? {} };
}
