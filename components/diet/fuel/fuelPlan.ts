import { MAIN_MEALS, mealsBySlot } from "@/components/dashboard/today/dayPlan";
import { dishBreakdown } from "@/lib/nutrition/dish-breakdown";
import type { ScanComponent } from "@/lib/nutrition/scan-review";
import { MEAL_SLOTS, shortDayLabel, slotForHour, slotOfMeal, type MealSlot } from "@/lib/nutrition/fuel-ui";
import { localDateString } from "@/lib/utils";
import type { MealEntry, MealMacros, UserProfileDocument } from "@/types";

/** Small, React-free rules behind the phone Fuel screen, kept here so they can be unit-tested. */

type Diet = UserProfileDocument["baseline"]["dietaryPattern"];

export interface MealIdea {
  name: string;
  photo: string;
  macros: MealMacros;
  /** The strictest way of eating this suits. */
  diet: "vegan" | "vegetarian" | "eggetarian" | "non_vegetarian";
  /** Matches the choices people pick from in the first setup. */
  contains: ("Lactose / Dairy" | "Gluten" | "Soy")[];
}

/** Rough numbers added up from the app's own food list (a test checks them). */
export const MEAL_IDEAS: MealIdea[] = [
  // 150 g grilled chicken, 150 g cooked rice
  { name: "Chicken tikka with rice", photo: "/dishes/chicken-tikka.webp", macros: { calories: 443, proteinG: 51, carbsG: 43, fatG: 6 }, diet: "non_vegetarian", contains: ["Lactose / Dairy"] },
  // 1 katori (180 g) palak paneer, 2 rotis
  { name: "Palak paneer with 2 rotis", photo: "/dishes/palak-paneer.webp", macros: { calories: 487, proteinG: 22, carbsG: 52, fatG: 22 }, diet: "vegetarian", contains: ["Lactose / Dairy", "Gluten"] },
  // 1 katori (200 g) chole, 2 rotis
  { name: "Chole with 2 rotis", photo: "/dishes/chole-masala.webp", macros: { calories: 438, proteinG: 19, carbsG: 77, fatG: 7 }, diet: "vegan", contains: ["Gluten"] },
  // 2 eggs, 2 rotis
  { name: "2 boiled eggs with 2 rotis", photo: "/dishes/boiled-egg.webp", macros: { calories: 356, proteinG: 19, carbsG: 43, fatG: 12 }, diet: "eggetarian", contains: ["Gluten"] },
  // 1 plate (350 g)
  { name: "Rajma chawal", photo: "/dishes/rajma-masala.webp", macros: { calories: 403, proteinG: 16, carbsG: 79, fatG: 4 }, diet: "vegan", contains: [] },
  // 1 katori (200 g) khichdi, 100 g curd
  { name: "Dal khichdi with curd", photo: "/dishes/dal-khichdi.webp", macros: { calories: 270, proteinG: 10, carbsG: 41, fatG: 7 }, diet: "vegetarian", contains: ["Lactose / Dairy"] },
  // 200 g tofu, 2 rotis
  { name: "Tofu with 2 rotis", photo: "/dishes/tofu.webp", macros: { calories: 408, proteinG: 26, carbsG: 47, fatG: 13 }, diet: "vegan", contains: ["Soy", "Gluten"] },
];

/** One card in Orbit's offer: a meal of theirs, or one of the ideas above. */
export interface MealSuggestion {
  name: string;
  /** Only for the ideas above; their own meals find a photo by `photoName`. */
  photo?: string;
  photoName: string;
  macros: MealMacros;
  /** Why it is here, in a few words. */
  why: string;
  own: boolean;
}

const EATS: Record<string, MealIdea["diet"][]> = {
  vegan: ["vegan"],
  vegetarian: ["vegan", "vegetarian"],
  eggetarian: ["vegan", "vegetarian", "eggetarian"],
  non_vegetarian: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
  anything: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
};

