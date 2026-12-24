// lib/workouts/progress.ts
/**
 * Exercise-by-exercise progress: what you lifted the last time you did this
 * exercise against what you lifted now, how much that is up or down, and a
 * target for next time. Pure arithmetic on the logged sets, so the numbers in
 * a review are never a guess.
 */

import { isTimedExercise, setSeconds } from "@/lib/workouts/sets";

interface SetLike { reps?: number | string; weight?: number | string; unit?: string; completed?: boolean; durationSeconds?: number }
interface ExerciseLike { name?: string; type?: string; sets?: SetLike[] }
interface SessionLike { id?: string; date?: string; createdAt?: number; exercises?: ExerciseLike[]; movements?: ExerciseLike[] }

/** For a hold, `timed` is true and `reps` is the seconds it was held. */
export interface TopSet { weight: number; reps: number; unit: string; timed?: boolean }
export interface ExerciseSnapshot { top: TopSet; sets: number; volumeKg: number }
export type Trend = "up" | "same" | "down" | "new";

export interface ExerciseProgress {
  name: string;
  current: ExerciseSnapshot;
  /** The last earlier session that had this exercise. Null the first time it is logged. */
  previous: (ExerciseSnapshot & { date: string }) | null;
  trend: Trend;
  /** Change in estimated one-rep max (reps alone for bodyweight work, seconds for holds), in percent. */
  strengthPct: number | null;
  /** Change in total weight moved, in percent. Null for bodyweight work and holds. */
  volumePct: number | null;
  /** "Last Monday you did 100 kg × 12 reps; today 100 kg × 15 reps. That's 3 more reps at the same weight, up 8%." */
  line: string;
  /** "Next target: 102.5 kg × 8–10 reps." */
  next: string;
}

const LB_TO_KG = 0.45359237;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const isBodyweight = (s: { weight: number; unit: string }) => s.unit === "bodyweight" || s.weight === 0;
const toKg = (s: { weight: number; unit: string }) => (isBodyweight(s) ? 0 : /^lb/i.test(s.unit) ? s.weight * LB_TO_KG : s.weight);
const trim = (n: number) => String(Math.round(n * 100) / 100);
const pct = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);
const reps = (n: number) => `${n} rep${n === 1 ? "" : "s"}`;
const seconds = (n: number) => `${n} second${n === 1 ? "" : "s"}`;

export const progressKey = (name: string | undefined): string => (name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function formatTopSet(top: TopSet): string {
  if (top.timed) return isBodyweight(top) ? seconds(top.reps) : `${trim(top.weight)} ${top.unit} × ${seconds(top.reps)}`;
  return isBodyweight(top) ? `bodyweight × ${reps(top.reps)}` : `${trim(top.weight)} ${top.unit} × ${reps(top.reps)}`;
}

/** Epley estimate of the most you could lift once. */
const estimatedMaxKg = (top: TopSet) => toKg(top) * (1 + top.reps / 30);

function snapshot(exercise: ExerciseLike): ExerciseSnapshot | null {
  const timed = isTimedExercise(exercise);
  const done = (exercise.sets ?? [])
    .filter(s => s && s.completed !== false)
    .map(s => ({ weight: s.unit === "bodyweight" ? 0 : num(s.weight), reps: timed ? setSeconds(s) : Math.round(num(s.reps)), unit: s.unit || "kg", ...(timed ? { timed } : {}) }))
    .filter(s => s.reps > 0);
  if (done.length === 0) return null;
  // Top set: the heaviest, and among equally heavy sets the one with most reps.
  const top = done.reduce((best, s) => (toKg(s) > toKg(best) || (toKg(s) === toKg(best) && s.reps > best.reps) ? s : best));
  return { top, sets: done.length, volumeKg: timed ? 0 : Math.round(done.reduce((sum, s) => sum + toKg(s) * s.reps, 0)) };
}

const exercisesOf = (s: SessionLike): ExerciseLike[] => (s.exercises && s.exercises.length > 0 ? s.exercises : s.movements ?? []);
const dayNumber = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };

