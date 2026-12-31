import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MEAL_IDEAS, fuelRows, logHeading, mealClock, mealIdeas, mealReward, mealSuggestions, plateDish, revealPace, revealSteps } from "@/components/diet/fuel/fuelPlan";
import { asksForGhee, exactScanFood, extraGheeGrams, setExtraGhee, stepAmount, summarizeComponents, UNKNOWN_MICROS, type ScanComponent } from "@/lib/nutrition/scan-review";
import type { MealEntry } from "@/types";

const DAY = "2026-12-31";
const at = (h: number, m = 0) => new Date(2026, 11, 31, h, m).getTime();
const meal = (over: Partial<MealEntry>): MealEntry => ({ id: "m", userId: "u", date: DAY, name: "Dal", macros: { calories: 400, proteinG: 20, carbsG: 50, fatG: 10 }, createdAt: at(13), ...over });

describe("meal ideas", () => {
  const PARTS: Record<string, [string, number][]> = {
    "Chicken tikka with rice": [["Chicken Breast", 150], ["Steamed Rice", 150]],
    "Tofu with 2 rotis": [["Grilled Tofu", 200], ["Plain Roti", 70]],
    "Palak paneer with 2 rotis": [["Palak Paneer", 180], ["Plain Roti", 70]],
    "Chole with 2 rotis": [["Chole", 200], ["Plain Roti", 70]],
    "2 boiled eggs with 2 rotis": [["Whole Egg", 100], ["Plain Roti", 70]],
    "Rajma chawal": [["Rajma Chawal", 350]],
    "Dal khichdi with curd": [["Dal Khichdi", 200], ["Curd", 100]],
  };
  it("every idea has a photo file and numbers that match the food list", async () => {
    const { INDIAN_FOOD_DATABASE } = await import("@/lib/ai/nutrition/database");
    const find = (n: string) => exactScanFood(n) ?? INDIAN_FOOD_DATABASE.find((f) => f.name.toLowerCase().includes(n.toLowerCase()))!;
    expect(MEAL_IDEAS.map((i) => i.name).sort()).toEqual(Object.keys(PARTS).sort());
    for (const idea of MEAL_IDEAS) {
      expect(existsSync(join(process.cwd(), "public", idea.photo)), idea.photo).toBe(true);
      const sum = (key: "calories" | "proteinG" | "carbsG" | "fatG") => PARTS[idea.name].reduce((n, [food, g]) => n + (find(food).per100g[key] * g) / 100, 0);
      expect(Math.abs(sum("calories") - idea.macros.calories), `${idea.name} kcal ${sum("calories")}`).toBeLessThanOrEqual(6);
      for (const k of ["proteinG", "carbsG", "fatG"] as const) expect(Math.abs(sum(k) - idea.macros[k]), `${idea.name} ${k} ${sum(k)}`).toBeLessThanOrEqual(1.5);
    }
  });
  it("never offers food the person does not eat or avoids", () => {
    const all = (p: Parameters<typeof mealIdeas>[0]) => mealIdeas(p).map((i) => i.name).join(" | ");
    expect(all({ diet: "vegetarian", caloriesLeft: null })).not.toMatch(/chicken|egg/i);
    expect(all({ diet: null, caloriesLeft: null })).not.toMatch(/chicken|egg/i);
    expect(all({ diet: "vegan", caloriesLeft: null })).not.toMatch(/chicken|egg|paneer|curd/i);
    expect(all({ diet: "non_vegetarian", caloriesLeft: null })).toMatch(/chicken/i);
    expect(all({ diet: "vegetarian", avoid: ["Lactose / Dairy"], caloriesLeft: null })).not.toMatch(/paneer|curd/i);
    expect(all({ diet: "anything", avoid: ["Gluten", "Soy"], caloriesLeft: null })).not.toMatch(/roti|tofu/i);
  });
  it("only offers what fits the calories left", () => {
    expect(mealIdeas({ diet: "anything", caloriesLeft: 300 }).every((i) => i.macros.calories <= 300)).toBe(true);
    expect(mealIdeas({ diet: "anything", caloriesLeft: 0 })).toEqual([]);
  });
});