/** Ideas this person can eat and that fit the calories left. No answer about food is read as vegetarian. */
export function mealIdeas(p: { diet?: Diet; avoid?: string[]; caloriesLeft: number | null }): MealIdea[] {
  const eats = EATS[p.diet ?? "vegetarian"] ?? EATS.vegetarian;
  return MEAL_IDEAS
    .filter((i) => eats.includes(i.diet) && !i.contains.some((c) => p.avoid?.includes(c)))
    .filter((i) => p.caloriesLeft === null || i.macros.calories <= p.caloriesLeft);
}

const LOOK_BACK_DAYS = 60;
const MEAT = /\b(chicken|mutton|lamb|keema|beef|pork|bacon|ham|fish|prawns?|shrimp|tuna|salmon|crab|meat)\b/i;
const EGG = /\b(eggs?|omelette?s?|anda)\b/i;
const DAIRY = /\b(paneer|curd|dahi|raita|lassi|milk|cheese|ghee|butter|yogh?urt|kheer|whey|chaas)\b/i;
/** Matches the choices people pick from in the first setup. */
const AVOIDED: Record<string, RegExp> = {
  "Lactose / Dairy": DAIRY,
  Gluten: /\b(rotis?|chapatis?|phulkas?|naans?|parathas?|puris?|bread|toast|sandwich|burger|pizza|pasta|noodles|maggi|wheat|suji|rava|upma|samosas?|oats)\b/i,
  Nuts: /\b(nuts?|peanuts?|almonds?|cashews?|walnuts?|pistachios?|badam|kaju)\b/i,
  Soy: /\b(soya?|tofu)\b/i,
  Seafood: /\b(fish|prawns?|shrimp|tuna|salmon|crab)\b/i,
};
/** A meal logged before they changed how they eat, or what they avoid, is not offered again. */
function stillEats(meal: MealEntry, diet?: Diet, avoid: string[] = []): boolean {
  const text = [meal.name, ...(meal.scanReview?.components ?? []).map((c) => c.name)].join(" ");
  const never = [
    ...(diet === "vegan" ? [MEAT, EGG, DAIRY] : diet === "vegetarian" ? [MEAT, EGG] : diet === "eggetarian" ? [MEAT] : []),
    ...avoid.flatMap((a) => AVOIDED[a] ?? []),
  ];
  return !never.some((food) => food.test(text));
}

export const plainMealName = (name: string) => name.replace(/^(breakfast|lunch|dinner|snack):\s*/i, "").trim();
const dishesIn = (name: string) => plainMealName(name).split(/\s*(?:\+|,|&|\band\b)\s*/i).filter(Boolean);
/** "Dal + Rice" and "rice, dal" are the same meal. */
const mealKey = (name: string) => dishesIn(name).map((d) => d.toLowerCase()).sort().join("+");
/** The dish a plate's photo should show: the first one named, never a side such as the curd. */
export function plateDish(name: string): string {
  const dishes = dishesIn(name);
  const has = (food: RegExp) => dishes.some((d) => food.test(d));
  return dishes.length > 1 && has(/\bdal\b/i) && has(/\b(rice|chawal)\b/i) ? "Dal and rice" : dishes[0] ?? name;
}
const COMMON = new Set(["with", "rotis", "rice", "boiled", "dal"]);
const mainWords = (name: string) => name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !COMMON.has(w));

/**
 * What Orbit offers, built from what they have logged in the last two months: meals they repeat,
 * at this time of day, that help with the protein left and fit the calories left. When their log
 * is short, the ideas closest to the foods they do eat fill the row.
 */
