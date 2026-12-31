import { NEVER_KEEP } from "@/lib/orbit/memory";
import { dateInTz } from "@/lib/push/reminderRules";

/**
 * Things a person tells Orbit they will do ("I'll train at 7"), so Orbit can ask later how it went.
 * They are read from the person's own words, not from the model, so following up never depends on
 * the model remembering to. Anything unclear is not a promise.
 */
export type PromiseKind = "train" | "sleep" | "do";
export type DayPart = "morning" | "afternoon" | "evening" | "night" | "day";

export interface OrbitPromise {
  id: string;
  kind: PromiseKind;
  /** What they said, as it follows "you'd": "train legs". */
  text: string;
  /** The day it was for, in their timezone. */
  date: string;
  /** "19:00" when they gave a time, else the part of the day. */
  time?: string;
  part: DayPart;
  /** They said "at 7" without am or pm, so it is said back the same way. */
  bareHour?: boolean;
  /** They said "by 5", not "at 5". */
  by?: boolean;
  /** When to ask how it went. */
  askAt: number;
  savedAt: number;
  tz: string;
  /** A notification has gone out for it. */
  pushed?: boolean;
}
export type NewPromise = Omit<OrbitPromise, "id">;
export interface PromiseChange { add: NewPromise[]; drop: string[] }
export const NO_PROMISES: PromiseChange = { add: [], drop: [] };

export const MAX_PROMISES = 8;
const HOUR = 3_600_000;
/** After this long, asking would feel odd. */
export const ASK_FOR_MS = 36 * HOUR;

const pad = (n: number) => String(n).padStart(2, "0");
const addDays = (date: string, by: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
};
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const clockIn = (ms: number, tz: string) => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms)).split(":").map(Number);
  return { h: h % 24, m };
};
/** The moment a clock in `tz` shows this date and time. */
export function momentIn(date: string, time: string, tz: string): number {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const { h, m } = clockIn(at, tz);
    at += wanted - Date.parse(`${dateInTz(new Date(at), tz)}T${pad(h)}:${pad(m)}:00Z`);
  }
  return at;
}

/* ── Reading a promise ── */

