import { adminDb } from "@/lib/firebaseAdmin";
import { recordOf, toDoc } from "@/lib/orbit/memoryStore";
import { askLine, keptLine, wasKept, type OrbitPromise } from "@/lib/orbit/promises";
import { dateInTz } from "@/lib/push/reminderRules";

export interface FollowUp { userId: string; title: string; body: string; url: string }

/** Later than this, a notification would come out of nowhere. Orbit still asks when it is opened. */
const PUSH_FOR_MS = 2 * 3_600_000;
const AT_ONCE = 200;

/**
 * What people said they would do and that is now due, one per person. Each is marked first and then
 * sent, so nobody is asked twice, even when two runs overlap.
 */
export async function takeFollowUps(now: number): Promise<FollowUp[]> {
  const waiting = await adminDb.collection("orbitMemory").where("nextAskAt", "<=", now).limit(AT_ONCE).get();
  const found = await Promise.allSettled(waiting.docs.map(async ({ id }): Promise<FollowUp | null> => {
    const ref = adminDb.collection("orbitMemory").doc(id);
    const due = await adminDb.runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      if (!doc.exists) return [];
      const kept = recordOf(doc.data());
      const ripe = kept.promises.filter((p) => !p.pushed && p.askAt <= now);
      if (ripe.length) tx.set(ref, toDoc({ ...kept, promises: kept.promises.map((p) => (ripe.includes(p) ? { ...p, pushed: true } : p)) }, now));
      return ripe;
    });
    const latest = due.filter((p) => now - p.askAt < PUSH_FOR_MS).sort((a, b) => b.askAt - a.askAt)[0];
    return latest ? { userId: id, ...(await words(id, latest, now)) } : null;
  }));
  return found.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
}

async function words(userId: string, p: OrbitPromise, now: number): Promise<Omit<FollowUp, "userId">> {
  const today = dateInTz(new Date(now), p.tz);
  // When the log can't be read, asking is still right. Praise would be a guess.
  const sessions = p.kind !== "train" ? undefined : await adminDb.collection("workouts")
    .where("userId", "==", userId).where("date", "==", p.date).get()
    .then((s) => s.docs.map((d) => d.data() as { date: string }), () => undefined);
  return wasKept(p, sessions)
    ? { title: "You did it", body: keptLine(p, today), url: "/dashboard" }
    : { title: "Orbit", body: askLine(p, today), url: "/dashboard/orbit" };
}
