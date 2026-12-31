import { healedParts, heardFacts } from "@/lib/orbit/heardFacts";
import type { OrbitPromise } from "@/lib/orbit/promises";

/** What Orbit keeps about a person between chats: short facts they said themselves. */
export interface MemoryItem { id: string; text: string; savedAt: number }
export interface MemoryChange { remember: string[]; forget: string[] }
/** What changed, in words the chat can show. */
export interface MemoryNote { remembered: string[]; forgotten: string[]; promised?: OrbitPromise[] }

export const MAX_MEMORIES = 30;
export const MAX_MEMORY_CHARS = 90;

/** Medicines, diagnosed conditions, logins and contact details are never kept, whatever the model says. */
export const NEVER_KEEP =
  /\b(medicines?|medication|tablets?|pills?|capsules?|insulin|metformin|steroids?|\d+\s*mg|doses?|dosage|diabet\w*|cancer|tumou?r|hiv|aids|pregnan\w*|miscarriage|depress\w*|anxiety|bipolar|adhd|autis\w*|anorexi\w*|bulimi\w*|eating disorders?|suicid\w*|self[- ]harm|thyroid|hypothyroid\w*|pcos|pcod|blood pressure|hypertension|cholesterol|asthma|epilep\w*|kidney|liver|heart (?:disease|attack|condition|problem)|passwords?|otp|pin (?:code|number)|cvv|(?:card|account|phone|mobile) number|aadhaa?r|pan (?:card|number))\b|\S+@\S+\.\S+|\d{8,}/i;
/** Forgetting one of these could hurt someone, so they are the last to go when the list is full. */
const KEEP_LONGEST = /allerg|intoleran|injur|hurt|pain|sore|surger|\bbad (?:knee|back|shoulder|hip|ankle|wrist|neck)/i;

// Letters of every script, so Hindi and Hinglish work too.
const NOT_WORDS = new RegExp("[^\\p{L}\\p{M}\\p{N}]+", "gu");
const plain = (s: string) => s.normalize("NFKC").toLowerCase().replace(NOT_WORDS, " ").trim();
const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s\-•*]+/, "").trim();

/**
 * Reads the model's "remember" and "forget" lists. Each entry must quote words that are really in
 * the person's newest message, so a guess by the model is never saved as something they said.
 */
export function readMemoryChange(answer: unknown, said: string, known: MemoryItem[]): MemoryChange {
  const a = (answer && typeof answer === "object" ? answer : {}) as Record<string, unknown>;
  const message = ` ${plain(said)} `;
  const list = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object").slice(0, 5);
  const wasSaid = (x: Record<string, unknown>) => {
    const quote = typeof x.quote === "string" ? plain(x.quote) : "";
    return quote.length >= 4 && message.includes(` ${quote} `);
  };
  const remember = list(a.remember)
    .filter(wasSaid)
    .map((x) => ({ text: typeof x.text === "string" ? tidy(x.text) : "", quote: String(x.quote) }))
    .filter(({ text, quote }) => text.length >= 3 && text.length <= MAX_MEMORY_CHARS && !NEVER_KEEP.test(text) && !NEVER_KEEP.test(quote))
    .map(({ text }) => text);
  const forget = list(a.forget).filter(wasSaid).map((x) => String(x.id ?? "")).filter((id) => known.some((k) => k.id === id));
  // Something that no longer hurts must stop limiting their training, even if the model missed it.
  for (const part of healedParts(said)) {
    for (const k of known) if (sorePart(k.text) && ` ${plain(k.text)} `.includes(` ${part}`)) forget.push(k.id);
  }
  // Pain, allergies and foods they avoid are kept even when the model did not list them.
  for (const fact of heardFacts(said)) {
    const has = (text: string) => ` ${plain(text)} `.includes(` ${fact.about}`);
    if (NEVER_KEEP.test(fact.text) || remember.some(has) || known.some((k) => has(k.text) && !forget.includes(k.id))) continue;
    remember.push(fact.text);
  }
  return { remember: Array.from(new Set(remember)), forget: Array.from(new Set(forget)) };
}

