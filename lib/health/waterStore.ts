import { adminDb } from "@/lib/firebaseAdmin";
import { applyWaterChange } from "@/lib/health/water";

/**
 * Water lives in the day's `habits` record, the same one Orbit writes to when
 * asked to "log 500 ml of water", so both ways of logging share one total.
 */
async function dayDoc(userId: string, date: string) {
  const snap = await adminDb.collection("habits").where("userId", "==", userId).where("date", "==", date).get();
  return snap.docs[0];
}

const mlOf = (data: any) => (Number.isFinite(data?.waterMl) && data.waterMl > 0 ? Math.round(data.waterMl) : 0);

export async function readDayWater(userId: string, date: string): Promise<number> {
  const doc = await dayDoc(userId, date);
  return doc ? mlOf(doc.data()) : 0;
}

/** Adds (or, with a negative number, removes) water for a day and returns the new total. */
export async function changeDayWater(userId: string, date: string, changeMl: number, now = Date.now()): Promise<number> {
  const doc = await dayDoc(userId, date);
  const total = applyWaterChange(doc ? mlOf(doc.data()) : 0, changeMl);
  if (doc) await adminDb.collection("habits").doc(doc.id).update({ waterMl: total, updatedAt: now });
  else await adminDb.collection("habits").add({ userId, date, waterMl: total, reflection: "", updatedAt: now });
  return total;
}
