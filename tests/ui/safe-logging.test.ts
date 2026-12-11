import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import { runUndoable, flushUndoables } from "@/lib/undoableAction";
import { createTaskActions } from "@/lib/tasks/taskActions";
import { parseWorkoutDraft, workoutDraftKey, WORKOUT_DRAFT_MAX_AGE_MS } from "@/lib/workouts/draft";
import type { Task } from "@/types";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");
const flushMicrotasks = () => new Promise((r) => setImmediate(r));

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

describe("runUndoable", () => {
  it("commits only after the grace period", async () => {
    const commit = vi.fn(async () => {});
    const h = runUndoable({ commit, restore: vi.fn(), delayMs: 5000 });
    vi.advanceTimersByTime(4999);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await expect(h.done).resolves.toBe("committed");
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("undo restores and never writes", async () => {
    const commit = vi.fn(async () => {});
    const restore = vi.fn();
    const h = runUndoable({ commit, restore, delayMs: 5000 });
    expect(h.undo()).toBe(true);
    vi.advanceTimersByTime(10000);
    await expect(h.done).resolves.toBe("undone");
    expect(commit).not.toHaveBeenCalled();
    expect(restore).toHaveBeenCalledTimes(1);
    expect(h.undo()).toBe(false);
  });

  it("a failed write restores the item and reports it", async () => {
    const restore = vi.fn();
    const onFailed = vi.fn();
    const h = runUndoable({ commit: async () => { throw new Error("offline"); }, restore, onFailed, delayMs: 10 });
    vi.advanceTimersByTime(10);
    await expect(h.done).resolves.toBe("failed");
    expect(restore).toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalled();
  });

  it("flush writes pending deletes immediately (page hidden or left)", async () => {
    const commit = vi.fn(async () => {});
    const h = runUndoable({ commit, restore: vi.fn(), delayMs: 5000 });
    flushUndoables();
    await expect(h.done).resolves.toBe("committed");
    expect(h.undo()).toBe(false);
  });
});

describe("Task delete with Undo", () => {
  const task = (id: string): Task =>
    ({ id, title: id, frequency: "daily", status: "pending", projectId: "", userId: "u", createdAt: 1 }) as Task;

  function harness() {
    let state = [task("a"), task("b"), task("c")];
    const persistDelete = vi.fn(async () => {});
    const toast = vi.fn();
    const actions = createTaskActions({
      persistUpdate: async () => {},
      persistDelete,
      setTasks: (fn) => { state = fn(state); },
      toast,
      undoMs: 5000,
      logError: () => {},
    });
    return { actions, persistDelete, toast, get: () => state.map((t) => t.id) };
  }

  it("hides the task at once, offers Undo, and writes after 5 s", async () => {
    const h = harness();
    const done = h.actions.remove(task("b"));
    expect(h.get()).toEqual(["a", "c"]);
    const [msg, kind, opts] = h.toast.mock.calls[0];
    expect([msg, kind, opts.action.label, opts.durationMs]).toEqual(["Task deleted", "info", "Undo", 5000]);
    expect(h.persistDelete).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    await expect(done).resolves.toBe(true);
    expect(h.persistDelete).toHaveBeenCalledWith("b");
  });

  it("Undo puts the task back in place and nothing is deleted", async () => {
    const h = harness();
    const done = h.actions.remove(task("b"));
    h.toast.mock.calls[0][2].action.onClick();
    await expect(done).resolves.toBe(false);
    expect(h.get()).toEqual(["a", "b", "c"]);
    vi.advanceTimersByTime(10000);
    await flushMicrotasks();
    expect(h.persistDelete).not.toHaveBeenCalled();
  });
});

describe("Unsaved workout draft", () => {
  const ctx = { userId: "u1", today: "2026-12-11", now: 1_000_000 };
  const draft = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      v: 1, userId: "u1", day: "2026-12-11", savedAt: 1_000_000 - 1000,
      exercises: [{ id: "e", name: "Bench Press", sets: [{ id: "s", reps: 8, weight: 60, unit: "kg", completed: true }] }],
      cardioLogs: [], duration: 50, title: "Push Day", isEditingSession: true, ...over,
    });

  it("restores a same-day draft for the same user", () => {
    const d = parseWorkoutDraft(draft(), ctx)!;
    expect(d.title).toBe("Push Day");
    expect(d.duration).toBe(50);
    expect(d.exercises[0].sets[0].completed).toBe(true);
  });

  it("drops drafts that are another user's, another day's, stale, empty or corrupt", () => {
    expect(parseWorkoutDraft(draft({ userId: "u2" }), ctx)).toBeNull();
    expect(parseWorkoutDraft(draft({ day: "2026-12-10" }), ctx)).toBeNull();
    expect(parseWorkoutDraft(draft({ savedAt: ctx.now - WORKOUT_DRAFT_MAX_AGE_MS - 1 }), ctx)).toBeNull();
    expect(parseWorkoutDraft(draft({ exercises: [] }), ctx)).toBeNull();
    expect(parseWorkoutDraft("{not json", ctx)).toBeNull();
    expect(parseWorkoutDraft(null, ctx)).toBeNull();
  });

  it("keys drafts per user", () => {
    expect(workoutDraftKey("u1")).not.toBe(workoutDraftKey("u2"));
  });
});

describe("Pages wire the guards in", () => {
  it("task form ignores a second tap while saving", () => {
    const src = read("components/tasks/TaskBoard.tsx");
    expect(src).toContain("submittingRef.current");
    expect(src).toContain("disabled={!title.trim() || submitting}");
    expect(src).toContain("undoMs: 5000");
    expect(src).toContain("withoutPendingDeletes(");
  });

  it("task cards open with a real, labelled button", () => {
    const src = read("components/tasks/TaskBoard.tsx");
    expect(src).toContain("aria-label={`Edit task: ${task.title}`}");
    expect(src).not.toContain("onClick={() => !done && onEdit(task)}");
  });

  it("workout save uses a ref guard and the page keeps a draft", () => {
    const src = read("components/workout/WorkoutPage.tsx");
    expect(src).toContain("savingRef.current");
    expect(src).toContain("workoutDraftKey(userId)");
  });

  it("meal delete offers Undo", () => {
    const src = read("components/diet/DietPage.tsx");
    expect(src).toContain("runUndoable(");
    expect(src).toContain('label: "Undo"');
  });
});
