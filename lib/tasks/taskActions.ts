import type { Task } from "@/types";
import { runUndoable } from "@/lib/undoableAction";

/**
 * Optimistic task mutations with per-item rollback.
 *
 * Every action updates local state first, then persists to Firestore. Success
 * feedback is shown only once the write has succeeded. If the write fails, only
 * the affected task is restored, so other changes made in the meantime are kept.
 *
 * Kept free of React and Firebase imports so it can be unit-tested directly.
 * Merge d589e08 silently dropped the persistence calls from TaskBoard's inline
 * handlers; routing them through here lets tests/tasks/taskActions.test.ts
 * catch that.
 */
export interface TaskActionDeps {
  persistUpdate: (taskId: string, updates: Partial<Task>) => Promise<void>;
  persistDelete: (taskId: string) => Promise<void>;
  setTasks: (updater: (prev: Task[]) => Task[]) => void;
  toast: (
    message: string,
    kind: "success" | "error" | "info",
    options?: { action?: { label: string; onClick: () => void }; durationMs?: number }
  ) => void;
  /** Grace period before a delete is written, with an Undo button. 0 = immediate. */
  undoMs?: number;
  /** Called after a successful write, e.g. to refetch and refresh Orbit context. */
  onPersisted?: () => void;
  now?: () => number;
  logError?: (message: string, err: unknown) => void;
}

/** Fields set to `undefined` mean "remove this field" at the persistence layer. */
export function toggleUpdates(task: Task, now: number): Partial<Task> {
  return task.status === "completed"
    ? { status: "pending", completedAt: undefined }
    : { status: "completed", completedAt: now };
}

export function createTaskActions(deps: TaskActionDeps) {
  const now = deps.now ?? Date.now;
  const logError = deps.logError ?? ((m, e) => console.error(m, e));

  const patchLocal = (taskId: string, patch: Partial<Task>) =>
    deps.setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const next = { ...t, ...patch } as Task;
        for (const [k, v] of Object.entries(patch)) {
          if (v === undefined) delete (next as unknown as Record<string, unknown>)[k];
        }
        return next;
      })
    );

  const restoreLocal = (original: Task) =>
    deps.setTasks((prev) => prev.map((t) => (t.id === original.id ? original : t)));

  async function toggle(task: Task): Promise<boolean> {
    const updates = toggleUpdates(task, now());
    patchLocal(task.id, updates);
    try {
      await deps.persistUpdate(task.id, updates);
    } catch (err) {
      logError("Failed to toggle task:", err);
      restoreLocal(task);
      deps.toast("Couldn't update task. Please try again.", "error");
      return false;
    }
    if (updates.status === "completed") {
      // A mis-tap is easy on a phone: offer Undo, which reopens the task.
      const completed = { ...task, ...updates } as Task;
      deps.toast("Task completed! 🎉", "success", {
        action: { label: "Undo", onClick: () => void toggle(completed) },
      });
    }
    deps.onPersisted?.();
    return true;
  }

  async function update(original: Task, updates: Partial<Task>): Promise<boolean> {
    patchLocal(original.id, updates);
    try {
      await deps.persistUpdate(original.id, updates);
    } catch (err) {
      logError("Failed to update task:", err);
      restoreLocal(original);
      deps.toast("Couldn't save changes. Please try again.", "error");
      return false;
    }
    deps.toast("Task updated", "success");
    deps.onPersisted?.();
    return true;
  }

  async function remove(original: Task): Promise<boolean> {
    let index = -1;
    deps.setTasks((prev) => {
      index = prev.findIndex((t) => t.id === original.id);
      return prev.filter((t) => t.id !== original.id);
    });
    const restore = () =>
      deps.setTasks((prev) => {
        if (prev.some((t) => t.id === original.id)) return prev;
        const next = [...prev];
        next.splice(index < 0 ? 0 : Math.min(index, next.length), 0, original);
        return next;
      });
    const failed = (err: unknown) => {
      logError("Failed to delete task:", err);
      deps.toast("Couldn't delete task. Please try again.", "error");
    };

    const undoMs = deps.undoMs ?? 0;
    if (undoMs <= 0) {
      try {
        await deps.persistDelete(original.id);
      } catch (err) {
        restore();
        failed(err);
        return false;
      }
      deps.toast("Task deleted", "info");
      deps.onPersisted?.();
      return true;
    }

    const handle = runUndoable({
      commit: () => deps.persistDelete(original.id),
      restore,
      onFailed: failed,
      delayMs: undoMs,
    });
    deps.toast("Task deleted", "info", {
      action: { label: "Undo", onClick: () => handle.undo() },
      durationMs: undoMs,
    });
    const outcome = await handle.done;
    if (outcome === "committed") deps.onPersisted?.();
    return outcome === "committed";
  }

  return { toggle, update, remove };
}
