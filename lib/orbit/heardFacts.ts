/**
 * The few facts that must never be missed because they can hurt someone: pain or injury, allergies and
 * foods a person does not eat. They are read from the person's own words, so saving them does not
 * depend on the model remembering to. Anything unclear is left to the model.
 */
export interface HeardFact { text: string; quote: string; about: string }

const PART = "knees?|back|shoulders?|elbows?|wrists?|ankles?|hips?|neck|hamstrings?|calf|calves|quads?|groin|shins?|foot|feet|heels?|achilles|thumb|fingers?|ribs?";
const SIDE = "(?:(left|right|lower|upper|both)\\s+)?";
const ACHE = "pains?|ache|aches|injury|injuries|strain|sprain|tear|soreness|problem|issue";
const HURTS = "hurts?|hurting|aches?|aching|pains|paining|is (?:sore|injured|painful|bad|sprained|strained)|are (?:sore|injured|painful|bad)|(?:gets?|feels?) (?:sore|painful|sharp)";
const HAVE = "(?:i(?:'ve| have| had| am having|'m having| get| got| still have| also have)(?: got| been having| been getting)?)";

const PAIN = [
  // "I have (a bad / some) left knee pain", "I have been having back pain"
  new RegExp(`\\b${HAVE}\\s+(?:(?:a|an|some|this|bad|severe|mild|slight|really|very|constant|sharp|little|bit|of|my)\\s+)*${SIDE}(${PART})\\s+(?:${ACHE})\\b`, "i"),
  // "I have pain in my left knee"
  new RegExp(`\\b${HAVE}\\s+(?:(?:a|an|some|bad|severe|mild|slight|constant|sharp|little|bit|of)\\s+)*(?:${ACHE})\\s+(?:in|on|with|around)\\s+(?:my|the)\\s+${SIDE}(${PART})\\b`, "i"),
  // "my knee hurts", "my knees are bad"
  new RegExp(`\\bmy\\s+${SIDE}(${PART})\\s+(?:(?:still|always|really|often|sometimes|also|has been|have been)\\s+)*(?:${HURTS})\\b`, "i"),
  // "I hurt / injured my shoulder"
  new RegExp(`\\bi(?:'ve| have)?\\s+(?:hurt|injured|sprained|strained|pulled|twisted|tore)\\s+my\\s+${SIDE}(${PART})\\b`, "i"),
  // "I have a bad knee"
  new RegExp(`\\b${HAVE}\\s+(?:a\\s+)?(?:bad|weak|injured|sore)\\s+${SIDE}(${PART})\\b`, "i"),
];
const PAIN_HINGLISH = /\b(ghutn[aeo]n?|kamar|peeth|kandh[aeo]|gardan)\b(?:\s+\w+){0,3}\s+(?:dard|chot)\b/i;
const HINGLISH_PART: Record<string, string> = { ghutn: "Knee", kamar: "Lower back", peeth: "Back", kandh: "Shoulder", garda: "Neck" };
/** Better now, never had it, or only asking: nothing to keep. */
const NOT_NOW = /\b(?:no|without|zero|not have|don'?t have|do not have|didn'?t have|no longer|used to|never had?|gone|healed|recovered|better now|fine now|okay now|ok now|nahi|nahin)\b/i;

// "peanut butter", "eggs or fish", but not the "in" of "eggs in the morning".
const LINK = "(?:in|at|for|because|after|before|on|when|so|as|and|or|with|since|during|any\\w*|much|every|if|while|what|give|suggest|is|are|to|from|by|often|usually|please|can|which|the|my|i|too|also|now|today)\\b";
const FOOD = `([a-z][a-z-]*(?:\\s+(?!${LINK})[a-z-]+)?(?:\\s+(?:and|or)\\s+(?!${LINK})[a-z-]+)?)`;
const NOT_A_FOOD = /^(?:much|many|enough|anything|something|it|that|this|them|out|well|too|before|after|at|late|early|breakfast|lunch|dinner|snacks?|meals?|food|today|now|yet|all|a|an|the|any|more|less|properly|healthy|what|when|if|dust|pollen|cats?|dogs?)\b/i;
const ONE_DAY = /\b(?:today|tonight|tomorrow|yesterday|now|this (?:week|morning|evening)|right now|on (?:mon|tues|wednes|thurs|fri|satur|sun)days?|yet)\b/i;

const DAY_NAME = "(mon|tues|wednes|thurs|fri|satur|sun)days?";
const TRAINS_ON = new RegExp(`\\bi(?:'ll| will)?\\s+(?:train|work\\s?out|go to the gym)\\s+on\\s+${DAY_NAME}\\b(?:\\s+(?:instead of|not)\\s+(?:on\\s+)?${DAY_NAME})?`, "i");
const SKIPS = /\bi\s+(?:always\s+|usually\s+)?skip\s+(breakfast|lunch|dinner)\b/i;