export function mealSuggestions(p: {
  history: MealEntry[]; today: MealEntry[]; date: string; slot: MealSlot;
  diet?: Diet; avoid?: string[]; caloriesLeft: number | null; proteinLeft: number | null;
}): MealSuggestion[] {
  const [y, m, d] = p.date.split("-").map(Number);
  const since = localDateString(new Date(y, m - 1, d - LOOK_BACK_DAYS));
  const eaten = new Set(p.today.map((meal) => mealKey(meal.name)));
  const past = p.history.filter((meal) => meal.date < p.date && meal.date >= since && plainMealName(meal.name));

  const groups = new Map<string, { last: MealEntry; days: Set<string>; here: number; all: number }>();
  for (const meal of past) {
    if (!(Number(meal.macros?.calories) > 0) || meal.hasIncompleteNutrition || meal.nutritionStatus === "unresolved") continue;
    const key = mealKey(meal.name);
    const g = groups.get(key) ?? { last: meal, days: new Set<string>(), here: 0, all: 0 };
    if (meal.date > g.last.date || (meal.date === g.last.date && meal.createdAt > g.last.createdAt)) g.last = meal;
    g.days.add(meal.date);
    g.all += 1;
    if (slotOfMeal(meal) === p.slot) g.here += 1;
    groups.set(key, g);
  }

  const wantsProtein = p.proteinLeft ?? 0;
  const own = Array.from(groups, ([key, g]) => ({ key, ...g }))
    .filter(({ key, last }) => !eaten.has(key) && stillEats(last, p.diet, p.avoid)
      && (p.caloriesLeft === null || last.macros.calories <= p.caloriesLeft)
      && (wantsProtein <= 0 || last.macros.proteinG >= Math.min(10, wantsProtein)))
    .map((g) => ({
      ...g,
      score: Math.min(g.days.size, 5) + 3 * (g.here / g.all) + (wantsProtein > 0 ? 3 * Math.min(1, g.last.macros.proteinG / wantsProtein) : 0),
    }))
    .sort((a, b) => b.score - a.score || b.last.date.localeCompare(a.last.date) || a.key.localeCompare(b.key))
    .slice(0, 5)
    .map(({ last, days }): MealSuggestion => ({
      name: plainMealName(last.name),
      photoName: plateDish(last.name),
      macros: { calories: last.macros.calories, proteinG: last.macros.proteinG, carbsG: last.macros.carbsG, fatG: last.macros.fatG },
      why: days.size > 1 ? `You’ve had this ${days.size} times` : `You had this on ${shortDayLabel(last.date)}`,
      own: true,
    }));

  const names = past.map((meal) => meal.name.toLowerCase());
  const known = new Set([...Array.from(eaten), ...own.map((s) => mealKey(s.name))]);
  const ideas = mealIdeas(p)
    .filter((i) => !known.has(mealKey(i.name)))
    .map((idea) => {
      const word = mainWords(idea.name).map((w) => ({ w, n: names.filter((n) => n.includes(w)).length })).sort((a, b) => b.n - a.n)[0];
      return { idea, like: word?.n ? word : null };
    })
    .sort((a, b) => (b.like?.n ?? 0) - (a.like?.n ?? 0))
    .slice(0, Math.max(0, 4 - own.length))
    .map(({ idea, like }): MealSuggestion => ({ name: idea.name, photoName: idea.name, photo: idea.photo, macros: idea.macros, why: like ? `Because you eat ${like.w}` : "Something new", own: false }));
  return [...own, ...ideas];
}

const label = (slot: MealSlot) => MEAL_SLOTS.find((s) => s.id === slot)!.label;

/** The line above the scan button. */
export function logHeading(p: { isToday: boolean; hour: number; meals: MealEntry[] }): string {
  if (!p.isToday || p.hour < 5) return "Add a meal";
  const now = slotForHour(p.hour);
  if (now === "snack") return "Add a snack";
  return mealsBySlot(p.meals)[now].length ? "Add another meal" : `Log your ${now}`;
}

export type FuelRow = { slot: MealSlot; label: string; meal: MealEntry } | { slot: MealSlot; label: string; meal: null };