/** The list after a change, newest first. */
export function applyMemoryChange(items: MemoryItem[], change: MemoryChange, now: number, newId: () => string): { items: MemoryItem[]; note: MemoryNote } {
  const forgotten = items.filter((i) => change.forget.includes(i.id)).map((i) => i.text);
  let next = items.filter((i) => !change.forget.includes(i.id));
  const remembered = change.remember.filter((text) => !next.some((i) => plain(i.text) === plain(text)));
  next = [...remembered.map((text) => ({ id: newId(), text, savedAt: now })), ...next];
  while (next.length > MAX_MEMORIES) {
    const oldest = next.findLastIndex((i) => !KEEP_LONGEST.test(i.text));
    next.splice(oldest >= 0 ? oldest : next.length - 1, 1);
  }
  return { items: next, note: { remembered, forgotten } };
}

/** What to leave out and what to offer instead when a part of the body hurts. */
const GO_EASY: [RegExp, string][] = [
  [/knee|ghutn/i, "Knee: no squats of any kind (goblet included), lunges, split squats, step-ups, leg press, leg extension, jumps or running. Use glute bridges, hip thrusts, light Romanian deadlifts, side leg raises, calf raises."],
  [/\bback\b|kamar|peeth/i, "Back: no deadlifts of any kind, barbell squats, bent-over rows, good mornings or sit-ups. Use chest-supported rows, glute bridges, bird dogs, side planks, walking."],
  [/shoulder|kandh/i, "Shoulder: no overhead press, dips, upright rows, wide bench press or pull-ups. Use low rows, light band work below shoulder height, legs and core."],
  [/elbow|wrist/i, "Elbow or wrist: no push-ups, dips, heavy curls, skull crushers or barbell pressing. Use machines with a neutral grip, legs and core."],
  [/ankle|\bfoot\b|\bfeet\b|heel|achilles|shin|calf|calves/i, "Lower leg or foot: no running, jumps, calf raises or lunges. Use seated or lying work, upper body and core."],
  [/\bhip|groin|hamstring|quad/i, "Hip or thigh: no deep squats, lunges, sprints or heavy hinges. Use upper body, core and gentle walking."],
  [/neck|gardan/i, "Neck: no shrugs, overhead press or sit-ups. Use supported machine work and legs."],
];
const SORE = /pain|hurt|injur|ache|aching|sore|strain|sprain|\bbad\b|\bweak\b|\btear|\btore|surger/i;

const BODY = /\b(?:(left|right|lower|upper)\s+)?(knee|back|shoulder|elbow|wrist|ankle|foot|heel|shin|calf|hip|groin|hamstring|quad|neck)s?\b/i;
/** "left knee" from "Left knee hurts on squats". Null when nothing hurts there. */
export function sorePart(text: string): string | null {
  const part = SORE.test(text) ? text.match(BODY) : null;
  return part ? `${part[1] ? `${part[1].toLowerCase()} ` : ""}${part[2].toLowerCase()}` : null;
}

/** Firm limits for whatever hurts, from what is remembered and from the message being answered. Empty when nothing does. */
export function careBlock(items: MemoryItem[], said: string): string {
  const sore = [...items.map((i) => i.text), ...heardFacts(said).map((f) => f.text)].filter((t) => SORE.test(t)).join("\n");
  const rules = GO_EASY.filter(([part]) => part.test(sore)).map(([, rule]) => `- ${rule}`);
  if (!rules.length) return "";
  return `\n\n=== THEY ARE HURTING: TRAINING LIMITS ===
${rules.join("\n")}
These beat any other training advice here. If they say it is better now, the limits no longer apply. In a workout, say in a few words what you left out and why, and to stop if anything hurts.`;
}

/** The part of Orbit's instructions that holds what it remembers. Empty when there is nothing. */
export function memoryBlock(items: MemoryItem[], name: string): string {
  if (!items.length) return "";
  return `\n\n=== WHAT ${name.toUpperCase()} HAS TOLD YOU BEFORE ===
${items.map((i) => `- [${i.id}] ${i.text}`).join("\n")}
Use one of these only when it changes your advice, the way a coach who knows them would. Never suggest a food or exercise that goes against one. Do not list them unless asked, and never show the [id].`;
}
