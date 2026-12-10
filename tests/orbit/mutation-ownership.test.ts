import { describe, it, expect, vi, beforeEach } from "vitest";

const stores: Record<string, Map<string, any>> = {
  meals: new Map(),
  workouts: new Map(),
  tasks: new Map(),
  habits: new Map(),
};

function collection(name: string) {
  const store = stores[name] ?? new Map();
  return {
    doc: (id: string) => ({
      get: async () => ({ id, exists: store.has(id), data: () => store.get(id) }),
      update: async (patch: any) => store.set(id, { ...store.get(id), ...patch }),
      set: async (data: any, opts?: { merge?: boolean }) =>
        store.set(id, opts?.merge ? { ...store.get(id), ...data } : data),
      delete: async () => store.delete(id),
    }),
    where: (f: string, _o: string, v: any) => {
      const filters = [[f, v]];
      const q: any = {
        where: (f2: string, _o2: string, v2: any) => (filters.push([f2, v2]), q),
        get: async () => ({
          docs: Array.from(store.entries())
            .filter(([, d]) => filters.every(([k, val]) => d[k] === val))
            .map(([id, d]) => ({ id, data: () => d })),
        }),
      };
      return q;
    },
    add: async (data: any) => {
      const id = `new-${store.size}`;
      store.set(id, data);
      return { id };
    },
  };
}

vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: { collection: (n: string) => collection(n) } }));

import {
  assertOwnedDoc,
  OrbitOwnershipError,
  modify_diet_entry,
  delete_diet_entry,
  complete_workout_session,
  reschedule_task_entry,
  complete_task_entry,
  delete_task_entry,
  modify_plan_schedule,
} from "@/lib/orbit/mutationEngine";

const ME = "user-me";
const VICTIM = "user-victim";

beforeEach(() => {
  Object.values(stores).forEach((s) => s.clear());
  stores.meals.set("victim-meal", { userId: VICTIM, name: "Lunch", macros: { calories: 500 } });
  stores.meals.set("my-meal", { userId: ME, name: "Lunch", macros: { calories: 400 } });
  stores.workouts.set("victim-workout", { userId: VICTIM, status: "in-progress" });
  stores.tasks.set("victim-task", { userId: VICTIM, title: "Secret", status: "pending" });
  stores.tasks.set("my-task", { userId: ME, title: "Mine", status: "pending" });
});

describe("assertOwnedDoc", () => {
  it("returns data for the owner", async () => {
    await expect(assertOwnedDoc("tasks", "my-task", ME)).resolves.toMatchObject({ title: "Mine" });
  });
  it("rejects other users' docs, missing docs and path-like ids with the same error", async () => {
    for (const id of ["victim-task", "does-not-exist", "../users/x", ""]) {
      await expect(assertOwnedDoc("tasks", id, ME)).rejects.toBeInstanceOf(OrbitOwnershipError);
    }
  });
});

describe("Orbit mutations refuse documents owned by another user", () => {
  it("delete_diet_entry", async () => {
    await expect(delete_diet_entry({ userId: ME, entryId: "victim-meal" } as any)).rejects.toThrow(OrbitOwnershipError);
    expect(stores.meals.has("victim-meal")).toBe(true);
  });

  it("modify_diet_entry", async () => {
    await expect(
      modify_diet_entry({ userId: ME, entryId: "victim-meal", updates: { name: "Hacked" } } as any)
    ).rejects.toThrow(OrbitOwnershipError);
    expect(stores.meals.get("victim-meal").name).toBe("Lunch");
  });

  it("complete_workout_session", async () => {
    await expect(complete_workout_session({ userId: ME, sessionId: "victim-workout" } as any)).rejects.toThrow(
      OrbitOwnershipError
    );
    expect(stores.workouts.get("victim-workout").status).toBe("in-progress");
  });

  it("reschedule, complete and delete task", async () => {
    await expect(
      reschedule_task_entry({ userId: ME, taskId: "victim-task", scheduledTime: "10:00" } as any)
    ).rejects.toThrow(OrbitOwnershipError);
    await expect(complete_task_entry({ userId: ME, taskId: "victim-task" } as any)).rejects.toThrow(OrbitOwnershipError);
    await expect(delete_task_entry({ userId: ME, taskId: "victim-task" } as any)).rejects.toThrow(OrbitOwnershipError);
    expect(stores.tasks.get("victim-task")).toMatchObject({ status: "pending", title: "Secret" });
  });

  it("modify_plan_schedule cannot write to another user's task or create orphan docs", async () => {
    await expect(modify_plan_schedule({ userId: ME, planId: "victim-task", title: "x" } as any)).rejects.toThrow(
      OrbitOwnershipError
    );
    await expect(modify_plan_schedule({ userId: ME, planId: "ghost", title: "x" } as any)).rejects.toThrow(
      OrbitOwnershipError
    );
    expect(stores.tasks.has("ghost")).toBe(false);
  });
});

describe("own documents still work", () => {
  it("delete_diet_entry and complete_task_entry succeed for the owner", async () => {
    await delete_diet_entry({ userId: ME, entryId: "my-meal" } as any);
    expect(stores.meals.has("my-meal")).toBe(false);
    await complete_task_entry({ userId: ME, taskId: "my-task" } as any);
    expect(stores.tasks.get("my-task").status).toBe("completed");
  });

  it("modify_plan_schedule cannot reassign ownership through updates", async () => {
    await modify_plan_schedule({ userId: ME, planId: "my-task", updates: { userId: VICTIM, title: "New" } } as any);
    expect(stores.tasks.get("my-task")).toMatchObject({ userId: ME, title: "New" });
  });
});