/** "yesterday", "last Monday", "on 2 Nov (44 days ago)". */
export function whenLabel(date: string, today: string): string {
  const back = dayNumber(today) - dayNumber(date);
  if (!Number.isFinite(back)) return "last time";
  if (back <= 0) return "earlier today";
  if (back === 1) return "yesterday";
  const [, m, d] = date.split("-").map(Number);
  if (back <= 7) return `last ${WEEKDAYS[new Date(dayNumber(date) * 86_400_000).getUTCDay()]}`;
  return `on ${d} ${MONTHS[m - 1]} (${back} days ago)`;
}

/** What to aim for after `top`: "62.5 kg × 8–10 reps", "9 reps", "35 seconds". */
function goalAfter(top: TopSet): string {
  if (top.timed) return formatTopSet({ ...top, reps: top.reps + (top.reps >= 60 ? 10 : 5) });
  if (isBodyweight(top)) return reps(top.reps + (top.reps >= 15 ? 2 : 1));
  const step = /^lb/i.test(top.unit) ? 5 : 2.5;
  // Double progression: add reps up to 12, then add weight and build the reps back up.
  return top.reps >= 12
    ? `${trim(top.weight + step)} ${top.unit} × 8–10 reps`
    : `${trim(top.weight)} ${top.unit} × ${reps(top.reps + 1)}`;
}

function nextTarget(top: TopSet): string {
  const orWeight = !top.timed && isBodyweight(top) ? `, or add weight once ${reps(Math.max(top.reps, 15))} feels easy` : "";
  return `Next target: ${goalAfter(top)}${orWeight}.`;
}

/** Today's target, from the sets done last time. The same one that workout's summary gave. */
export function goalFor(last: ExerciseLike): string | null {
  const snap = snapshot(last);
  return snap ? goalAfter(snap.top) : null;
}

function verdict(now: ExerciseSnapshot, before: ExerciseSnapshot, strengthPct: number | null, volumePct: number | null): string {
  const a = before.top, b = now.top;
  const amount = b.timed ? seconds : reps;
  const repDiff = b.reps - a.reps;
  const strength = strengthPct === null || Math.abs(strengthPct) < 0.5 ? "" : strengthPct > 0 ? `, up ${trim(strengthPct)}%` : `, down ${trim(Math.abs(strengthPct))}%`;
  let text: string;
  if (Math.abs(toKg(b) - toKg(a)) < 0.01) {
    const where = isBodyweight(b) ? "" : " at the same weight";
    text = repDiff === 0 ? "Same top set as last time"
      : repDiff > 0 ? `That's ${amount(repDiff).replace(/^(\d+) /, "$1 more ")}${where}${strength}`
      : `That's ${amount(-repDiff).replace(/^(\d+) /, "$1 fewer ")}${where}${strength}`;
  } else {
    const heavier = toKg(b) > toKg(a);
    const diff = b.unit === a.unit ? `${trim(Math.abs(b.weight - a.weight))} ${b.unit}` : `${trim(Math.abs(toKg(b) - toKg(a)))} kg`;
    const repPart = repDiff === 0 ? (b.timed ? "for the same time" : "for the same reps") : repDiff > 0 ? `and ${amount(repDiff).replace(/^(\d+) /, "$1 more ")}` : `for ${amount(-repDiff).replace(/^(\d+) /, "$1 fewer ")}`;
    text = `That's ${diff} ${heavier ? "heavier" : "lighter"} ${repPart}${b.timed ? "" : strength ? `${strength.replace(/(\S+)$/, "about $1")} in strength` : ", about the same strength"}`;
  }
  if (volumePct !== null && Math.abs(volumePct) >= 1) {
    text += `. Total lifted ${volumePct > 0 ? "up" : "down"} ${trim(Math.abs(volumePct))}% (${before.volumeKg.toLocaleString("en-IN")} → ${now.volumeKg.toLocaleString("en-IN")} kg)`;
  }
  return `${text}.`;
}

/**
 * Compares each exercise in a session with the last earlier session that had it.
 * `history` may include the session itself; it is skipped by id and by not being earlier.
 */