const WILL = /\b(?:i'?ll|i will|i(?:'m| am) (?:going to(?!\s+(?:the|my|a|gym|bed|sleep|yoga)\b)|gonna|planning to)|i(?:'m| am)?\s*gonna|i (?:plan|promise) to|i promise (?:i'?ll|i will))\s+(?:(?:definitely|surely|also|then|try to|try and|make sure to|be sure to)\s+)*(.+)/i;
/** "I'm training at 7", "I'm hitting the gym tonight". */
const DOING = /\bi(?:'m| am)\s+((?:training|working out|lifting|running|hitting|going)\b.*)/i;
const DOING_AS: Record<string, string> = { training: "train", "working out": "work out", lifting: "lift", running: "run", hitting: "hit", going: "go" };
/** "Kal gym jaunga", "aaj shaam ko workout karungi". */
const HINGLISH = /\b(gym|workout|exercise|training|yoga|run|walk)\b.*\b(?:ja+u+ng[ai]|karu*ng[ai]|kru*ng[ai])\b/i;

const TRAIN = /\b(?:train|work\s?out|gym|run|jog|walk|swim|cycle|cycling|yoga|lift|exercise|legs?|leg day|chest|back day|push day|pull day|cardio|play (?:football|cricket|badminton|tennis|basketball))\b/i;
const SLEEP = /\b(?:sleep|go to bed|be in bed|go to sleep)\b/i;
const DO = /^(?:finish|complete|submit|send|call|email|write|read|study|clean|cook|prep|meal prep|buy|pay|book|start|fix|review|practi[cs]e|prepare|wash|pack|meditate|stretch|revise|apply|plan|drink|log|wake up|get up|do (?:my|the|some)|make (?:my|the|a|some)|go (?:to|for))\b/i;

/** Every week or every day is a habit, and that belongs in what Orbit remembers. */
const HABIT = /\b(?:every|each|daily|always|usually|normally|from now on|(?:mon|tues|wednes|thurs|fri|satur|sun)days|weekdays|weekends|mornings|evenings|nights)\b/i;
const UNSURE = /\b(?:maybe|might|perhaps|probably|if|unless|should i|not sure|wish|never|not)\b/i;
/** Orbit must never hold anyone to eating less. */
const HARMFUL = /\b(?:starve|fast(?:ing)?|skip|stop eating|eat (?:only|nothing|less)|only eat|purge|vomit|burn off|detox|kill|die)\b/i;

const UNIT = "(?!\\s*(?:kg|kgs|kilos?|lbs?|km|kms|k|miles?|reps?|sets?|%|percent|min|mins|minutes?|hours?|hrs?|rs|rupees|ml|litres?|glasses|x|\\d))";
const CLOCK = new RegExp(`\\b(?:(?:at|by|around|before|after|till|until)\\s+(\\d{1,2})(?:[:.](\\d{2}))?${UNIT}\\s*(am|pm|a\\.m\\.?|p\\.m\\.?|baje)?|(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.?|p\\.m\\.?|baje))(?![\\w:])`, "i");
const NAMED = /\b(?:at|by|around)\s+(noon|midnight)\b/i;
const IN_A_WHILE = /\bin\s+(?:(half an hour)|(an?|one|two|three|\d{1,3})\s+(minutes?|mins?|hours?|hrs?))\b/i;
const PARTS: [RegExp, DayPart][] = [
  [/\b(?:in the |this |tomorrow |early )?(?:morning|subah)(?: ko)?\b/i, "morning"],
  [/\b(?:in the |this |tomorrow )?(?:afternoon|dopahar)(?: ko)?\b|\bafter lunch\b/i, "afternoon"],
  [/\b(?:in the |this |tomorrow )?(?:evening|sha+m)(?: ko)?\b|\bafter (?:work|office|college|school|class(?:es)?)\b/i, "evening"],
  [/\btonight\b|\b(?:at|tomorrow) night\b|\bra+t ko\b|\bbefore bed\b|\bafter dinner\b/i, "night"],
];
const DAY = new RegExp(`\\b(?:(day after tomorrow)|(tomorrow|tmrw|tmr|kal)|(today|aaj|later today|later)|(?:on |this |coming )?(${DAYS.join("|")}))\\b`, "i");
const NUMBER: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };

