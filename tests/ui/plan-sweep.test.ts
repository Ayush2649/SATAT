import { describe, it, expect, vi } from "vitest";
import fs from "fs";
import path from "path";
import { createTaskActions } from "@/lib/tasks/taskActions";
import { taskHistoryStats, completionStreak } from "@/lib/tasks/historyStats";
import type { Task } from "@/types";

const src = fs.readFileSync(path.resolve(process.cwd(), "components/tasks/TaskBoard.tsx"), "utf8");

const at = (day: string, hour = 10) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();
const task = (over: Partial<Task> = {}): Task =>
  ({ id: "t1", title: "Write report", frequency: "daily", status: "pending", projectId: "", userId: "u", createdAt: 1, ...over }) as Task;

describe("T9: History shows only real numbers", () => {
  it("no tasks: no completion % and no streak (hidden, not 85% / 24)", () => {
    expect(taskHistoryStats([], "2026-12-11")).toEqual({ totalCompleted: 0, completionRatePct: null, streakDays: null });
  });

  it("computes completion % and streak from completed tasks", () => {
    const tasks = [
      task({ id: "a", status: "completed", completedAt: at("2026-12-11") }),
      task({ id: "b", status: "completed", completedAt: at("2026-12-10") }),
      task({ id: "c", status: "completed", completedAt: at("2026-12-08") }),
      task({ id: "d" }),
    ];
    expect(taskHistoryStats(tasks, "2026-12-11")).toEqual({ totalCompleted: 3, completionRatePct: 75, streakDays: 2 });
  });

  it("a streak survives until the end of the next day, then breaks", () => {
    const tasks = [task({ status: "completed", completedAt: at("2026-12-10") })];
    expect(completionStreak(tasks, "2026-12-11")).toBe(1);
    expect(completionStreak(tasks, "2026-12-12")).toBe(0);
  });

  it("the invented stats are gone from the page", () => {
    expect(src).not.toMatch(/0\.42/);
    expect(src).not.toContain("25m Logged");
    expect(src).not.toContain("auto-logged");
    expect(src).not.toContain(": 85");
    expect(src).not.toContain("* 25}m deep focus");
    expect(src).not.toMatch(/>24</);
  });
});

describe("T4: completing a task offers Undo", () => {
  it("Undo reopens the task and persists it", async () => {
    let state = [task()];
    const persistUpdate = vi.fn(async () => {});
    const toast = vi.fn();
    const actions = createTaskActions({
      persistUpdate,
      persistDelete: async () => {},
      setTasks: (fn) => { state = fn(state); },
      toast,
      now: () => 500,
      logError: () => {},
    });
    await actions.toggle(task());
    expect(state[0].status).toBe("completed");
    const opts = toast.mock.calls[0][2];
    expect(opts.action.label).toBe("Undo");
    opts.action.onClick();
    await new Promise((r) => setImmediate(r));
    expect(persistUpdate).toHaveBeenLastCalledWith("t1", { status: "pending", completedAt: undefined });
    expect(state[0].status).toBe("pending");
    // Reopening shows no second "completed" toast.
    expect(toast.mock.calls.filter((c) => c[1] === "success")).toHaveLength(1);
  });
});

describe("Plan page wiring (data safety)", () => {
  it("T1: starts loading, and a failed load shows an error card with Retry", () => {
    expect(src).toContain("const [loading, setLoading] = useState(!opening)");
    expect(src).toContain("setLoadError(true)");
    expect(src).toContain("Couldn&rsquo;t load your tasks");
    expect(src).toContain("setReloadKey((k) => k + 1)");
    // The error branch is rendered before the skeleton/empty state.
    expect(src.indexOf("if (loadError)")).toBeLessThan(src.indexOf("if (loading)"));
  });

  it("T2: the edit sheet closes only after the save succeeds", () => {
    expect(src).toContain("const ok = await taskActions.update(task, clean);");
    expect(src).toContain("if (ok) setEditingTask(null);");
    expect(src).not.toMatch(/setEditingTask\(null\);\s*\n\s*await taskActions\.update/);
  });

  it("T3: new tasks default to no priority; edits keep the task's own", () => {
    expect(src).toContain('initialTask?.priority ?? "none"');
    expect(src).toContain('setPriority("none")');
    expect(src).not.toContain('initialTask?.priority ?? "high"');
    expect(src).not.toContain("EVENING RESTORATION");
  });

  it("T7: project create and quick-add ignore a second tap", () => {
    expect(src).toContain("savingRef.current");
    expect(src).toContain("quickAddingRef.current");
    expect(src).toContain("disabled={quickAdding}");
  });

  it("T16: project delete uses an in-app confirm and awaits unlinking", () => {
    expect(src).not.toContain("window.confirm");
    expect(src).toContain("Promise.allSettled(");
    expect(src).toContain("ConfirmDeleteProjectSheet");
  });

  it("T13: a cleared date never saves as empty", () => {
    expect(src).toContain("const date = dueDate || initialTask?.dueDate || defaultDate;");
    expect(src).toContain("min={minDate}");
  });

  it("T18/T19: plain copy, no fake match badge", () => {
    expect(src).not.toContain("Schedule into Today's Rhythm");
    expect(src).not.toContain("DOMAIN WORKSPACE");
    expect(src).not.toContain("✓ Matched");
    expect(src).toContain("DUE DATE");
    expect(src).toContain('{submitting ? "Saving…" : initialTask ? "Save changes" : "Add task"}');
  });

  it("T6: the hero only suggests a task on the selected date", () => {
    expect(src).toContain("const nextPendingTask: Task | undefined = tasksForDate[0];");
    expect(src).not.toContain('allTasks.find((t) => t.status === "pending")');
  });
});
