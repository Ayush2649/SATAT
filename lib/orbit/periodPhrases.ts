// lib/orbit/periodPhrases.ts
/**
 * Understands the ways people name a past day or stretch of days: "5 days ago",
 * "last Monday", "on December 12", "the last 10 days", "this month".
 * Returns a scope string that resolveTemporalReference turns into dates:
 *   "date:YYYY-MM-DD"                 one day
 *   "range:YYYY-MM-DD..YYYY-MM-DD"    first and last day, both included
 * Pure: no database, no clock of its own.
 */
import { addDays, getYMD } from "@/lib/orbit/temporalResolver";

type Ymd = { year: number; month: number; day: number };

/** The furthest back a range may reach. Older single days can still be asked for by date. */
export const MAX_RANGE_DAYS = 90;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30,
};
const NUM = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
const toNumber = (s: string): number => (/^\d+$/.test(s) ? Number(s) : NUMBER_WORDS[s] ?? NaN);

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
};
const MONTH = `(${Object.keys(MONTHS).join("|")})`;

const iso = (d: Ymd) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
const asTime = (d: Ymd) => Date.UTC(d.year, d.month - 1, d.day);
const isRealDate = (d: Ymd) => {
  const t = new Date(asTime(d));
  return t.getUTCFullYear() === d.year && t.getUTCMonth() === d.month - 1 && t.getUTCDate() === d.day;
};

/** Words that mean the person is talking about days to come, where a weekday or date is not a past one. */
const LOOKS_AHEAD = /\b(next|upcoming|tomorrow|plan|planning|schedule|due|deadline|remind|will|going\s+to|should\s+i)\b/;

/**
 * The past day or range a message names, or undefined when it names none.
 * "today", "yesterday" and the week phrases are left to the caller, which already handles them.
 */
export function detectPastPeriod(message: string, timezone = "Asia/Kolkata", now: Date = new Date()): string | undefined {
  const lower = message.toLowerCase();
  const today = getYMD(now, timezone);
  const day = (delta: number) => `date:${iso(addDays(today, -delta))}`;
  const lastDays = (n: number) => `range:${iso(addDays(today, -(Math.min(Math.max(n, 1), MAX_RANGE_DAYS) - 1)))}..${iso(today)}`;

  if (/\bday\s+before\s+yesterday\b/.test(lower)) return day(2);

  // "5 days ago", "three days back"
  const daysAgo = lower.match(new RegExp(`\\b${NUM}\\s+days?\\s+(?:ago|back|before)\\b`));
  if (daysAgo) {
    const n = toNumber(daysAgo[1]);
    if (n >= 1 && n <= 366) return day(n);
  }

  // "a week ago", "3 weeks ago" (two weeks ago keeps its existing meaning with the caller)
  const weeksAgo = lower.match(new RegExp(`\\b${NUM}\\s+weeks?\\s+(?:ago|back)\\b`));
  if (weeksAgo) {
    const n = toNumber(weeksAgo[1]);
    if (n >= 1 && n <= 52 && n !== 2) return day(n * 7);
  }

  // "last 10 days", "past 3 weeks" (exactly 7 days is the caller's rolling week)
  const spanDays = lower.match(new RegExp(`\\b(?:last|past|previous)\\s+${NUM}\\s+days\\b`));
  if (spanDays) {
    const n = toNumber(spanDays[1]);
    if (n >= 2 && n !== 7) return lastDays(n);
  }
  const spanWeeks = lower.match(new RegExp(`\\b(?:last|past|previous)\\s+${NUM}\\s+weeks\\b`));
  if (spanWeeks) {
    const n = toNumber(spanWeeks[1]);
    if (n >= 2) return lastDays(n * 7);
  }
  if (/\b(?:last|past|previous)\s+fortnight\b/.test(lower)) return lastDays(14);
  if (/\bthis\s+month\b/.test(lower)) return `range:${iso({ ...today, day: 1 })}..${iso(today)}`;
  if (/\b(?:last|past|previous)\s+month\b/.test(lower)) return lastDays(30);

  const ahead = LOOKS_AHEAD.test(lower);

  // "on December 12", "12th Dec", "Dec 12, 2025"
  if (!ahead) {
    const dm = lower.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b(?:,?\\s+(\\d{4}))?`));
    const md = lower.match(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:kg|kgs|lbs?|reps?|sets?|g|ml|km|min|minutes|kcal|cal|%))(?:,?\\s+(\\d{4}))?`));
    const found = dm ? { d: Number(dm[1]), m: MONTHS[dm[2]], y: dm[3] } : md ? { d: Number(md[2]), m: MONTHS[md[1]], y: md[3] } : null;
    if (found) {
      let date: Ymd = { year: found.y ? Number(found.y) : today.year, month: found.m, day: found.d };
      // No year given and the day has not come yet this year: they mean last year's.
      if (!found.y && asTime(date) > asTime(today)) date = { ...date, year: date.year - 1 };
      if (isRealDate(date) && asTime(date) <= asTime(today)) return `date:${iso(date)}`;
    }
  }

  // "on Monday", "last Friday": the most recent one that has already come
  if (!ahead) {
    const wd = lower.match(new RegExp(`\\b(?:(last|previous|past|this|on)\\s+)?(${WEEKDAYS.join("|")})\\b`));
    if (wd) {
      const todayDow = new Date(asTime(today)).getUTCDay();
      let back = (todayDow - WEEKDAYS.indexOf(wd[2]) + 7) % 7;
      if (back === 0 && /^(last|previous|past)$/.test(wd[1] ?? "")) back = 7;
      return day(back);
    }
  }

  return undefined;
}

/** True when the newest records are wanted, whenever they were: "my last workout", "the previous session". */
export function asksForLatestRecord(message: string): boolean {
  return /\b(last|latest|previous|most\s+recent)\s+(workout|session|training|gym\s+session|meal|run|lift|time\s+i)\b/.test(message.toLowerCase());
}

const LONG = (d: Ymd) => new Date(asTime(d)).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const parseIso = (s: string): Ymd => { const [year, month, day] = s.split("-").map(Number); return { year, month, day }; };

/** For the prompt: "11 December 2026 (Friday, 5 days ago)" or "7 December 2026 to 16 December 2026 (10 days)". */
export function describePeriod(scope: string, timezone = "Asia/Kolkata", now: Date = new Date()): string | null {
  const today = getYMD(now, timezone);
  const one = scope.match(/^date:(\d{4}-\d{2}-\d{2})$/);
  if (one) {
    const d = parseIso(one[1]);
    const back = Math.round((asTime(today) - asTime(d)) / 86_400_000);
    const ago = back === 0 ? "today" : back === 1 ? "yesterday" : `${back} days ago`;
    return `${LONG(d)} (${WEEKDAYS[new Date(asTime(d)).getUTCDay()].replace(/^./, c => c.toUpperCase())}, ${ago})`;
  }
  const span = scope.match(/^range:(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/);
  if (span) {
    const a = parseIso(span[1]), b = parseIso(span[2]);
    return `${LONG(a)} to ${LONG(b)} (${Math.round((asTime(b) - asTime(a)) / 86_400_000) + 1} days)`;
  }
  return null;
}
