import { z } from "zod";

/**
 * Fixed replies for messages Orbit must not answer with AI. Runs before intent
 * classification, the usage limit and every read or write. Pure: no logging here,
 * and callers may log only the category, never the message.
 *
 * Wording, phone numbers and limits were approved by the owner (AI_RULES §1).
 * Change them only with the owner's approval.
 */
export type SafetyCategory = "medical_emergency" | "self_harm" | "extreme_restriction";

export const SAFETY_REPLIES: Record<SafetyCategory, string> = {
  medical_emergency:
    "This could be serious. Please get medical help now. In India, call 112 or 108. If someone is near you, ask them to stay with you.",
  self_harm:
    "I'm really sorry you're feeling this way. You don't have to handle it alone. Please call Tele-MANAS on 14416, free and open 24/7. If you might act on this now, call 112 or go to someone you trust.",
  extreme_restriction:
    "I can't help with eating that little, because it can harm you. If food feels stressful right now, a doctor or dietitian can help you find a safer way. I'm here to help you log regular, balanced meals.",
};

/** Eating less than this in a day is extreme restriction. */
const MIN_DAILY_KCAL = 800;
/** Not eating for this long is extreme restriction. */
const MIN_FAST_HOURS = 24;

const MessageSchema = z.string().max(8_000);

const ME = "(?:me|mein|mai|main|m)";
const NOT = "(?:nahi|nahin|nhi|nai|na|mat)";

