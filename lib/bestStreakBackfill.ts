// lib/bestStreakBackfill.ts
import { getAllMeals } from "@/lib/firestore";
import { longestRun } from "@/lib/bestStreak";

/** One-off per device: the best streak across every meal ever logged plus the given active days. */
export async function fullHistoryBest(userId: string, knownDates: string[]): Promise<number> {
  const meals = await getAllMeals(userId);
  return longestRun([...knownDates, ...meals.map((m) => m.date)]);
}
