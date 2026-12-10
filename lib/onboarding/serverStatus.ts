import { PRELAUNCH_EXEMPT_USER_IDS } from "@/lib/onboarding/constants";

/**
 * Server-authoritative onboarding status.
 *
 * Returns true/false from the user's profile document, or null when Firestore
 * could not be read. Callers decide how to treat null; they must never fall
 * back to a value supplied by the client.
 */
export async function readOnboardingComplete(userId: string | undefined | null): Promise<boolean | null> {
  if (!userId) return false;
  if (PRELAUNCH_EXEMPT_USER_IDS.includes(userId)) return true;
  try {
    const { adminDb } = await import("@/lib/firebaseAdmin");
    const snap = await adminDb.collection("userProfiles").doc(userId).get();
    return snap.exists && typeof snap.data()?.completedAt === "number";
  } catch (err) {
    console.warn("[onboarding] Could not read onboarding status:", (err as Error)?.message);
    return null;
  }
}
