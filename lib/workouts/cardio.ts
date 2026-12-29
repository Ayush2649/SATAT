import type { CardioActivity, CardioLog } from "@/types";

/** Effort per activity (MET), for the calorie estimate. */
export const CARDIO_MET: Record<CardioActivity, number> = {
  walking: 3.5, running: 9.8, cycling: 7.5, hiking: 5.3,
  mountain_climbing: 8.0, swimming: 7.0, jump_rope: 11.8,
  elliptical: 5.0, stair_climbing: 9.0, rowing: 7.0,
};

export function estimateCardioCalories(activity: string, minutes: number, weightKg: number): number {
  return Math.round((CARDIO_MET[activity as CardioActivity] ?? 5) * weightKg * ((minutes || 0) / 60));
}

/** Strength moves whose names sound like cardio: "walking lunges", "bicycle crunches", "farmer's walk". */
const NOT_CARDIO = /\b(lunges?|crunch(es)?|squats?|press|curls?|planks?|barbell|dumbbell|kettlebell|farmer'?s?|steps?)\b/i;

const ACTIVITY_NAMES: [CardioActivity, RegExp][] = [
  ["walking", /\b(walk|walks|walking|walked|stroll)\b/i],
  ["running", /\b(run|runs|running|ran|jog|jogs|jogging|jogged|sprints?|sprinting|treadmill|marathon)\b/i],
  ["cycling", /\b(cycle|cycling|cycled|bike|biking|bicycle|bicycling|spinning)\b/i],
  ["swimming", /\b(swim|swims|swimming|swam)\b/i],
  ["rowing", /\b(rowing|rowed|rower)\b/i],
  ["hiking", /\b(hike|hikes|hiking|hiked|trek|trekking)\b/i],
  ["jump_rope", /\b(jump(ing)?\s*rope|skipping|skip\s*rope)\b/i],
  ["elliptical", /\b(elliptical|cross\s*trainer)\b/i],
  ["stair_climbing", /\b(stairs?|stair\s*climb(ing|er)?|stairmaster)\b/i],
  ["mountain_climbing", /\bmountain\s+climbing\b/i],
];

/** The kind of cardio an exercise name means, or undefined when it is not cardio. */
export function cardioActivity(name: string): CardioActivity | undefined {
  if (!name || NOT_CARDIO.test(name)) return undefined;
  return ACTIVITY_NAMES.find(([, pattern]) => pattern.test(name))?.[0];
}

const asNumber = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const within = (n: number | undefined, max: number) => (n !== undefined && n > 0 && n <= max ? n : undefined);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Minutes from 30, "30 min" or "1 hour 10 min". Undefined when no time was given. */
export function readMinutes(value: unknown): number | undefined {
  const plain = asNumber(value);
  if (plain !== undefined) return within(plain, 1440);
  if (typeof value !== "string") return undefined;
  const add = (unit: string) => Number(value.match(new RegExp(`(\\d+(?:\\.\\d+)?)[\\s-]*(?:${unit})\\b`, "i"))?.[1] ?? 0);
  return within(add("hours?|hrs?|h") * 60 + add("minutes?|mins?") + add("seconds?|secs?") / 60, 1440);
}

/** Kilometres from 5, "5 km", "5k", "400 m" or "2 miles". Undefined when no distance was given. */
export function readDistanceKm(value: unknown, unit = "km"): number | undefined {
  let amount = asNumber(value);
  let named = unit.trim().toLowerCase();
  if (amount === undefined && typeof value === "string") {
    const m = value.match(/(\d+(?:\.\d+)?)[\s-]*(kms?|kilomet(?:er|re)s?|k(?!\s*steps)|miles?|mi|met(?:er|re)s?|m)\b/i);
    if (!m) return undefined;
    amount = Number(m[1]);
    named = m[2].toLowerCase();
  }
  if (amount === undefined) return undefined;
  const km = named.startsWith("mi") ? amount * 1.60934 : /^m(et|$)/.test(named) ? amount / 1000 : amount;
  return within(round2(km), 1000);
}

/** "28 min · 5 km". A cardio entry with no known time (0 minutes) shows only its distance. */
export function cardioDetail(c: Pick<CardioLog, "durationMinutes" | "distanceKm">, distanceUnit = "km"): string {
  return [c.durationMinutes > 0 && `${c.durationMinutes} min`, c.distanceKm && `${c.distanceKm} ${distanceUnit}`].filter(Boolean).join(" · ");
}