function when(said: string, now: number, tz: string, kind: PromiseKind): Pick<NewPromise, "date" | "time" | "part" | "bareHour" | "by" | "askAt"> | null {
  const today = dateInTz(new Date(now), tz);
  const clock = clockIn(now, tz);
  const nowMin = clock.h * 60 + clock.m;

  const wait = said.match(IN_A_WHILE);
  if (wait) {
    const minutes = wait[1] ? 30 : (NUMBER[wait[2].toLowerCase()] ?? Number(wait[2])) * (/^h/i.test(wait[3]) ? 60 : 1);
    if (!minutes || minutes > 12 * 60) return null;
    const at = now + minutes * 60_000;
    const c = clockIn(at, tz);
    return ask({ date: dateInTz(new Date(at), tz), time: `${pad(c.h)}:${pad(c.m)}`, part: "day" });
  }

  const day = said.match(DAY);
  let date = today;
  if (day?.[1]) date = addDays(today, 2);
  else if (day?.[2]) date = addDays(today, 1);
  else if (day?.[4]) date = addDays(today, (DAYS.indexOf(day[4].toLowerCase()) - weekday(today) + 7) % 7);
  const part = PARTS.find(([p]) => p.test(said))?.[1];

  const named = said.match(NAMED)?.[1].toLowerCase();
  const c = said.match(CLOCK);
  if (named || c) {
    let h = named ? (named === "noon" ? 12 : 24) : Number(c![1] ?? c![4]);
    const m = Number(c?.[2] ?? c?.[5] ?? 0);
    const half = (c?.[3] ?? c?.[6] ?? "").toLowerCase().replace(/\./g, "");
    if (h > 24 || m > 59) return null;
    let bareHour = false;
    if (named) { /* already a full hour */ }
    else if (half === "pm" || half === "am") { if (h < 1 || h > 12) return null; h = (h % 12) + (half === "pm" ? 12 : 0); }
    else if (h >= 1 && h <= 12) {
      if (part === "morning") h %= 12;
      else if (part) h = part === "night" && (h === 12 || h < 4) ? 24 + (h % 12) : (h % 12) + 12;
      else if (kind === "sleep") h = h === 12 ? 24 : h < 5 ? h + 24 : h + 12;
      // Nobody means 3 in the morning without saying so.
      else if (h < 5 || (h === 5 && kind === "do")) h += 12;
      else if (date === today && (h % 12) * 60 + m > nowMin) h %= 12;
      else if (date === today && ((h % 12) + 12) * 60 + m > nowMin) h = (h % 12) + 12;
      // "Tomorrow at 7" could be either. Asking after the later one is never too early.
      else { bareHour = date !== today; h = h >= 8 && h <= 11 ? h : (h % 12) + 12; }
    }
    if (h >= 24) { date = addDays(date, 1); h -= 24; }
    const time = `${pad(h)}:${pad(m)}`;
    if (momentIn(date, time, tz) <= now) return null;
    return ask({ date, time, part: part ?? "day", ...(bareHour ? { bareHour } : {}), ...(/\bby\s+(?:\d|noon|midnight)/i.test(said) ? { by: true } : {}) });
  }
  if (!part && !day) return null;
  return ask({ date, part: part ?? "day" });

  function ask(p: Pick<NewPromise, "date" | "time" | "part" | "bareHour" | "by">) {
    let at: number;
    if (kind === "sleep") {
      // A night is over the next morning, whichever side of midnight they meant.
      at = momentIn(p.time && Number(p.time.slice(0, 2)) < 12 ? p.date : addDays(p.date, 1), "08:30", tz);
    } else if (p.time) at = momentIn(p.date, p.time, tz) + HOUR;
    else {
      const usual = { morning: "11:30", afternoon: "17:00", evening: "20:30", night: "08:30", day: "20:30" }[p.part];
      at = momentIn(p.part === "night" ? addDays(p.date, 1) : p.date, usual, tz);
      // "This morning", said after the morning, is not something still to come.
      if (at <= now && p.part !== "day" && p.part !== "evening") return null;
      if (at <= now + HOUR) at = momentIn(addDays(p.date, 1), "08:30", tz);
    }
    // Nobody is asked anything late at night.
    const h = clockIn(at, tz).h;
    const local = dateInTz(new Date(at), tz);
    if (h >= 22) at = momentIn(addDays(local, 1), "08:30", tz);
    else if (h < 7) at = momentIn(local, "08:30", tz);
    return { ...p, askAt: at };
  }
}

