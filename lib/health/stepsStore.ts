// The only place a day's steps are read or written (server side).
import { adminDb } from "@/lib/firebaseAdmin";
import { MAX_STEPS, sourceOf, type DaySteps, type StepSource } from "@/lib/health/steps";

const COLLECTION = "healthActivity";

export type ManualResult =
  | { ok: true; day: DaySteps }
  | { ok: false; code: "WATCH_SOURCE"; day: DaySteps };

const docId = (userId: string, date: string) => `${userId}_${date}`;

function toDay(date: string, row: any, userId: string): DaySteps {
  // A document that isn't this user's is treated as missing.
  if (!row || row.userId !== userId) return { date, steps: 0, source: null, updatedAt: null };
  const source = sourceOf(row);
  const steps = Number.isFinite(Number(row.steps)) ? Math.max(0, Math.round(Number(row.steps))) : 0;
  return { date, steps, source, updatedAt: typeof row.updatedAt === "number" ? row.updatedAt : null };
}

async function write(userId: string, date: string, steps: number, source: StepSource, now: number): Promise<DaySteps> {
  await adminDb.collection(COLLECTION).doc(docId(userId, date)).set(
    { userId, date, steps, source, updatedAt: now },
    { merge: true },
  );
  return { date, steps, source, updatedAt: now };
}

export async function readDaySteps(userId: string, date: string): Promise<DaySteps> {
  const snap = await adminDb.collection(COLLECTION).doc(docId(userId, date)).get();
  return toDay(date, snap.exists ? snap.data() : undefined, userId);
}

/**
 * A watch value replaces a typed one. Two things are refused, because a day's
 * step total only grows: a zero when the day already has a value (a phone that
 * couldn't read Health sends 0), and a count lower than the watch value held.
 * Returns whether anything was saved.
 */
export async function saveWatchSteps(userId: string, date: string, steps: number, now: number = Date.now()): Promise<boolean> {
  const current = await readDaySteps(userId, date);
  if (current.source !== null && steps === 0) return false;
  if (current.source === "watch" && steps < current.steps) return false;
  await write(userId, date, steps, "watch", now);
  return true;
}

/** Sets the day's total by hand. Refused once the day has a watch value. */
export async function saveManualSteps(userId: string, date: string, steps: number, now: number = Date.now()): Promise<ManualResult> {
  const current = await readDaySteps(userId, date);
  if (current.source === "watch") return { ok: false, code: "WATCH_SOURCE", day: current };
  return { ok: true, day: await write(userId, date, steps, "manual", now) };
}

/** Adds to a manual day's total (Orbit's "log N steps"). Refused on a watch day. */
export async function addManualSteps(userId: string, date: string, delta: number, now: number = Date.now()): Promise<ManualResult> {
  const current = await readDaySteps(userId, date);
  if (current.source === "watch") return { ok: false, code: "WATCH_SOURCE", day: current };
  const total = Math.min(MAX_STEPS, Math.max(0, current.steps + Math.round(delta)));
  return { ok: true, day: await write(userId, date, total, "manual", now) };
}

/** Every stored day for a user, oldest first. */
export async function listDaySteps(userId: string): Promise<DaySteps[]> {
  const snap = await adminDb.collection(COLLECTION).where("userId", "==", userId).get();
  return snap.docs
    .map((d: any) => { const row = d.data(); return toDay(String(row?.date ?? ""), row, userId); })
    .filter((day: DaySteps) => day.source !== null && day.date)
    .sort((a: DaySteps, b: DaySteps) => a.date.localeCompare(b.date));
}

/** The newest day that came from a watch, or null. */
export async function lastWatchSync(userId: string): Promise<DaySteps | null> {
  const days = (await listDaySteps(userId)).filter((d) => d.source === "watch");
  return days.length ? days[days.length - 1] : null;
}
