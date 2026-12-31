import { plainMealName } from "@/components/diet/fuel/fuelPlan";
import { formatWater } from "@/lib/health/water";
import type { MemoryNote } from "@/lib/orbit/memory";
import { whenWords } from "@/lib/orbit/promises";
import { plural } from "@/lib/plural";
import { localDateString } from "@/lib/utils";
import { cardioDetail } from "@/lib/workouts/cardio";
import type { MealMacros } from "@/types";
import type { OrbitActionExecuted } from "@/types/orbit";

/** One thing Orbit changed, as shown under its reply. Built only from what the server says it saved. */
export interface GotCard {
  kind: "meal" | "workout" | "task" | "water" | "steps" | "note" | "memory" | "promise";
  title: string;
  detail: string;
  macros?: MealMacros;
  href: string;
  /** False when this one could not be saved. */
  ok: boolean;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const count = (v: unknown) => Math.round(Number(v) || 0).toLocaleString("en-IN");

/** "Today", "Yesterday", "Tomorrow" or "2 Jan". Empty when there is no date. */
function dayName(date: unknown, today: string): string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const [y, m, d] = today.split("-").map(Number);
  const near = [-1, 0, 1].findIndex((by) => localDateString(new Date(y, m - 1, d + by)) === date);
  if (near >= 0) return ["Yesterday", "Today", "Tomorrow"][near];
  const [yy, mm, dd] = date.split("-").map(Number);
  return new Date(yy, mm - 1, dd).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** "17:00" → "5:00 pm". */
function clock(time: unknown): string {
  const [, h, m] = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? "")) ?? [];
  return h ? new Date(2000, 0, 1, Number(h), Number(m)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
}

function setsLine(d: Record<string, any>): string {
  if (d.cardio) return cardioDetail(d.cardio).replace(" · ", ", ");
  const sets: any[] = Array.isArray(d.sets) ? d.sets : [];
  if (!sets.length) return "";
  const [first] = sets;
  if (first.durationSeconds) return `${plural(sets.length, "set")} of ${first.durationSeconds} seconds`;
  if (!sets.every((s) => s.reps === first.reps && s.weight === first.weight)) return plural(sets.length, "set");
  const load = Number(first.weight) > 0 ? ` at ${first.weight} ${first.unit === "lbs" ? "lbs" : "kg"}` : "";
  return `${plural(sets.length, "set")} of ${first.reps}${load}`;
}

const NOUN: Record<string, string> = { meals: "meal", workouts: "workout", tasks: "task" };
const KIND: Record<string, GotCard["kind"]> = { meals: "meal", workouts: "workout", tasks: "task" };
const HREF: Record<string, string> = { meals: "/dashboard/diet", workouts: "/dashboard/workout", tasks: "/dashboard/tasks" };

function cardsFor(a: OrbitActionExecuted, today: string): GotCard[] {
  const d: Record<string, any> = a.details ?? {};
  const base = { kind: KIND[a.domain] ?? ("note" as const), href: HREF[a.domain] ?? "/dashboard", ok: true };
  const one = (title: string, detail: string, more: Partial<GotCard> = {}): GotCard[] => [{ ...base, title, detail, ...more }];

  if (a.status !== "success") return one(`Your ${NOUN[a.domain] ?? "entry"} wasn’t saved`, "Ask me to try again", { ok: false });
  switch (a.type) {
    case "UPSERT_MEAL": {
      const day = dayName(d.date, today);
      const slot = typeof d.mealType === "string" && d.mealType ? cap(d.mealType) : "Meal";
      const where = day && day !== "Today" ? `${slot}, ${day.toLowerCase()}` : slot;
      return one(plainMealName(String(d.name ?? "")) || slot, d.isNew === false ? `Added to your ${where.toLowerCase()}` : where, { macros: d.macros });
    }
    case "MODIFY_MEAL": return one("Meal updated", "Your numbers have changed too");
    case "DELETE_MEAL": return one("Meal removed", "It no longer counts towards your day");
    case "START_WORKOUT": return one(d.routineTitle || "Workout", "Started");
    case "ADD_EXERCISE":
    case "UPDATE_WORKOUT":
    case "UPDATE_WORKOUT_SET": return one(d.exerciseName || "Exercise", setsLine(d) || "Saved to your workout");
    case "DELETE_EXERCISE": return one(d.exerciseName || "Exercise", "Removed from your workout");
    case "COMPLETE_WORKOUT": return one("Workout finished", "It counts towards your day");
    case "CREATE_TASK": {
      const when = [dayName(d.dueDate, today), clock(d.scheduledTime)].filter(Boolean).join(", ");
      return one(d.title || "Task", when || "Added to your tasks");
    }
    case "RESCHEDULE_TASK": return one(d.title || "Task", clock(d.scheduledTime) ? `Moved to ${clock(d.scheduledTime)}` : "Moved");
    case "COMPLETE_TASK": return one(d.title || "Task", "Done");
    case "DELETE_TASK": return one(d.title || "Task", "Removed");
    case "MODIFY_PLAN":
    case "MODIFY_TASK": return one("Task updated", "See it in Plan");
    case "LOG_RITUAL": {
      const cards: GotCard[] = [];
      const type = String(d.ritualType ?? "");
      if (type.includes("hydration")) {
        cards.push({ ...base, kind: "water", title: `${formatWater(Number(d.amountMl) || 0)} of water`, detail: `${formatWater(Number(d.currentTotalMl) || 0)} today` });
      }
      // Steps that come from a watch are not added to, so there is nothing to show as saved.
      if (type.includes("steps") && !d.stepsFromWatch && d.currentTotalSteps !== undefined) {
        cards.push({ ...base, kind: "steps", title: `${count(d.steps)} steps`, detail: `${count(d.currentTotalSteps)} today` });
      }
      if (type === "journal") cards.push({ ...base, title: "Note saved", detail: "Kept with your day" });
      return cards;
    }
    case "UPDATE_SPRINT_PROGRESS": return one("Progress saved", String(d.topic ?? ""));
    default: return [];
  }
}

/** One card for each thing Orbit now remembers, has let go, or will ask about later. They open the list in Settings. */
export function memoryCards(memory: Partial<MemoryNote> | null | undefined, today: string): GotCard[] {
  const card = (detail: string) => (title: string): GotCard => ({ kind: "memory", title, detail, href: "/dashboard/settings#orbit-memory", ok: true });
  return [...(memory?.remembered ?? []).map(card("I’ll remember this")), ...(memory?.forgotten ?? []).map(card("Forgotten")),
    ...(memory?.promised ?? []).map((p): GotCard => ({ ...card("I’ll ask how it went")(cap(`${p.text} ${whenWords(p, today)}`)), kind: "promise" }))];
}

export function gotCards(actions: OrbitActionExecuted | OrbitActionExecuted[] | null | undefined, today: string): GotCard[] {
  return (Array.isArray(actions) ? actions : actions ? [actions] : []).filter(Boolean).flatMap((a) => cardsFor(a, today));
}