/** The words of the promise without its time, ready to follow "you'd". */
function deed(raw: string): string {
  let s = ` ${raw} `;
  for (const re of [IN_A_WHILE, CLOCK, NAMED, ...PARTS.map(([p]) => p), DAY]) s = s.replace(re, " ");
  s = s.split(/\s(?:so|because|since|but|though|and then|then|and (?:i|what|how|you|also)|what|how|which|please|just|for sure|pakka)\b/i)[0];
  s = s.replace(/["“”*_`#[\]{}<>|]/g, "").replace(/\bmyself\b/gi, "yourself").replace(/\bmy\b/gi, "your").replace(/\b(?:me|i)\b/gi, "you");
  let last = "";
  s = s.replace(/\s+/g, " ").trim();
  while (s !== last) { last = s; s = s.replace(/^(?:be|and|to)\s+(?=\w)/i, "").replace(/\s+(?:at|by|on|in|for|to|the|around|before|after|and|from|till|until)$/i, "").replace(/[\s.,;:!?-]+$/, ""); }
  return (s.charAt(0).toLowerCase() + s.slice(1)).replace(/^workout\b/, "work out");
}

/** Sentences, and for one that ends in a question, only the parts said before the question itself. */
const statements = (message: string) => (message.replace(/[’‘]/g, "'").match(/[^.!?\n;]+(?:\.(?=\d|m\b)[^.!?\n;]+)*[.!?\n;]*/g) ?? []).flatMap((s) =>
  /\?\s*$/.test(s) ? s.split(/,|\band (?=what|how|should|can|which)/i).slice(0, -1) : [s]);

function heardPromises(message: string, now: number, tz: string): NewPromise[] {
  const found: NewPromise[] = [];
  for (const said of statements(message)) {
    if (HABIT.test(said) || UNSURE.test(said) || HARMFUL.test(said) || NEVER_KEEP.test(said)) continue;
    const doing = said.match(DOING)?.[1];
    const hinglish = said.match(HINGLISH)?.[1].toLowerCase();
    let raw = said.match(WILL)?.[1]
      ?? doing?.replace(/^(?:training|working out|lifting|running|hitting|going)\b/i, (w) => DOING_AS[w.toLowerCase()])
      ?? (hinglish ? ({ gym: "go to the gym", run: "go for a run", walk: "go for a walk", yoga: "do yoga" } as Record<string, string>)[hinglish] ?? "work out" : undefined);
    if (!raw) continue;
    raw = raw.trim();
    const kind: PromiseKind | null = SLEEP.test(raw) ? "sleep" : TRAIN.test(raw) ? "train" : DO.test(raw) ? "do" : null;
    if (!kind) continue;
    const text = deed(raw);
    if (text.length < 3 || text.length > 60) continue;
    // "Tomorrow I'll train" puts the day before the promise, so the time is read from the whole sentence.
    const at = when(said, now, tz, kind);
    if (at) found.push({ kind, text, ...at, savedAt: now, tz });
  }
  return found.slice(0, 2);
}

const CANT_TRAIN = /\b(?:can'?t|cannot|won'?t|will not|not going to|couldn'?t|didn'?t|did not|not able to|skipp?(?:ed|ing)?|missed)\b[^.!?\n]*\b(?:train|work\s?out|gym|run|session|exercise|legs?)\b/i;
const TRAINED = /\bi(?:'ve| have)?\s+(?:just\s+|already\s+)?(?:trained|worked out|went to the gym|finished (?:my |the )?(?:work\s?out|training|session)|did (?:my |the )?(?:work\s?out|training|session|legs?))\b/i;
const LEAVE_IT = /\b(?:don'?t|do not|stop) (?:ask|asking|remind|reminding|follow(?:ing)? up|check(?:ing)? (?:in|on))\b/i;

/** What a message adds to, and takes off, the list of promises. */
export function readPromises(said: string, open: OrbitPromise[], now: number, tz: string): PromiseChange {
  const message = said.replace(/[’‘]/g, "'");
  const add = heardPromises(said, now, tz);
  const today = dateInTz(new Date(now), tz);
  const drop = new Set<string>();
  if (LEAVE_IT.test(message)) open.forEach((p) => drop.add(p.id));
  // About today's, unless they say they can't make tomorrow's.
  if (CANT_TRAIN.test(message) || TRAINED.test(message)) {
    const last = /\b(?:tomorrow|kal)\b/i.test(message) ? addDays(today, 1) : today;
    open.forEach((p) => { if (p.kind === "train" && p.date <= last) drop.add(p.id); });
  }
  // A new time for the same thing replaces the old one.
  for (const n of add) open.forEach((p) => {
    if (p.text === n.text || (p.kind === n.kind && p.kind !== "do" && (p.date === n.date || p.date <= today))) drop.add(p.id);
  });
  return { add: LEAVE_IT.test(message) ? [] : add, drop: Array.from(drop) };
}

/** The list after a change, soonest first. Ones too old to ask about are gone. */
export function applyPromises(open: OrbitPromise[], change: PromiseChange, now: number, newId: () => string): { promises: OrbitPromise[]; promised: OrbitPromise[] } {
  const promised = change.add.map((p) => ({ ...p, id: newId() }));
  const promises = [...open.filter((p) => !change.drop.includes(p.id) && now < p.askAt + ASK_FOR_MS), ...promised]
    .sort((a, b) => a.askAt - b.askAt).slice(0, MAX_PROMISES);
  return { promises, promised: promised.filter((p) => promises.includes(p)) };
}

/** When the reminder job has to look at this person next. Null when there is nothing to ask. */
export function nextAskAt(promises: OrbitPromise[]): number | null {
  const waiting = promises.filter((p) => !p.pushed).map((p) => p.askAt);
  return waiting.length ? Math.min(...waiting) : null;
}

/* ── Talking about one ── */

const said12 = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return { short: `${h % 12 || 12}${m ? `:${pad(m)}` : ""}`, half: h < 12 ? "AM" : "PM" };
};

/** "at 7 PM", "this evening", "at 7 PM yesterday", "last night", "on Friday morning". */
export function whenWords(p: Pick<OrbitPromise, "date" | "time" | "part" | "kind" | "bareHour" | "by">, today: string): string {
  // A bedtime after midnight belongs to the night before.
  const date = p.kind === "sleep" && p.time && Number(p.time.slice(0, 2)) < 5 ? addDays(p.date, -1) : p.date;
  const away = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  const night = p.kind === "sleep" || p.part === "night";
  const name = capital(DAYS[weekday(date)]);
  if (p.time) {
    const { short, half } = said12(p.time);
    const at = `${p.kind === "sleep" || p.by ? "by" : "at"} ${p.time === "00:00" ? "midnight" : `${short}${p.bareHour ? "" : ` ${half}`}`}`;
    if (away === 0) return at;
    if (away === -1) return `${at} ${night ? "last night" : "yesterday"}`;
    return `${at} ${away === 1 ? "tomorrow" : `on ${name}`}`;
  }
  const part = p.part === "day" ? "" : p.part;
  if (away === 0) return part === "night" ? "tonight" : part ? `this ${part}` : "today";
  if (away === -1) return part === "night" ? "last night" : part ? `yesterday ${part}` : "yesterday";
  if (away === 1) return part ? `tomorrow ${part}` : "tomorrow";
  return `on ${name}${part ? ` ${part}` : ""}`;
}

type Trained = { date: string; status?: string; createdAt?: number; updatedAt?: string | number };
/** A workout logged for that day after they said it. Null when the log can't tell. */
export function wasKept(p: OrbitPromise, sessions: Trained[] | undefined): boolean | null {
  if (p.kind !== "train" || !sessions) return null;
  const at = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) || 0 : 0);
  return sessions.some((s) => s.date === p.date && s.status !== "in-progress" && Math.max(at(s.updatedAt), at(s.createdAt)) >= p.savedAt);
}

export const isDue = (p: OrbitPromise, now: number) => p.askAt <= now && now < p.askAt + ASK_FOR_MS;

export const askLine = (p: OrbitPromise, today: string) =>
  `You said you’d ${p.text} ${whenWords(p, today)}. ${p.kind === "sleep" ? "How did you sleep?" : "How did it go?"}`;
export const keptLine = (p: OrbitPromise, today: string) => `You said you’d ${p.text} ${whenWords(p, today)}, and you did. That’s how it’s done.`;

/** The part of Orbit's instructions that holds what they said they would do. */
export function promisesBlock(promises: OrbitPromise[], now: number, tz: string): string {
  const today = dateInTz(new Date(now), tz);
  const list = promises.filter((p) => now < p.askAt + ASK_FOR_MS).slice(0, 3);
  if (!list.length) return "";
  return `\n\n=== WHAT THEY SAID THEY WOULD DO ===
${list.map((p) => `- ${p.text} ${whenWords(p, today)}`).join("\n")}
If their message is about one of these, answer that first. Done: be glad about it. Missed: no scolding, offer one smaller step.`;
}