describe("suggestions from past meals", () => {
  const past = (name: string, date: string, over: Partial<MealEntry> = {}) => meal({ id: name + date, name, date, mealType: "lunch", createdAt: new Date(`${date}T13:00:00`).getTime(), ...over });
  const p = (over: Partial<Parameters<typeof mealSuggestions>[0]>) => mealSuggestions({ history: [], today: [], date: DAY, slot: "lunch", diet: "anything", caloriesLeft: 900, proteinLeft: 50, ...over });
  const names = (list: ReturnType<typeof mealSuggestions>) => list.filter((s) => s.own).map((s) => s.name);

  it("puts the meals they repeat first, once each, with the latest numbers", () => {
    const list = p({ history: [
      past("Poha", "2026-12-20"),
      past("Lunch: Dal + Rice", "2026-12-10"), past("rice, dal", "2026-12-28", { macros: { calories: 450, proteinG: 18, carbsG: 70, fatG: 8 } }),
    ] });
    expect(names(list)).toEqual(["rice, dal", "Poha"]);
    expect(list[0]).toMatchObject({ macros: { calories: 450, proteinG: 18 }, why: "You’ve had this 2 times" });
    expect(list[1].why).toMatch(/^You had this on /);
    expect(list).toHaveLength(4);
  });
  it("prefers what they eat at this time of day", () => {
    const history = [past("Upma", "2026-12-29", { mealType: "breakfast" }), past("Thali", "2026-12-20")];
    expect(names(p({ history }))[0]).toBe("Thali");
    expect(names(p({ history, slot: "breakfast" }))[0]).toBe("Upma");
  });
  it("leaves out today's meals, old meals, ones without numbers and ones that do not fit", () => {
    const history = [
      past("Eaten today", "2026-12-20"), past("Long ago", "2026-09-01"), past("No numbers", "2026-12-20", { hasIncompleteNutrition: true }),
      past("Too big", "2026-12-20", { macros: { calories: 1500, proteinG: 60, carbsG: 100, fatG: 60 } }),
      past("Plain tea", "2026-12-20", { macros: { calories: 60, proteinG: 2, carbsG: 8, fatG: 2 } }),
      past("Logged today", DAY), past("Good one", "2026-12-20"),
    ];
    expect(names(p({ history, today: [meal({ name: "Lunch: Eaten today" })] }))).toEqual(["Good one"]);
    expect(names(p({ history, proteinLeft: null }))).toContain("Plain tea");
  });
  it("never offers a past meal they no longer eat or now avoid", () => {
    const history = [
      past("Chicken curry", "2026-12-20"), past("Paneer sabzi", "2026-12-20"), past("Fish fry", "2026-12-20"),
      past("My plate", "2026-12-20", { scanReview: { version: 1, micronutrients: {} as any, components: [{ name: "Egg bhurji" } as any] } }),
    ];
    expect(names(p({ history, diet: "vegetarian" }))).toEqual(["Paneer sabzi"]);
    expect(names(p({ history, diet: "vegan" }))).toEqual([]);
    expect(names(p({ history, avoid: ["Seafood", "Lactose / Dairy"] })).sort()).toEqual(["Chicken curry", "My plate"]);
  });
  it("shows the main dish of a plate, never a side", () => {
    expect(plateDish("Dal + Rice + Curd")).toBe("Dal and rice");
    expect(plateDish("Lunch: Paneer tikka, Curd")).toBe("Paneer tikka");
    expect(plateDish("Dal khichdi")).toBe("Dal khichdi");
  });
  it("fills a short log with ideas closest to what they eat, and says why", () => {
    const list = p({ history: [past("Rajma bowl", "2026-12-20")], proteinLeft: 50 });
    expect(list[1]).toMatchObject({ name: "Rajma chawal", own: false, why: "Because you eat rajma" });
    expect(p({ history: [] }).every((s) => !s.own && s.why === "Something new")).toBe(true);
    expect(p({ history: [] })).toHaveLength(4);
  });
});

describe("the day's meals", () => {
  it("names the meal to log by the time of day", () => {
    expect(logHeading({ isToday: true, hour: 13, meals: [] })).toBe("Log your lunch");
    expect(logHeading({ isToday: true, hour: 13, meals: [meal({ mealType: "lunch" })] })).toBe("Add another meal");
    expect(logHeading({ isToday: true, hour: 2, meals: [] })).toBe("Add a meal");
    expect(logHeading({ isToday: false, hour: 13, meals: [] })).toBe("Add a meal");
  });
  it("keeps a place for each main meal, but not for an empty snack", () => {
    const rows = fuelRows([meal({ id: "b", mealType: "lunch", createdAt: at(14) }), meal({ id: "a", mealType: "lunch", createdAt: at(13) })]);
    expect(rows.map((r) => [r.slot, r.meal?.id ?? null])).toEqual([["breakfast", null], ["lunch", "a"], ["lunch", "b"], ["dinner", null]]);
  });
  it("shows a clock time only when it fits the meal", () => {
    expect(mealClock(meal({ mealType: "lunch", createdAt: at(13, 5) }), DAY)).toMatch(/1:05/);
    expect(mealClock(meal({ mealType: "breakfast", createdAt: at(13, 5) }), DAY)).toBeNull();
    expect(mealClock(meal({ mealType: "lunch" }), "2026-12-30")).toBeNull();
  });
});

