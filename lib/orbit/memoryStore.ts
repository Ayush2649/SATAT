import { adminDb } from "@/lib/firebaseAdmin";
import { applyMemoryChange, type MemoryChange, type MemoryItem, type MemoryNote } from "@/lib/orbit/memory";
import { NO_PROMISES, applyPromises, nextAskAt, type OrbitPromise, type PromiseChange } from "@/lib/orbit/promises";

/** One record per person, written only by the server. It is part of the data download and of account deletion. */
const memoryRef = (userId: string) => adminDb.collection("orbitMemory").doc(userId);

export interface OrbitRecord { items: MemoryItem[]; promises: OrbitPromise[] }

export const recordOf = (data: any): OrbitRecord => ({
  items: (Array.isArray(data?.items) ? data.items : []).filter((i: any) => typeof i?.id === "string" && typeof i?.text === "string"),
  promises: (Array.isArray(data?.promises) ? data.promises : []).filter((p: any) =>
    typeof p?.id === "string" && typeof p?.text === "string" && typeof p?.date === "string" && Number.isFinite(p?.askAt)),
});

/** What is written back. `nextAskAt` is there only while something is waiting, so the reminder job finds just those people. */
export function toDoc({ items, promises }: OrbitRecord, now: number) {
  const next = nextAskAt(promises);
  return { items, ...(promises.length ? { promises } : {}), ...(next === null ? {} : { nextAskAt: next }), updatedAt: now };
}

export async function readMemory(userId: string): Promise<OrbitRecord> {
  const doc = await memoryRef(userId).get();
  return recordOf(doc.exists ? doc.data() : null);
}

/** Saves a change in one step, so two chats open at once can't undo each other. */
export async function changeMemory(userId: string, change: MemoryChange, vows: PromiseChange = NO_PROMISES, now = Date.now()): Promise<MemoryNote> {
  const ref = memoryRef(userId);
  return adminDb.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    const kept = recordOf(doc.exists ? doc.data() : null);
    const newId = () => crypto.randomUUID().slice(0, 8);
    const { items, note } = applyMemoryChange(kept.items, change, now, newId);
    const { promises, promised } = applyPromises(kept.promises, vows, now, newId);
    tx.set(ref, toDoc({ items, promises }, now));
    return promised.length ? { ...note, promised } : note;
  });
}

export async function clearMemory(userId: string): Promise<void> {
  await memoryRef(userId).delete();
}
