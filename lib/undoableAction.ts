/**
 * Runs a destructive write after a short grace period, so the UI can offer Undo.
 *
 * The caller removes the item from local state first, then calls this. If the
 * user taps Undo before the delay ends, `restore` puts it back and nothing is
 * written. Otherwise `commit` runs. Pending commits are flushed when the page is
 * hidden or closed, so a delete is never silently lost.
 *
 * Kept free of React so it can be unit-tested with fake timers.
 */
export type UndoableOutcome = "committed" | "undone" | "failed";

export interface UndoableHandle {
  /** Cancels the pending write and restores the item. False if too late. */
  undo: () => boolean;
  /** Resolves once the write has run, been undone, or failed. */
  done: Promise<UndoableOutcome>;
}

interface Options {
  commit: () => Promise<void>;
  restore: () => void;
  onFailed?: (err: unknown) => void;
  delayMs: number;
}

const pending = new Set<() => void>();
let listening = false;

function flushAll() {
  for (const run of Array.from(pending)) run();
}

function ensureFlushOnHide() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("pagehide", flushAll);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAll();
  });
}

export function runUndoable({ commit, restore, onFailed, delayMs }: Options): UndoableHandle {
  let settled = false;
  let resolveDone!: (o: UndoableOutcome) => void;
  const done = new Promise<UndoableOutcome>((r) => (resolveDone = r));

  const run = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    pending.delete(run);
    commit().then(
      () => resolveDone("committed"),
      (err) => {
        restore();
        onFailed?.(err);
        resolveDone("failed");
      },
    );
  };

  const timer = setTimeout(run, Math.max(0, delayMs));
  pending.add(run);
  ensureFlushOnHide();

  return {
    done,
    undo: () => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      pending.delete(run);
      restore();
      resolveDone("undone");
      return true;
    },
  };
}

/** Test helper: run every pending write now. */
export function flushUndoables() {
  flushAll();
}
