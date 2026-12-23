import { readCopy, saveCopy } from "@/lib/savedCopy";

type Kind = "steps" | "water";
const key = (kind: Kind, uid: string) => `${kind}:today:${uid}`;

/** Keeps the latest numbers for one day on this device, so Today opens with them. */
export function saveDay(kind: Kind, uid: string | undefined, date: string, value: object): void {
  if (uid) saveCopy(key(kind, uid), { date, value });
}

/** The saved numbers, only when they are for this person and this day. */
export function readSavedDay<T>(kind: Kind, uid: string | undefined, date: string): T | undefined {
  const copy = uid ? readCopy<{ date?: string; value?: T }>(key(kind, uid)) : undefined;
  return copy?.date === date ? copy.value : undefined;
}
