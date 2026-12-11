import { describe, it, expect, vi } from "vitest";
import { createTaskActions, toggleUpdates } from "@/lib/tasks/taskActions";
import type { Task } from "@/types";

const task = (over: Partial<Task> = {}): Task =>
  ({
    id: "t1",
    title: "Write report",
    frequency: "daily",
    status: "pending",
    projectId: "",
    userId: "u1",
    createdAt: 1,
    ...over,
  }) as Task;

function harness(initial: Task[], opts: { fail?: boolean } = {}) {
  let state = initial;
  const persistUpdate = vi.fn(async () => {
    if (opts.fail) throw new Error("permission-denied");
  });
  const persistDelete = vi.fn(async () => {
    if (opts.fail) throw new Error("permission-denied");
  });
  const toast = vi.fn();
  const onPersisted = vi.fn();
  const actions = createTaskActions({
    persistUpdate,
    persistDelete,
    setTasks: (fn) => {
      state = fn(state);
    },
    toast,
    onPersisted,
    now: () => 1000,
    logError: () => {},
  });
  return { actions, persistUpdate, persistDelete, toast, onPersisted, get: () => state };
}

describe("toggleUpdates", () => {
  it("completes a pending task with a timestamp", () => {
    expect(toggleUpdates(task(), 5)).toEqual({ status: "completed", completedAt: 5 });
  });
  it("reopens a completed task and clears completedAt", () => {
    expect(toggleUpdates(task({ status: "completed", completedAt: 5 }), 9)).toEqual({
      status: "pending",
      completedAt: undefined,
    });
  });
});

describe("createTaskActions: writes are persisted", () => {
  it("toggle persists completion to Firestore", async () => {
    const h = harness([task()]);
    await expect(h.actions.toggle(task())).resolves.toBe(true);
    expect(h.persistUpdate).toHaveBeenCalledWith("t1", { status: "completed", completedAt: 1000 });
    expect(h.get()[0]).toMatchObject({ status: "completed", completedAt: 1000 });
    expect(h.toast).toHaveBeenCalledWith("Task completed! 🎉", "success", expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }));
    expect(h.onPersisted).toHaveBeenCalledOnce();
  });

  it("reopening removes completedAt locally and asks persistence to delete it", async () => {
    const done = task({ status: "completed", completedAt: 5 });
    const h = harness([done]);
    await h.actions.toggle(done);
    expect(h.persistUpdate).toHaveBeenCalledWith("t1", { status: "pending", completedAt: undefined });
    expect(h.get()[0].status).toBe("pending");
    expect("completedAt" in h.get()[0]).toBe(false);
  });

  it("update persists edits", async () => {
    const h = harness([task()]);
    await h.actions.update(task(), { title: "Renamed" });
    expect(h.persistUpdate).toHaveBeenCalledWith("t1", { title: "Renamed" });
    expect(h.get()[0].title).toBe("Renamed");
    expect(h.toast).toHaveBeenCalledWith("Task updated", "success");
  });

  it("remove persists deletion", async () => {
    const h = harness([task(), task({ id: "t2" })]);
    await h.actions.remove(task());
    expect(h.persistDelete).toHaveBeenCalledWith("t1");
    expect(h.get().map((t) => t.id)).toEqual(["t2"]);
    expect(h.toast).toHaveBeenCalledWith("Task deleted", "info");
  });
});

describe("createTaskActions: failed writes roll back", () => {
  it("toggle restores the task and shows an error, never a success toast", async () => {
    const h = harness([task()], { fail: true });
    await expect(h.actions.toggle(task())).resolves.toBe(false);
    expect(h.get()[0]).toEqual(task());
    expect(h.toast).toHaveBeenCalledTimes(1);
    expect(h.toast.mock.calls[0][1]).toBe("error");
    expect(h.onPersisted).not.toHaveBeenCalled();
  });

  it("update restores only the edited task, keeping other concurrent changes", async () => {
    let state: Task[] = [task(), task({ id: "t2", title: "Other" })];
    let reject!: (e: Error) => void;
    const actions = createTaskActions({
      persistUpdate: () => new Promise<void>((_, r) => (reject = r)),
      persistDelete: async () => {},
      setTasks: (fn) => {
        state = fn(state);
      },
      toast: () => {},
      logError: () => {},
    });
    const pending = actions.update(task(), { title: "Renamed" });
    state = state.map((t) => (t.id === "t2" ? { ...t, title: "Edited elsewhere" } : t));
    reject(new Error("offline"));
    await expect(pending).resolves.toBe(false);
    expect(state[0].title).toBe("Write report");
    expect(state[1].title).toBe("Edited elsewhere");
  });

  it("remove re-inserts the task at its original position", async () => {
    const h = harness([task({ id: "a" }), task(), task({ id: "c" })], { fail: true });
    await h.actions.remove(task());
    expect(h.get().map((t) => t.id)).toEqual(["a", "t1", "c"]);
    expect(h.toast.mock.calls[0][1]).toBe("error");
  });
});