/** The day's meals in order. A main meal with nothing in it keeps its place; an empty snack does not. */
export function fuelRows(meals: MealEntry[]): FuelRow[] {
  const by = mealsBySlot(meals);
  return MEAL_SLOTS.flatMap(({ id, label }): FuelRow[] => {
    if (by[id].length) return [...by[id]].sort((a, b) => a.createdAt - b.createdAt).map((meal) => ({ slot: id, label, meal }));
    return id === "snack" ? [] : [{ slot: id, label, meal: null }];
  });
}

/** The clock time to show beside a meal, or null when it was typed in at another time than it was eaten. */
export function mealClock(meal: MealEntry, date: string): string | null {
  const at = new Date(meal.createdAt);
  if (Number.isNaN(at.getTime()) || localDateString(at) !== date || slotForHour(at.getHours()) !== slotOfMeal(meal)) return null;
  return at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

/** What the "Lunch is in" screen says about the meals just logged. `meals` is the whole day, the new ones included. */
export function mealReward(p: { logged: MealEntry[]; meals: MealEntry[]; proteinGoal: number | null }) {
  const ids = new Set(p.logged.map((m) => m.id));
  const all = [...p.meals.filter((m) => !ids.has(m.id)), ...p.logged];
  const main = (list: MealEntry[]) => { const by = mealsBySlot(list); return MAIN_MEALS.filter((s) => by[s].length).length; };
  const sum = (list: MealEntry[], key: keyof MealMacros) => list.reduce((n, m) => n + (Number(m.macros?.[key]) || 0), 0);
  const before = main(all.filter((m) => !ids.has(m.id)));
  const after = main(all);
  const total = MAIN_MEALS.length;
  const macros = {
    calories: Math.round(sum(p.logged, "calories")), proteinG: Math.round(sum(p.logged, "proteinG")),
    carbsG: Math.round(sum(p.logged, "carbsG")), fatG: Math.round(sum(p.logged, "fatG")),
  };
  const title = after === total && before < total ? "All three meals in" : `${label(slotOfMeal(p.logged[0]))} is in`;

  const goal = p.proteinGoal ?? 0;
  const protein = sum(all, "proteinG");
  let note: { strong: string; rest: string } | null = null;
  if (goal > 0) {
    const left = Math.round(goal - protein);
    if (left > 0) note = { strong: macros.proteinG >= 20 ? "Strong plate." : "", rest: `${left} g of protein to go today.` };
    else if (protein - sum(p.logged, "proteinG") < goal) note = { strong: "And that’s your protein goal.", rest: "Nice work." };
    else note = { strong: "", rest: "Your protein goal is already done." };
  }
  return { title, before, after, total, macros, note };
}

export interface RevealStep {
  name: string;
  kcal: number;
  /** Calories so far, this dish included. */
  total: number;
  /** How much of the ring (0 to 100) each macro fills so far. */
  arcs: { carbs: number; fat: number; protein: number };
}

/** The dishes a scan found, smallest first, so the ring ends on the biggest one. Dishes without numbers are left for the list. */
export function revealSteps(rows: ScanComponent[]): RevealStep[] {
  const dishes = dishBreakdown(rows).filter((d) => d.calories > 0).reverse();
  const all = dishes.reduce((n, d) => n + d.calories, 0);
  let total = 0, carbs = 0, fat = 0, protein = 0;
  return dishes.map((d) => {
    total += d.calories; carbs += d.carbsG * 4; fat += d.fatG * 9; protein += d.proteinG * 4;
    const scale = (total / all) * 100 / (carbs + fat + protein || 1);
    return { name: d.name, kcal: d.calories, total, arcs: { carbs: carbs * scale, fat: fat * scale, protein: protein * scale } };
  });
}

/** Milliseconds for each dish: unhurried for a few, quicker for a full thali. */
export const revealPace = (dishes: number) => Math.round(Math.min(680, Math.max(280, 2600 / Math.max(1, dishes))));
