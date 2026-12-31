import { mealsBySlot } from "@/components/dashboard/today/dayPlan";
import { sorePart, type MemoryItem } from "@/lib/orbit/memory";
import { daysBefore, daysBetween, noticePatterns, trainedDays, type PatternLog } from "@/lib/orbit/patterns";
import { askLine, isDue, keptLine, wasKept, whenWords, type OrbitPromise } from "@/lib/orbit/promises";
import type { OrbitSuggestedAction } from "@/types/orbit";

/** The first thing Orbit says when it is opened. */
export interface Opening {
  line: string;
  /** What they might say back. With these, the line is a question and becomes part of the chat. */
  replies: OrbitSuggestedAction[];
  /** The promise this is about. It is asked once. */
  promiseId?: string;
  /** Set for things not to repeat day after day. */
  key?: string;
}

/** When each thing was last said, and whether they answered. Kept on the device. */
export type Told = Record<string, { on: string; answered?: boolean }>;
const REST_DAYS = { answered: 14, ignored: 4, sore: 5 };

/** The same thing may be said again all day until it is answered, then it rests. */
function mayTell(told: Told, key: string, today: string): boolean {
  const last = told[key];
  if (!last) return true;
  const ago = daysBetween(last.on, today);
  if (ago <= 0) return !last.answered;
  return ago >= (!last.answered ? REST_DAYS.ignored : key.startsWith("sore-") ? REST_DAYS.sore : REST_DAYS.answered);
}

const REPLIES: Record<OrbitPromise["kind"], OrbitSuggestedAction[]> = {
  train: [
    { label: "I did it", prompt: "I did it. Help me log the workout." },
    { label: "Not this time", prompt: "I didn’t manage it. What’s one small thing I can do instead?" },
  ],
  do: [
    { label: "It’s done", prompt: "It’s done. What’s next?" },
    { label: "Not yet", prompt: "I haven’t done it yet. Help me start." },
  ],
  sleep: [
    { label: "Slept well", prompt: "I slept well and on time." },
    { label: "Slept late", prompt: "I slept late. Go easy on me today." },
  ],
};

export interface OpeningInput {
  log: PatternLog;
  promises: OrbitPromise[];
  memories: MemoryItem[];
  told: Told;
  /** Extra care: no food numbers and no push to train. */
  gentle: boolean;
  name: string;
  now: number;
  today: string;
  hour: number;
}

/** One line about today, from the log. Null when there is nothing worth saying. */
function dayLine({ log, promises, gentle, name, today, hour }: OpeningInput): string | null {
  const ahead = promises.find((p) => p.date === today && p.kind === "train");
  const trained = log.sessions && trainedDays(log.sessions);
  if (ahead && trained && !trained.has(today)) return `You said you’d ${ahead.text} ${whenWords(ahead, today)}. Want a plan for it?`;
  if (hour < 5 || !log.meals || !trained) return null;
  const eaten = log.meals.filter((m) => m.date === today);
  if (hour < 11 && !eaten.length && !trained.has(today)) {
    const hello = `Morning${name ? `, ${name}` : ""}.`;
    return trained.has(daysBefore(today, 1)) ? `${hello} You trained yesterday, so eat well today.` : `${hello} What’s the plan for today?`;
  }
  const left = (Number(log.goals?.proteinG) || 0) - eaten.reduce((sum, m) => sum + (Number(m.macros?.proteinG) || 0), 0);
  if (!gentle && hour >= 16 && eaten.length > 0 && left >= 25 && !mealsBySlot(eaten).dinner.length) return `${Math.round(left)} g of protein to go, and dinner is still ahead.`;
  if (trained.has(today)) return "Workout done. That’s the hard part of the day.";
  const sameDay = [7, 14, 21, 28].filter((ago) => trained.has(daysBefore(today, ago))).length;
  if (!gentle && sameDay >= 3 && hour < 21) return "You usually train today. Shall we plan it?";
  return null;
}

/** What to open with: a promise first, then how something sore is, then a pattern, then the day. */
export function openingFor(input: OpeningInput): Opening | null {
  const { log, promises, memories, told, now, today, gentle } = input;
  const due = promises.filter((p) => isDue(p, now) && mayTell(told, `promise-${p.id}`, today)).sort((a, b) => b.askAt - a.askAt)[0];
  if (due) {
    const about = { promiseId: due.id, key: `promise-${due.id}` };
    return wasKept(due, log.sessions)
      ? { line: keptLine(due, today), replies: [], ...about }
      : { line: askLine(due, today), replies: REPLIES[due.kind], ...about };
  }

  const old = now - 3 * 86_400_000;
  for (const m of memories) {
    const part = sorePart(m.text);
    const key = `sore-${m.id}`;
    if (!part || m.savedAt > old || !mayTell(told, key, today)) continue;
    return {
      line: `How is your ${part} today?`, key,
      replies: [
        { label: "Better now", prompt: `My ${part} is fine now.` },
        { label: "Still hurts", prompt: `My ${part} still hurts. What should I avoid today?` },
      ],
    };
  }

  const noticed = noticePatterns(log, today, gentle)
    // They have already told Orbit how they do breakfast.
    .filter((n) => n.key !== "breakfast" || !memories.some((m) => /breakfast|fasting/i.test(m.text)))
    // They already moved that training day.
    .filter((n) => !n.day || !memories.some((m) => m.text.includes(`not ${n.day}s`)))
    .find((n) => mayTell(told, n.key, today));
  if (noticed) return noticed;

  const line = dayLine(input);
  return line ? { line, replies: [] } : null;
}

/** Marks something as said today. Old entries are dropped, so the list stays small. */
export function tell(told: Told, key: string, today: string, answered: boolean): Told {
  const kept = Object.entries(told).filter(([, v]) => daysBetween(v.on, today) < 30);
  return { ...Object.fromEntries(kept), [key]: { on: today, ...(answered || (told[key]?.on === today && told[key]?.answered) ? { answered: true } : {}) } };
}

const TOLD_KEY = "satat_orbit_told";
export function readTold(userId: string): Told {
  try {
    const kept = JSON.parse(localStorage.getItem(`${TOLD_KEY}:${userId}`) ?? "{}");
    return kept && typeof kept === "object" && !Array.isArray(kept)
      ? Object.fromEntries(Object.entries(kept as Told).filter(([, v]) => /^\d{4}-\d{2}-\d{2}$/.test(v?.on ?? "")))
      : {};
  } catch { return {}; }
}
export function saveTold(userId: string, key: string, today: string, answered: boolean): void {
  try { localStorage.setItem(`${TOLD_KEY}:${userId}`, JSON.stringify(tell(readTold(userId), key, today, answered))); } catch { /* storage unavailable */ }
}