export function compareWithLastTime(
  session: SessionLike,
  history: SessionLike[],
  today: string,
): ExerciseProgress[] {
  const date = session.date ?? today;
  const stamp = session.createdAt ?? Number.MAX_SAFE_INTEGER;
  const earlier = history
    .filter(s => s && s.date && s.id !== session.id && (s.date < date || (s.date === date && (s.createdAt ?? 0) < stamp)))
    .sort((a, b) => b.date!.localeCompare(a.date!) || (b.createdAt ?? 0) - (a.createdAt ?? 0));
  const nowWord = date === today ? "today" : "this time";

  const out: ExerciseProgress[] = [];
  const seen = new Set<string>();
  for (const exercise of exercisesOf(session)) {
    const key = progressKey(exercise.name);
    const current = snapshot(exercise);
    if (!key || !current || seen.has(key)) continue;
    seen.add(key);
    const name = exercise.name!.trim();

    let previous: ExerciseProgress["previous"] = null;
    for (const past of earlier) {
      const match = exercisesOf(past).find(e => progressKey(e.name) === key);
      const snap = match ? snapshot(match) : null;
      // Seconds are never compared with reps.
      if (snap && Boolean(snap.top.timed) === Boolean(current.top.timed)) { previous = { ...snap, date: past.date! }; break; }
    }

    if (!previous) {
      out.push({
        name, current, previous: null, trend: "new", strengthPct: null, volumePct: null,
        line: `First time you've logged this. ${formatTopSet(current.top)} is your starting point.`,
        next: nextTarget(current.top),
      });
      continue;
    }

    const bodyweight = isBodyweight(current.top) || isBodyweight(previous.top);
    const timed = Boolean(current.top.timed);
    const sameLoad = Math.abs(toKg(current.top) - toKg(previous.top)) < 0.01;
    const strengthPct = timed
      ? (sameLoad ? pct(current.top.reps, previous.top.reps) : pct(toKg(current.top), toKg(previous.top)))
      : bodyweight && isBodyweight(current.top) && isBodyweight(previous.top)
      ? pct(current.top.reps, previous.top.reps)
      : bodyweight ? null : pct(estimatedMaxKg(current.top), estimatedMaxKg(previous.top));
    const volumePct = bodyweight || timed ? null : pct(current.volumeKg, previous.volumeKg);
    const lead = strengthPct ?? volumePct ?? 0;
    const trend: Trend = lead > 0.5 ? "up" : lead < -0.5 ? "down" : (volumePct ?? 0) >= 5 ? "up" : (volumePct ?? 0) <= -5 ? "down" : "same";
    const when = whenLabel(previous.date, today);
    out.push({
      name, current, previous, trend, strengthPct, volumePct,
      line: `${when.charAt(0).toUpperCase()}${when.slice(1)} you did ${formatTopSet(previous.top)}; ${nowWord} ${formatTopSet(current.top)}. ${verdict(current, previous, strengthPct, volumePct)}`,
      next: nextTarget(current.top),
    });
  }
  return out;
}

/** True when this is the most the user has ever done of an exercise, against at least two earlier workouts. */
export function isBestYet(name: string, session: SessionLike, history: SessionLike[]): boolean {
  const key = progressKey(name);
  const topIn = (s: SessionLike): TopSet | null => {
    const match = exercisesOf(s).find(e => progressKey(e.name) === key);
    return (match && snapshot(match)?.top) || null;
  };
  const now = topIn(session);
  if (!now) return false;
  // Holds count seconds, bodyweight work counts reps: each only against its own kind.
  const kind = (t: TopSet) => (t.timed ? "hold" : isBodyweight(t) ? "reps" : "weight");
  const score = (t: TopSet) => (kind(t) === "weight" ? estimatedMaxKg(t) : t.reps);
  const earlier = history
    .filter(s => s && s.id !== session.id && (s.date ?? "") <= (session.date ?? ""))
    .map(topIn)
    .filter((t): t is TopSet => t !== null && kind(t) === kind(now));
  return earlier.length >= 2 && earlier.every(t => score(now) > score(t) + 0.01);
}

/** The number beside the ▲ or ▼: the change in strength, or in total volume when that is what moved. */
export function trendPercent(p: ExerciseProgress): number {
  const strength = p.strengthPct ?? 0;
  return Math.abs(Math.abs(strength) > 0.5 ? strength : p.volumePct ?? strength);
}

/** Plain lines for the AI prompt: the exact comparisons it must build its review on. */
export function progressForPrompt(progress: ExerciseProgress[]): string {
  return progress.map(p => `- ${p.name}: ${p.line}`).join("\n");
}
