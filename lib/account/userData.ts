import type { Firestore } from "firebase-admin/firestore";
import { usageDocId, usageMonth, type UsageRecord } from "@/lib/ai/usageLimit";
import { deletedAccountRef, recordToKeep, type DeletedAccountRecord } from "@/lib/account/deletedAccount";
import { trialAvailable, type BillingRecord } from "@/lib/billing/core";

/**
 * Every place SATAT stores a person's data. Sign-in is Google with JWT
 * sessions (no auth database), so this list plus the Firebase Auth user is
 * the whole account. tests/account checks it against firestore.rules and
 * against every collection the code names.
 */
export const OWNED_BY_FIELD = [
  "workouts", "tasks", "meals", "projects", "bodyweight", "mealTemplates", "workoutTemplates",
  "push_subscriptions", "healthTokens", "healthActivity", "payments",
  // Written only by the server, so firestore.rules does not name them: water and
  // daily notes, and the practice logs Orbit keeps.
  "habits", "sprints",
] as const;
/** Collections whose document id is the user id. */
export const KEYED_BY_USER_ID = ["userProfiles", "macroGoals", "notificationPrefs", "billing", "orbitMemory"] as const;

/** A health token's document id is the secret itself; never put it in an export. */
const SECRET_IDS = new Set<string>(["healthTokens"]);
const BATCH = 400;

type Db = Pick<Firestore, "collection" | "batch">;
type DeleteDb = Pick<Firestore, "collection" | "batch" | "runTransaction">;

export interface UserDataExport {
  app: "SATAT";
  userId: string;
  exportedAt: string;
  collections: Record<string, Record<string, unknown>[]>;
}

export async function exportUserData(db: Db, userId: string, now = new Date()): Promise<UserDataExport> {
  const collections: UserDataExport["collections"] = {};
  for (const name of OWNED_BY_FIELD) {
    const snap = await db.collection(name).where("userId", "==", userId).get();
    collections[name] = snap.docs.map(doc => (SECRET_IDS.has(name) ? { ...doc.data() } : { id: doc.id, ...doc.data() }));
  }
  for (const name of KEYED_BY_USER_ID) {
    const doc = await db.collection(name).doc(userId).get();
    collections[name] = doc.exists ? [{ id: doc.id, ...doc.data() }] : [];
  }
  return { app: "SATAT", userId, exportedAt: now.toISOString(), collections };
}

/**
 * Deletes every document that belongs to the user. Returns how many were removed per collection.
 * Leaves one scrambled record if the free trial or this month's AI requests were used.
 */
export async function deleteUserData(db: DeleteDb, userId: string, now = Date.now()): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const name of OWNED_BY_FIELD) {
    counts[name] = 0;
    for (;;) {
      const snap = await db.collection(name).where("userId", "==", userId).limit(BATCH).get();
      if (snap.empty) break;
      const batch = db.batch();
      snap.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      counts[name] += snap.docs.length;
      if (snap.docs.length < BATCH) break;
    }
  }
  for (const name of KEYED_BY_USER_ID) {
    if (name === "billing") continue;
    const ref = db.collection(name).doc(userId);
    const doc = await ref.get();
    counts[name] = doc.exists ? 1 : 0;
    if (doc.exists) await ref.delete();
  }
  // Swapped for the kept record in one step, so a failure part way can't lose the trial or the count.
  await db.runTransaction(async tx => {
    const billingRef = db.collection("billing").doc(userId);
    const usageRef = db.collection("aiUsage").doc(usageDocId(userId));
    const keptRef = deletedAccountRef(db, userId);
    const [billing, usage, prior] = [await tx.get(billingRef), await tx.get(usageRef), await tx.get(keptRef)];
    const keep = recordToKeep(
      {
        trialUsed: billing.exists && !trialAvailable(billing.data() as BillingRecord),
        usage: usage.exists ? (usage.data() as UsageRecord) : undefined,
      },
      prior.exists ? (prior.data() as DeletedAccountRecord) : undefined,
      usageMonth(now),
    );
    if (keep) tx.set(keptRef, keep);
    else if (prior.exists) tx.delete(keptRef);
    tx.delete(billingRef);
    tx.delete(usageRef);
    counts.billing = billing.exists ? 1 : 0;
    counts.aiUsage = usage.exists ? 1 : 0;
  });
  return counts;
}