describe("the meal reward", () => {
  const b = meal({ id: "b", mealType: "breakfast" }), l = meal({ id: "l", mealType: "lunch" }), d = meal({ id: "d", mealType: "dinner" });
  it("counts main meals and does not count the new one twice", () => {
    const r = mealReward({ logged: [l], meals: [b, l], proteinGoal: 100 });
    expect(r).toMatchObject({ title: "Lunch is in", before: 1, after: 2, total: 3 });
    expect(r.note).toEqual({ strong: "Strong plate.", rest: "60 g of protein to go today." });
    expect(mealReward({ logged: [l], meals: [b], proteinGoal: 100 }).after).toBe(2);
  });
  it("says so when all three are in, and once when protein is reached", () => {
    expect(mealReward({ logged: [d], meals: [b, l, d], proteinGoal: 60 })).toMatchObject({ title: "All three meals in", note: { strong: "And that’s your protein goal." } });
    expect(mealReward({ logged: [d], meals: [b, l, d], proteinGoal: 30 }).note?.strong).toBe("");
  });
  it("stays quiet about protein without a goal of their own", () => {
    expect(mealReward({ logged: [l], meals: [l], proteinGoal: null }).note).toBeNull();
  });
});

describe("scan: − / + and extra ghee", () => {
  const row = (over: Partial<ScanComponent>): ScanComponent => ({ id: over.name!, name: "x", amount: "150", unit: "g", per100g: { calories: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3 }, micros: { ...UNKNOWN_MICROS }, source: "", confirmed: false, portionSource: "photo", ...over });
  const step = (amount: string, unit: string, by: 1 | -1) => stepAmount(row({ name: "Steamed Rice", amount, unit }), by)?.amount ?? null;
  it("steps in sensible amounts and never reaches zero", () => {
    expect([step("150", "g", 1), step("150", "g", -1), step("165", "g", 1), step("100", "g", -1), step("30", "g", 1)]).toEqual(["200", "100", "200", "90", "40"]);
    expect([step("2", "piece", 1), step("1", "piece", -1), step("1", "bowl", 1), step("0.5", "bowl", -1), step("10", "g", -1), step("", "g", 1)]).toEqual(["3", null, "1.5", null, null, null]);
  });
  it("asks only when the scan found no ghee or butter", () => {
    expect(asksForGhee([row({ name: "Dal" })])).toBe(true);
    expect(asksForGhee([row({ name: "Roti with Ghee" })])).toBe(false);
    expect(asksForGhee([])).toBe(false);
  });
  it("adds, changes and removes one ghee row", () => {
    const base = [row({ name: "Steamed Rice" })];
    const five = setExtraGhee(base, 5), fifteen = setExtraGhee(five, 15);
    expect(extraGheeGrams(five)).toBe(5);
    expect(summarizeComponents(five).totals.calories - summarizeComponents(base).totals.calories).toBe(45);
    expect(fifteen).toHaveLength(2);
    expect(asksForGhee(fifteen)).toBe(true);
    expect(setExtraGhee(fifteen, 0)).toEqual(base);
  });
});

describe("scan reveal: dishes pour into the ring", () => {
  const dish = (name: string, amount: string, kcal: number | null): ScanComponent => ({ id: name, name, amount, unit: "g", per100g: kcal === null ? null : { calories: kcal, proteinG: 5, carbsG: 20, fatG: 3 }, micros: { ...UNKNOWN_MICROS }, source: "", confirmed: false, portionSource: "photo" });
  it("goes smallest to biggest, ends on the plate's total and a full ring", () => {
    const rows = [dish("Rice", "200", 130), dish("Dal", "100", 110), dish("Mystery", "100", null)];
    const steps = revealSteps(rows);
    expect(steps.map((s) => s.name)).toEqual(["Dal", "Rice"]);
    expect(steps.at(-1)!.total).toBe(summarizeComponents(rows).totals.calories);
    const full = (i: number) => steps[i].arcs.carbs + steps[i].arcs.fat + steps[i].arcs.protein;
    expect(full(1)).toBeCloseTo(100);
    expect(full(0)).toBeCloseTo((110 / 370) * 100);
  });
  it("is skipped when nothing has numbers, and stays short for a full thali", () => {
    expect(revealSteps([dish("Mystery", "100", null)])).toEqual([]);
    expect(revealPace(1)).toBe(680);
    expect(revealPace(8) * 8).toBeLessThanOrEqual(2700);
  });
});

describe("phone Fuel wiring", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  it("the reward shows only for today on a phone; everything else keeps the message", () => {
    const page = read("components/diet/DietPage.tsx");
    expect(page).toContain('dateRef.current !== todayString() || !window.matchMedia("(max-width: 1023px)").matches');
    expect(page).toContain("<PhoneFuel");
    expect(page).toContain("healthSensitive ? shownGoals.proteinG : null");
  });
  it("an idea opens the form to check it, never logs by itself", () => {
    expect(read("components/diet/DietPage.tsx")).toContain("onIdea={(idea) => openMealIdea(idea.name");
  });
});
