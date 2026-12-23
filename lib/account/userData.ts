import type { Firestore } from "firebase-admin/firestore";
import { usageDocId } from "@/lib/ai/usageLimit";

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
export const KEYED_BY_USER_ID = ["userProfiles", "macroGoals", "notificationPrefs", "billing"] as const;

/** A health token's document id is the secret itself; never put it in an export. */
const SECRET_IDS = new Set<string>(["healthTokens"]);
const BATCH = 400;

type Db = Pick<Firestore, "collection" | "batch">;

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

/** Deletes every document that belongs to the user. Returns how many were removed per collection. */
export async function deleteUserData(db: Db, userId: string): Promise<Record<string, number>> {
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
  for (const name of [...KEYED_BY_USER_ID, "aiUsage"]) {
    const ref = db.collection(name).doc(name === "aiUsage" ? usageDocId(userId) : userId);
    const doc = await ref.get();
    counts[name] = doc.exists ? 1 : 0;
    if (doc.exists) await ref.delete();
  }
  return counts;
}
