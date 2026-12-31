import { MAIN_MEALS, mealsBySlot } from "@/components/dashboard/today/dayPlan";
import { mealSuggestions } from "@/components/diet/fuel/fuelPlan";
import { slotForHour } from "@/lib/nutrition/fuel-ui";
import { plural } from "@/lib/plural";
import { localDateString } from "@/lib/utils";
import type { MacroGoals, MealEntry, Task, WorkoutSession } from "@/types";

/** What Orbit's start screen says, worked out from the person's own log. A part that could not be read is undefined. */
export interface OrbitDay {
  meals?: MealEntry[];
  sessions?: WorkoutSession[];
  tasks?: Task[];
  goals?: MacroGoals | null;
}

export interface OrbitIdea {
  key: "log" | "plan" | "ask";
  title: string;
  prompt: string;
}

const protein = (meals: MealEntry[]) => Math.round(meals.reduce((sum, m) => sum + (Number(m.macros?.proteinG) || 0), 0));
const openTasks = (tasks: Task[], today: string) => tasks.filter((t) => t.status !== "completed" && (!t.dueDate || t.dueDate <= today)).length;

/** "41 g protein in, workout done, 3 tasks left." Null when nothing could be read. */
export function dayStatus(day: OrbitDay, today: string): string | null {
  const eaten = day.meals?.filter((m) => m.date === today);
  const moved = day.sessions?.some((s) => s.date === today);
  const left = day.tasks && openTasks(day.tasks, today);
  const doneToday = day.tasks?.some((t) => t.completedAt && localDateString(new Date(t.completedAt)) === today);
  const parts = [
    eaten && (eaten.length ? `${protein(eaten)} g protein in` : "no meals yet"),
    moved === undefined ? undefined : moved ? "workout done" : "no workout yet",
    left === undefined ? undefined : left > 0 ? `${plural(left, "task")} left` : doneToday ? "every task done" : undefined,
  ].filter(Boolean) as string[];
  if (!parts.length) return null;
  const line = parts.join(", ");
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}.`;
}

/** Longer meal names would wrap the example over three lines. */
const MAX_MEAL_CHARS = 38;

/** A meal they repeat at this time of day, said the way a person would say it. */
function usualMeal(meals: MealEntry[], today: string, hour: number): string | null {
  const own = mealSuggestions({
    history: meals, today: [], date: today, slot: slotForHour(hour), caloriesLeft: null, proteinLeft: null,
  }).find((s) => s.own && s.name.length <= MAX_MEAL_CHARS);
  if (!own) return null;
  const dishes = own.name.toLowerCase().split(/\s*[+,&]\s*/).filter(Boolean);
  return dishes.length > 1 ? `${dishes.slice(0, -1).join(", ")} and ${dishes[dishes.length - 1]}` : dishes[0];
}

/** Three things to say to Orbit, using the person's own numbers where they are known. */
export function orbitIdeas(day: OrbitDay, today: string, hour: number): OrbitIdea[] {
  const slot = slotForHour(hour);
  const eaten = day.meals?.filter((m) => m.date === today) ?? [];
  const usual = day.meals ? usualMeal(day.meals, today, hour) : null;
  const left = day.tasks ? openTasks(day.tasks, today) : 0;
  const trained = day.sessions?.some((s) => s.date === today);

  const by = mealsBySlot(eaten);
  const order = ["breakfast", "lunch", "snack", "dinner"];
  const meal = MAIN_MEALS.find((s) => order.indexOf(s) >= order.indexOf(slot) && by[s].length === 0);
  const goal = Number(day.goals?.proteinG) || 0;
  const proteinLeft = day.meals && goal > 0 ? goal - protein(eaten) : 0;

  return [
    { key: "log", title: "Log it all at once", prompt: `${usual ?? "2 rotis, dal and curd"} for ${slot === "snack" ? "a snack" : slot}, and 2 glasses of water`.replace(/^./, (c) => c.toUpperCase()) },
    {
      key: "plan", title: "Plan with me",
      prompt: left > 1 ? `Which of my ${left} tasks should I do first?` : trained === false ? "What should I train today?" : "Help me plan tomorrow",
    },
    {
      key: "ask", title: "Ask about you",
      prompt: !meal ? "How is my week going so far?" : `What should I eat for ${meal}?${proteinLeft >= 10 ? ` I have ${Math.round(proteinLeft)} g of protein left.` : ""}`,
    },
  ];
}