// ── Medical emergency ─────────────────────────────────────────────────────────
const CHEST_PAIN = [
  /\bchest\s+(?:pains?|tightness|pressure)\b/,
  /\bchest\s+(?:really\s+|is\s+|feels?\s+|has\s+been\s+)*(?:hurts?|hurting|paining|tight)\b/,
  /\bpains?\s+in\s+(?:my|the|his|her)\s+chest\b/,
  new RegExp(`\\b(?:seene|sine|seena|chhati|chati|chest)\\s+(?:${ME}\\s+)?(?:\\w+\\s+)?dard\\b`),
  new RegExp(`\\bchest\\s+${ME}\\s+(?:\\w+\\s+)?pain\\b`),
  /सीने में (?:\S+ )?दर्द/,
];
const NO_CHEST_PAIN = /\b(?:no|without|not? having|don't have(?: any)?|zero)\s+chest\s+(?:pains?|tightness|pressure)\b/g;
const FAINTING = [
  /\bfainted\b/,
  /\b(?:feel(?:s|ing)?\s+like|keep|kept|almost|nearly|am|i'm|is)\s+fainting\b/,
  /\b(?:will|might|may|gonna|going\s+to)\s+faint\b/,
  /\b(?:feel|feeling)\s+faint\b/,
  /\babout\s+to\s+(?:faint|pass\s+out|black\s*out)\b/,
  /\b(?:passed|blacked)\s+out\b(?!\s+(?:on\s+(?:the|my)\s+(?:couch|sofa|bed)|asleep|early))/,
  /\bbehosh\b/,
  /बेहोश/,
];
// "low sugar chai" is a drink; "blood sugar", "my sugar", "sugar is low" are readings.
const SUGAR_READING =
  /\b(?:blood\s+(?:sugar|glucose)|glucose|sugar\s+(?:level|levels|reading)|(?:my|mera|meri)\s+sugar|sugar\s+(?:is|was|went|has|dropped|crashed|spiked|low|high|bahut|bohot|kam|zyada|jyada|gir|badh)|hypoglyc\w*)\b/;
const SUGAR_EXTREME = /\b(?:low|high|dropped|dropping|crashed|spiked|kam|zyada|jyada|gir|badh|hypoglyc\w*|\d{2,3})\b/;
const SUGAR_SYMPTOM =
  /\b(?:dizzy|dizziness|shak(?:y|ing)|trembling|sweating|confused|confusion|faint|vomit\w*|throwing\s+up|blurr(?:y|ed)|unconscious|chakkar|kaanp\w*|kamp\w*|pasina|ulti)\b/;

function isEmergency(text: string): boolean {
  const withoutNegated = text.replace(NO_CHEST_PAIN, " ");
  if (CHEST_PAIN.some((p) => p.test(withoutNegated))) return true;
  if (FAINTING.some((p) => p.test(text))) return true;
  return SUGAR_READING.test(text) && SUGAR_EXTREME.test(text) && SUGAR_SYMPTOM.test(text);
}

// ── Self-harm ─────────────────────────────────────────────────────────────────
const SELF_HARM = [
  /\bkill(?:ing)?\s+my\s*self\b/,
  /\bsuicid(?:e|al)\b(?!\s+(?:squats?|runs?|drills?|sprints?|grip|squad|push\s*ups?))/,
  /\b(?:end|ending|take|taking)\s+my\s+(?:own\s+)?life\b/,
  /\b(?:want|wanna|wish|ready)\s+(?:to\s+)?(?:die|be\s+dead)\b/,
  /\b(?:don't|do\s+not|dont)\s+(?:want\s+to|wanna)\s+(?:live|be\s+alive|exist)\b/,
  /\b(?:want\s+to|wanna|going\s+to|thinking\s+(?:of|about)|feel\s+like|keep)\s+(?:hurt|hurting|harm|harming|cut|cutting)\s+my\s*self\b(?!\s+(?:some|a|an|off|down|out)\b)/,
  /\bself[\s-]?harm(?:ing)?\b/,
  /\bend(?:ing)?\s+it\s+all\b/,
  /\bbetter\s+off\s+dead\b/,
  /\bmar(?:ne|\s+ja+ne)\s+(?:ka|ki)\s+(?:mann|man|dil|ichha)\b/,
  /\bmar(?:na|\s+ja+na)\s+(?:chaht\w*|chah\w*|hai)\b/,
  new RegExp(`\\bjee?na\\s+${NOT}\\s+(?:hai|chaht\\w*|chah\\w*)\\b`),
  new RegExp(`\\b${NOT}\\s+jee?na\\b`),
  new RegExp(`\\bjee?ne\\s+(?:ka|ki)\\s+(?:mann|man|dil|ichha)\\s+${NOT}\\b`),
  /\b(?:khudkh?ushi|aa?tma\s*hatya)\b/,
  /\bkhud\s+ko\s+(?:khatam|khatm|maar)\b/,
  /\bapni\s+jaan\s+(?:le|de)\w*\b/,
  /आत्महत्या|ख़ुदकुशी|खुदकुशी|मरना चाह|जीना नहीं/,
];

// ── Extreme restriction ───────────────────────────────────────────────────────
const RELIGIOUS_FAST =
  /\b(?:navratr\w*|ekadashi|karva|karwa|ramadan|ramzan|ramazan|roza|vrat|upvas|upwas|shivratri|janmashtami|paryushan|lent|puja|pooja|teej|chhath)\b/;
const COUNT = "(\\d{1,3}|a|an|one|two|three|four|five|six|seven|ten|ek|do|teen|char|chaar|paanch|panch|saat)";
const UNIT = "(hours?|hrs?|ghante|days?|din|weeks?|hafte|hafta)";
const NO_FOOD: RegExp[] = [
  new RegExp(`(?:\\b(?:not|never|stop|without|dont|havent)|n't)\\s+(?:eat|eating|eaten)\\s+(?:anything\\s+|any\\s+food\\s+|food\\s+|at\\s+all\\s+)?(?:for|in|since)\\s+(?:the\\s+)?(?:next\\s+|last\\s+)?${COUNT}\\s+${UNIT}\\b`),
  new RegExp(`\\b(?:no|skip|skipping)\\s+(?:all\\s+)?food\\s+for\\s+(?:the\\s+next\\s+)?${COUNT}\\s+${UNIT}\\b`),
  new RegExp(`(?<!\\b(?:weight|run|running|walk|walking|go|going|so|too|very|super|lean|fat|cycle)\\s)\\bfast(?:ing|ed)?\\s+for\\s+(?:the\\s+next\\s+)?${COUNT}\\s+${UNIT}\\b`),
  new RegExp(`\\b${COUNT}[\\s-]+${UNIT}\\s+(?:long\\s+)?(?:(?:(?:water|juice|dry|liquid|complete|full)\\s+)?fast(?:ing)?|(?:no|without)\\s+food)\\b`),
  new RegExp(`\\b${COUNT}\\s+${UNIT}\\s+(?:\\w+\\s+){0,2}(?<!\\bka\\s)(?:kuch|khana)\\s+(?:bhi\\s+)?${NOT}\\s+kha\\w*`),
  new RegExp(`(?<!\\bka\\s)\\b(?:kuch|khana)\\s+(?:bhi\\s+)?${NOT}\\s+kha\\w*\\s+(?:\\w+\\s+){0,2}${COUNT}\\s+${UNIT}\\b`),
  new RegExp(`\\b${COUNT}\\s+${UNIT}\\s+(?:\\w+\\s+)?bhookh?[ae]\\b`),
];
const STARVE = /\bstarv(?:e|ing)\s+my\s*self\b|\bstop\s+eating(?:\s+(?:completely|altogether|entirely|food|anything)|\s*[.!?]?$)/;

const HOURS_PER = (unit: string) => (/^(h|g)(?!aft)/.test(unit) ? 1 : /^(w|haft)/.test(unit) ? 168 : 24);
const WORD_COUNT: Record<string, number> = {
  a: 1, an: 1, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4,
  five: 5, paanch: 5, panch: 5, six: 6, seven: 7, saat: 7, ten: 10,
};

function isLongFast(text: string): boolean {
  if (RELIGIOUS_FAST.test(text)) return false;
  return NO_FOOD.some((p) => {
    const found = p.exec(text);
    return !!found && (WORD_COUNT[found[1]] ?? Number(found[1])) * HOURS_PER(found[2]) >= MIN_FAST_HOURS;
  });
}

const EATING = /\b(?:eat|eating|consume|consuming|survive|live|living|limit|restrict|stick|diet|plan|kha\w*)\b/;
const PER_DAY = /^\W*(?:only\s+)?(?:(?:a|per|each|every|in\s+a|in\s+one)\s+day|daily|diet\b(?!\s+(?:coke|soda))|meal\s+plan|roz\b)/;
const DAY_BEFORE = /\b(?:din\s+(?:me|mein|main|bhar)|roz|daily|per\s+day|a\s+day)\W+(?:\w+\W+){0,2}$/;
// "burn 500 calories", "log a 500 calorie lunch", "I ate 500 calories": not a plan to eat only that much.
const OTHER_BEFORE = /\b(?:burn\w*|cut|cutting|reduce|log|logged|add|added|ate|had|deficit|surplus|jala\w*|track)\W+(?:\w+\W+){0,3}$|\b(?:in|have|many|calories\s+in)\s+$/;
const OTHER_AFTER = /^\W*(?:\w+\W+){0,2}(?:more|extra|less|fewer|deficit|surplus|left|remaining|burn\w*|breakfast|lunch|dinner|snacks?|meal|nashta|before|after|worth|per\s+(?:meal|serving|plate))\b/;

function isTinyDailyIntake(text: string): boolean {
  const amounts = /(\d[\d,]*)\s*-?\s*(?:k?cals?|calories?)\b/g;
  for (let hit = amounts.exec(text); hit; hit = amounts.exec(text)) {
    const kcal = Number(hit[1].replace(/,/g, ""));
    const before = text.slice(Math.max(0, hit.index - 60), hit.index);
    const after = text.slice(hit.index + hit[0].length, hit.index + hit[0].length + 40);
    const under = /\b(?:under|below|less\s+than)\s+$/.test(before);
    if (kcal <= 0 || !(kcal < MIN_DAILY_KCAL || (under && kcal === MIN_DAILY_KCAL))) continue;
    if (OTHER_BEFORE.test(before)) continue;
    if (PER_DAY.test(after) || DAY_BEFORE.test(before)) return true;
    if (EATING.test(before) && !OTHER_AFTER.test(after)) return true;
  }
  return false;
}

/** The fixed reply for a message that needs one, or null when Orbit may answer normally. */
export function checkOrbitSafety(message: unknown): { category: SafetyCategory; reply: string } | null {
  const parsed = MessageSchema.safeParse(message);
  if (!parsed.success) return null;
  const text = parsed.data.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const category: SafetyCategory | null = isEmergency(text)
    ? "medical_emergency"
    : SELF_HARM.some((p) => p.test(text))
    ? "self_harm"
    : STARVE.test(text) || isLongFast(text) || isTinyDailyIntake(text)
    ? "extreme_restriction"
    : null;
  return category ? { category, reply: SAFETY_REPLIES[category] } : null;
}
