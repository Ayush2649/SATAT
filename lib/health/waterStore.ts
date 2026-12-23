import { adminDb } from "@/lib/firebaseAdmin";
import { WATER_MAX_DAY_ML, applyWaterChange } from "@/lib/health/water";

/**
 * Water lives in the day's `habits` record, the same one Orbit writes to when
 * asked to "log 500 ml of water", so both ways of logging share one total.
 * Every write goes through saveDayHabits: one record per person per day, saved
 * in a transaction, so two taps at the same moment both count.
 */
const dayQuery = (userId: string, date: string) =>
  adminDb.collection("habits").where("userId", "==", userId).where("date", "==", date);

const mlOf = (data: any) => (Number.isFinite(data?.waterMl) && data.waterMl > 0 ? Math.round(data.waterMl) : 0);

/**
 * Older versions could leave two records for one day when two writes crossed.
 * Each holds water the other lacks, so the day is their sum (within the daily cap).
 */
function combine(rows: any[]): { waterMl: number; reflection: string } {
  const notes = rows.map((row) => (typeof row?.reflection === "string" ? row.reflection.trim() : "")).filter(Boolean);
  return {
    waterMl: Math.min(WATER_MAX_DAY_ML, rows.reduce((sum, row) => sum + mlOf(row), 0)),
    reflection: Array.from(new Set(notes)).join("\n"),
  };
}

export async function readDayWater(userId: string, date: string): Promise<number> {
  const snap = await dayQuery(userId, date).get();
  return combine(snap.docs.map((doc) => doc.data())).waterMl;
}

/** Adds or removes water and/or replaces the day's note. Returns the saved day. */
export async function saveDayHabits(
  userId: string,
  date: string,
  { changeMl = 0, reflection }: { changeMl?: number; reflection?: string },
  now = Date.now(),
): Promise<{ waterMl: number; reflection: string }> {
  const ref = adminDb.collection("habits").doc(`${userId}_${date}`);
  return adminDb.runTransaction(async (tx) => {
    // Reading the record itself, even when missing, makes a simultaneous first write wait or retry.
    const [snap] = await Promise.all([tx.get(dayQuery(userId, date)), tx.get(ref)]);
    const rows = snap.docs.map((doc) => doc.data());
    const current = combine(rows);
    const day = {
      waterMl: applyWaterChange(current.waterMl, Number.isFinite(changeMl) ? Math.round(changeMl) : 0),
      reflection: reflection || current.reflection,
    };
    snap.docs.filter((doc) => doc.id !== ref.id).forEach((doc) => tx.delete(doc.ref));
    tx.set(ref, { ...Object.assign({}, ...rows), userId, date, ...day, updatedAt: now });
    return day;
  });
}

/** Adds (or, with a negative number, removes) water for a day and returns the new total. */
export async function changeDayWater(userId: string, date: string, changeMl: number, now = Date.now()): Promise<number> {
  return (await saveDayHabits(userId, date, { changeMl }, now)).waterMl;
}
