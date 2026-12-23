// lib/readCache.ts
// A short-lived, in-memory cache for Firestore reads, so switching tabs does not
// download the same lists again and two components asking at once share one request.
// Every write clears its collection (see lib/firestore.ts), so the app never shows
// its own changes late; changes made elsewhere show within READ_TTL_MS.

import { dropCopies, saveCopy } from "./savedCopy";

export const READ_TTL_MS = 60_000;
/** After a change, its lists are downloaded again this long after the last write. */
export const REFRESH_AFTER_WRITE_MS = 2_000;

type Entry = { at: number; value?: unknown; pending?: Promise<unknown> };
const entries = new Map<string, Entry>();

const collectionOf = (key: string) => key.split(":", 1)[0];
/** Writes still being sent, per collection. */
const writing = new Map<string, Set<Promise<unknown>>>();
/** How to download each list that has a saved copy, so it can be saved again after a change. */
const savedLoaders = new Map<string, { key: string; load: () => Promise<unknown> }>();
const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Lets reads know a change is on its way, so none of them answers with the data from before it. */
export function trackWrite(collections: string[], write: Promise<unknown>): void {
  for (const c of collections) {
    const set = writing.get(c) ?? new Set();
    writing.set(c, set.add(write));
    const done = () => { set.delete(write); };
    write.then(done, done);
  }
}
const writesSettled = (collection: string) => Promise.allSettled(Array.from(writing.get(collection) ?? []));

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
 * With `saveAs`, the result is also kept on this device for the next time the app opens.
 */
export async function cachedRead<T>(key: string, load: () => Promise<T>, saveAs?: string): Promise<T> {
  if (saveAs) savedLoaders.set(saveAs, { key, load });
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
    if (entries.get(key) === entry) {
      entries.set(key, { at: Date.now(), value });
      if (saveAs) saveCopy(saveAs, value);
    }
    return copy(value);
  } catch (err) {
    if (entries.get(key) === entry) entries.delete(key);
    throw err;
  }
}

/** Forget everything read from one collection. Call after any write to it. */
export function invalidateReads(collection: string): void {
  for (const key of Array.from(entries.keys())) if (key.startsWith(`${collection}:`)) entries.delete(key);
  dropCopies(collection);
}

/** Downloads a changed collection's lists once more, so the next app start opens with the change in them. */
export function refreshSavedSoon(collection: string): void {
  if (typeof window === "undefined") return;
  clearTimeout(refreshTimers.get(collection));
  refreshTimers.set(collection, setTimeout(() => {
    refreshTimers.delete(collection);
    savedLoaders.forEach(({ key, load }, saveAs) => {
      if (collectionOf(key) === collection) cachedRead(key, load, saveAs).catch(() => { /* saved on the next read */ });
    });
  }, REFRESH_AFTER_WRITE_MS));
}

/**
 * A read for a screen that is already showing its saved copy, where the user can make
 * changes while it runs. If something changed meanwhile, the answer is read again.
 */
export async function readSettled<T>(collections: string[], read: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    await Promise.all(collections.map(writesSettled));
    let changed = false;
    const stop = onChange(collections, () => { changed = true; });
    try {
      const value = await read();
      if (!changed || tries >= 3) return value;
    } finally {
      stop();
    }
  }
}

const changeWatchers = new Set<(collections: string[]) => void>();
function onChange(collections: string[], fn: () => void): () => void {
  const watcher = (changed: string[]) => { if (changed.some((c) => collections.includes(c))) fn(); };
  changeWatchers.add(watcher);
  return () => { changeWatchers.delete(watcher); };
}
/** Called when a write starts and again when it ends. */
export function noteChange(collections: string[]): void {
  changeWatchers.forEach((w) => w(collections));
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
