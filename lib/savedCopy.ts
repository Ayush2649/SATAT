// lib/savedCopy.ts
// The last data each screen downloaded, kept on this device so the app opens with it
// at once and refreshes behind it. Every key ends with the user's id; signing out
// removes the copies, and signing in removes any that belong to someone else.

const PREFIX = "satat_saved:v1:";
/** Older copies are ignored: too out of date to be worth showing. */
export const SAVED_MAX_AGE_MS = 14 * 24 * 60 * 60_000;
/** One list may not take more than this; localStorage holds about 5 million characters in all. */
const MAX_CHARS = 1_200_000;

// Set on sign-out, so a download still running cannot save data again afterwards.
let stopped = false;

const store = (): Storage | null => {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
};

/** Only plain data survives a save; a list holding anything else (dates, database types) is not saved. */
function isPlain(v: unknown): boolean {
  if (v === null || typeof v !== "object") return typeof v !== "function";
  if (Array.isArray(v)) return v.every(isPlain);
  const proto = Object.getPrototypeOf(v);
  return (proto === Object.prototype || proto === null) && Object.values(v).every(isPlain);
}

const savedKeys = (s: Storage): string[] =>
  Array.from({ length: s.length }, (_, i) => s.key(i) ?? "").filter((k) => k.startsWith(PREFIX));

export function saveCopy(key: string, value: unknown): void {
  const s = store();
  if (!s || stopped || value === undefined) return;
  try {
    const text = isPlain(value) ? JSON.stringify({ at: Date.now(), value }) : "";
    if (text && text.length <= MAX_CHARS) s.setItem(PREFIX + key, text);
    else s.removeItem(PREFIX + key);
  } catch {
    // Storage is full or blocked: an old copy must not outlive the data it came from.
    try { s.removeItem(PREFIX + key); } catch { /* nothing more to do */ }
  }
}

/** The saved copy, or undefined when there is none. `null` is a real saved value ("no goals set"). */
export function readCopy<T>(key: string): T | undefined {
  try {
    const parsed = JSON.parse(store()?.getItem(PREFIX + key) ?? "null");
    if (!parsed || typeof parsed.at !== "number" || !("value" in parsed)) return undefined;
    return Date.now() - parsed.at > SAVED_MAX_AGE_MS ? undefined : (parsed.value as T);
  } catch {
    return undefined;
  }
}

/** Forget the copies of one collection. Called when its data changes. */
export function dropCopies(collection: string): void {
  const s = store();
  if (!s) return;
  try { savedKeys(s).filter((k) => k.startsWith(`${PREFIX}${collection}:`)).forEach((k) => s.removeItem(k)); } catch { /* blocked */ }
}

/** Sign-out: remove every copy and save nothing more until the page reloads. */
export function clearSavedCopies(): void {
  stopped = true;
  const s = store();
  if (!s) return;
  try { savedKeys(s).forEach((k) => s.removeItem(k)); } catch { /* blocked */ }
}

/** Sign-in: remove copies that belong to anyone but this user. */
export function keepOnlyCopiesOf(userId: string): void {
  stopped = false;
  const s = store();
  if (!s) return;
  try { savedKeys(s).filter((k) => !k.endsWith(`:${userId}`)).forEach((k) => s.removeItem(k)); } catch { /* blocked */ }
}
