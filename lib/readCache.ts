// lib/readCache.ts
// A short-lived, in-memory cache for Firestore reads, so switching tabs does not
// download the same lists again and two components asking at once share one request.
// Every write clears its collection (see lib/firestore.ts), so the app never shows
// its own changes late; changes made elsewhere show within READ_TTL_MS.

export const READ_TTL_MS = 60_000;

type Entry = { at: number; value?: unknown; pending?: Promise<unknown> };
const entries = new Map<string, Entry>();

/** Copies arrays and plain objects all the way down; anything else is kept as it is. */
function copy<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copy) as unknown as T;
  if (value && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(value)) out[k] = copy((value as Record<string, unknown>)[k]);
      return out as T;
    }
  }
  return value;
}

/**
 * Run `load` unless a fresh result for `key` is already held. Keys look like
 * "<collection>:<query>:<userId>…" so a collection can be cleared by its prefix.
 */
export async function cachedRead<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = entries.get(key);
  if (hit) {
    if (hit.pending) return copy((await hit.pending) as T);
    if (Date.now() - hit.at < READ_TTL_MS) return copy(hit.value as T);
  }
  const pending = load();
  const entry: Entry = { at: Date.now(), pending };
  entries.set(key, entry);
  try {
    const value = await pending;
    // Keep the result only if nothing was cleared while it was loading.
    if (entries.get(key) === entry) entries.set(key, { at: Date.now(), value });
    return copy(value);
  } catch (err) {
    if (entries.get(key) === entry) entries.delete(key);
    throw err;
  }
}

/** Forget everything read from one collection. Call after any write to it. */
export function invalidateReads(collection: string): void {
  for (const key of Array.from(entries.keys())) if (key.startsWith(`${collection}:`)) entries.delete(key);
}

/** Sent on window after this tab changes data; detail.collections names what changed. */
export const DATA_CHANGED_EVENT = "satat:data-changed";
export interface DataChangedDetail { collections: string[] }
export function announceDataChanged(collections: string[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<DataChangedDetail>(DATA_CHANGED_EVENT, { detail: { collections } }));
}

/** Forget everything, for example when the data changed somewhere else. */
export function clearReadCache(): void {
  entries.clear();
}

type Listenable = { addEventListener: (name: string, fn: () => void) => void };

/** Drop the cache whenever the data may have changed somewhere other than this tab. */
export function registerCacheListeners(win: Listenable, doc: Listenable & { visibilityState: string }): void {
  // Orbit's server-side changes announce themselves with this event.
  win.addEventListener("satat:data-refresh", clearReadCache);
  // Coming back to the app: a watch sync or another device may have changed things.
  doc.addEventListener("visibilitychange", () => { if (doc.visibilityState === "visible") clearReadCache(); });
}

if (typeof window !== "undefined") registerCacheListeners(window, document);
