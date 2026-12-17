import { describe, it, expect, vi, beforeEach } from "vitest";

const meals = new Map<string, any>();

function collection() {
  return {
    doc: (id: string) => ({
      get: async () => ({ id, exists: meals.has(id), data: () => meals.get(id) }),
      update: async (patch: any) => meals.set(id, { ...meals.get(id), ...patch }),
      delete: async () => meals.delete(id),
    }),
    where: (f: string, _o: string, v: any) => {
      const filters = [[f, v]];
      const q: any = {
        where: (f2: string, _o2: string, v2: any) => (filters.push([f2, v2]), q),
        get: async () => ({
          docs: Array.from(meals.entries())
            .filter(([, d]) => filters.every(([k, val]) => d[k] === val))
            .map(([id, d]) => ({ id, data: () => d })),
        }),
      };
      return q;
    },
    add: async (data: any) => {
      const id = `new-${meals.size}`;
      meals.set(id, data);
      return { id };
    },
  };
}

vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: { collection: () => collection() } }));

import { modify_diet_entry, upsert_diet_entry, OrbitOwnershipError } from "@/lib/orbit/mutationEngine";

const ME = "user-me";
const DAY = "2026-12-16";
const chapatiLunch = () => ({
  userId: ME, date: DAY, mealType: "lunch", createdAt: 2,
  name: "Lunch: 3 chapatis and one bowl of gajar halwa",
  macros: { calories: 560, proteinG: 13, carbsG: 90, fatG: 16 },
});

beforeEach(() => {
  meals.clear();
  meals.set("pulao", { userId: ME, date: DAY, mealType: "lunch", createdAt: 1, name: "Vegetable Pulao", macros: { calories: 350, proteinG: 8, carbsG: 56, fatG: 10 } });
});

describe("Orbit: moving a meal to another slot", () => {
  it("'log that in breakfast, not lunch' moves the latest meal instead of failing", async () => {
    meals.set("chapati", chapatiLunch());
    // The model names the destination slot; no breakfast exists yet.
    const res = await modify_diet_entry({ userId: ME, date: DAY, entryId: "breakfast", updates: { mealType: "breakfast" } as any });
    expect(res.mealId).toBe("chapati");
    expect(meals.get("chapati").mealType).toBe("breakfast");
    expect(meals.get("chapati").name).toBe("Breakfast: 3 chapatis and one bowl of gajar halwa");
    expect(meals.get("chapati").macros.calories).toBe(560);
    expect(meals.get("pulao").mealType).toBe("lunch");
  });

  it("finds a meal by its slot even when the slot is not in its name", async () => {
    await modify_diet_entry({ userId: ME, date: DAY, entryId: "lunch", updates: { mealType: "dinner" } as any });
    expect(meals.get("pulao").mealType).toBe("dinner");
    expect(meals.get("pulao").name).toBe("Vegetable Pulao");
  });

  it("ignores a slot that is not a real meal slot", async () => {
    await modify_diet_entry({ userId: ME, date: DAY, entryId: "latest", updates: { mealType: "brunch-ish", name: "Pulao bowl" } as any });
    expect(meals.get("pulao").mealType).toBe("lunch");
    expect(meals.get("pulao").name).toBe("Pulao bowl");
  });

  it("says so plainly when there is no meal that day", async () => {
    meals.clear();
    await expect(modify_diet_entry({ userId: ME, date: DAY, entryId: "breakfast", updates: { mealType: "breakfast" } as any }))
      .rejects.toThrow("No existing meal entry found to modify");
  });

  it("still refuses an id that is not this user's meal", async () => {
    meals.set("other", { userId: "someone-else", date: DAY, name: "Lunch" });
    await expect(modify_diet_entry({ userId: ME, date: DAY, entryId: "other", updates: { name: "x" } })).rejects.toThrow(OrbitOwnershipError);
  });
});

describe("Orbit: meals are never saved with 0 kcal", () => {
  it("placeholder zero macros from the model don't replace the estimate", async () => {
    const res = await upsert_diet_entry({
      userId: ME, date: DAY, mealType: "breakfast",
      items: [{ name: "3 chapatis" }, { name: "gajar halwa", portion: "1 bowl" }],
      macros: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 },
    });
    expect(res.isNew).toBe(true);
    expect(res.meal.macros.calories).toBeGreaterThan(300);
    expect(res.meal.macros.proteinG).toBeGreaterThan(0);
  });

  it("real macros from the model are still used", async () => {
    const res = await upsert_diet_entry({
      userId: ME, date: DAY, mealType: "dinner", items: [{ name: "Paneer wrap" }],
      macros: { calories: 420, proteinG: 22, carbsG: 40, fatG: 18 },
    });
    expect(res.meal.macros).toMatchObject({ calories: 420, proteinG: 22, carbsG: 40, fatG: 18 });
  });

  it("gajar halwa has its own estimate, not the generic one", async () => {
    const res = await upsert_diet_entry({ userId: ME, date: DAY, mealType: "snack", items: [{ name: "gajar halwa", portion: "1 bowl" }] });
    expect(res.meal.macros.calories).toBeGreaterThanOrEqual(250);
    expect(res.meal.macros.fatG).toBeGreaterThanOrEqual(10);
  });

  it("editing a meal with zero macros keeps the numbers it already had", async () => {
    await modify_diet_entry({ userId: ME, date: DAY, entryId: "pulao", updates: { name: "Veg Pulao", macros: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 } } });
    expect(meals.get("pulao").macros).toMatchObject({ calories: 350, proteinG: 8, carbsG: 56, fatG: 10 });
  });

  it("editing one macro keeps the others", async () => {
    await modify_diet_entry({ userId: ME, date: DAY, entryId: "pulao", updates: { macros: { calories: 0, proteinG: 12, carbsG: 0, fatG: 0 } } });
    expect(meals.get("pulao").macros).toMatchObject({ calories: 350, proteinG: 12, carbsG: 56, fatG: 10 });
  });

  it("a full new set of macros may include a real zero", async () => {
    await modify_diet_entry({ userId: ME, date: DAY, entryId: "pulao", updates: { macros: { calories: 220, proteinG: 38, carbsG: 0, fatG: 4 } } });
    expect(meals.get("pulao").macros).toMatchObject({ calories: 220, proteinG: 38, carbsG: 0, fatG: 4 });
  });
});