/** "My knee is fine now": the body parts that no longer hurt. A question or a "not" is not good news. */
const HEALED = new RegExp(`\\bmy\\s+(?:(?:left|right|lower|upper)\\s+)?(${PART})(?:\\s+(?:pain|injury))?\\s*(?:is|are|'s|has|feels?)?\\s+(?:(?:all|completely|totally|absolutely)\\s+)?(?:(?:fine|ok(?:ay)?|good)(?:\\s+(?:now|again))|healed|recovered|gone|pain[- ]free|better now|all better)\\b`, "i");
export function healedParts(message: string): string[] {
  return (message.replace(/[’‘]/g, "'").match(/[^.!?\n;,]+[.!?\n;,]*/g) ?? [])
    .filter((s) => !/\?\s*$/.test(s) && !/\b(?:not|isn't|aren't|hasn't|if|until|once|when|almost|nearly)\b/i.test(s))
    .map((s) => s.match(HEALED)?.[1].toLowerCase().replace(/s$/, "")).filter((p): p is string => !!p);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function heardFacts(message: string): HeardFact[] {
  const facts: HeardFact[] = [];
  // One sentence at a time, so "my back is fine now, but I have knee pain" keeps only the knee.
  for (const part of message.replace(/[’‘]/g, "'").split(/[.!?\n;,]+|\bbut\b/i)) {
    const said = part.replace(/\s+/g, " ").trim();
    if (!said) continue;

    const pain = NOT_NOW.test(said) ? null : PAIN.map((p) => said.match(p)).find(Boolean);
    const hinglish = pain || NOT_NOW.test(said) ? null : said.match(PAIN_HINGLISH);
    if (pain) {
      const where = `${pain[1] ? `${pain[1].toLowerCase()} ` : ""}${pain[2].toLowerCase()}`;
      facts.push({ text: cap(`${where} ${/injur|sprain|strain|tear|\btore\b|pulled|twisted/i.test(pain[0]) ? "injury" : "pain"}`), quote: pain[0], about: pain[2].toLowerCase().replace(/s$/, "") });
    } else if (hinglish) {
      const name = HINGLISH_PART[hinglish[1].toLowerCase().slice(0, 5)];
      facts.push({ text: `${name} pain`, quote: hinglish[0], about: name.toLowerCase().split(" ").pop()! });
    }

    const allergy = said.match(new RegExp(`\\bi(?:'m| am)\\s+(?:\\w+\\s+)?allergic to\\s+${FOOD}`, "i"))
      ?? said.match(new RegExp(`\\bi have (?:a|an)\\s+(?:\\w+\\s+)?${"([a-z-]+)"}\\s+allergy\\b`, "i"));
    if (allergy && !/^(?:it|that|this|them|bad|severe|food|any)$/i.test(allergy[1])) facts.push({ text: `Allergic to ${allergy[1].toLowerCase()}`, quote: allergy[0], about: allergy[1].toLowerCase().split(" ")[0].replace(/s$/, "") });

    const avoids = ONE_DAY.test(said) ? null : said.match(new RegExp(`\\bi\\s+(?:don'?t|do not|never|can'?t|cannot)\\s+eat\\s+${FOOD}`, "i"));
    if (avoids && !NOT_A_FOOD.test(avoids[1])) facts.push({ text: `Doesn't eat ${avoids[1].toLowerCase()}`, quote: avoids[0], about: avoids[1].toLowerCase().split(" ")[0].replace(/s$/, "") });

    const skips = ONE_DAY.test(said) ? null : said.match(SKIPS);
    if (skips) facts.push({ text: `Skips ${skips[1].toLowerCase()}`, quote: skips[0], about: `skips ${skips[1].toLowerCase()}` });

    // "On Saturdays" is a habit. "On Saturday" is one day, and Orbit follows that up instead.
    const trains = said.match(TRAINS_ON);
    if (trains && /days\b/i.test(trains[0])) {
      const day = (d: string) => `${cap(d.toLowerCase())}days`;
      facts.push({ text: `Trains on ${day(trains[1])}${trains[2] ? `, not ${day(trains[2])}` : ""}`, quote: trains[0], about: `trains on ${day(trains[1]).toLowerCase()}` });
    }

    const diet = said.match(/\bi(?:'m| am)\s+(?:a\s+)?(?:pure\s+|strict\s+)?(vegetarian|vegan|eggetarian|jain)\b/i);
    if (diet) facts.push({ text: cap(diet[1].toLowerCase()), quote: diet[0], about: diet[1].toLowerCase() });
  }
  return facts;
}
