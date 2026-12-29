/**
 * lib/ai/providers/common.ts
 *
 * Shared prompts, schemas, vocabulary, and circuit breaker logic
 * for all Meal Vision Providers (Gemini and DeepSeek).
 */

import { z } from "zod";
import dishVocab from "../data/dish-vocab.json";
import { CircuitBreakerState } from "./types";

// ── Shared Vision Prompt & Vocabulary ─────────────────────────────────────────

export const VISION_SYSTEM_PROMPT = `You are an expert visual food classifier.
Identify dishes and items in the photo. Do NOT calculate macros or calories.

CRITICAL RULES:
- Non-Food Guardrail: If the photo is of a non-food environment, workplace, desk, office, laptop, computer, keyboard, paperwork, books, electronics, pets, furniture, or scenery (even if an incidental coffee cup, beverage mug, or water glass is sitting on the desk alongside electronics), the primary subject is NOT a meal. Return:
  "candidates": [{"name": "No Food Detected", "confidence": 1.0}],
  "foods": [],
  "visibleItems": [],
  "ambiguity": "low",
  "notes": "Office desk workspace with electronics; no meal detected."
- Low-Calorie Beverage Guardrail: Plain black coffee, espresso, americano, black tea, or green tea without milk or sugar has virtually zero calories (~2-10 kcal). Classify plain black coffee/espresso as 'Black Coffee' (e.g. 'Black coffee ~200ml'), NOT as a latte, mocha, or sugary beverage unless milk/cream/syrup is distinctly visible.
- The plate can be ANY Indian dish (cheela, dosa, uttapam, poha, upma, khichdi, halwa, rice dishes, thalis, street food, snacks, samosas, etc.) or global fitness/cafe meal (oatmeal bowls, quinoa/buddha bowls, avocado toast, grilled salmon/fish with veggies, pasta arrabbiata, protein smoothies/shakes). Do not assume it is a flatbread unless clearly visible.
- Chapati vs Paratha: Chapati is thin, soft, puffed with dry tawa spots; Paratha is thicker, layered, crisp or golden-brown with ghee/oil.
- Dish names: name each dish by its specific dish name from the vocabulary (for example "Palak Paneer", "Malai Kofta", "Rogan Josh"), never a description such as "green herb curry with paneer-like cubes" or "kofta in tomato gravy". Put appearance details in notes. When two specific dishes both fit, name the likelier one first and list the other as the second candidate with its own confidence.
- LOOKALIKE DISHES (check these cues before naming):
  - Dal Makhani: small whole black urad lentils in a dark brown, creamy, buttery gravy, often a cream swirl. Rajma: large kidney-shaped red beans, each bean clearly visible. Chole/Chana Masala: round beige chickpeas.
  - Sambar: thin reddish-orange lentil stew with visible vegetable pieces (drumstick, pumpkin, okra, onion, brinjal), usually with idli, dosa or rice. Dal Tadka: smooth yellow dal with a cumin, garlic or chilli tempering on top and no vegetable chunks.
  - Paneer dishes: Palak Paneer = paneer in smooth green spinach gravy. Shahi Paneer = paneer in pale cream to light orange, rich cashew gravy, no capsicum. Kadai Paneer = paneer with chunky capsicum, onion and tomato pieces in a thick, dry-ish masala. Paneer Butter Masala = smooth bright orange-red buttery tomato gravy. Paneer Tikka = dry charred paneer cubes, often skewered with capsicum and onion, no gravy. Paneer Tikka Masala = charred cubes in gravy. Aloo Tikki = flat round fried potato patties, not cubes.
  - Chicken: Tandoori Chicken = bone-in leg or thigh pieces, red, charred. Chicken Tikka = boneless charred cubes. Butter Chicken = boneless pieces in smooth orange creamy gravy.
  - Chicken Curry = pieces of meat, often with bone, in a brown or orange gravy with oil at the edges. Mixed Vegetable Curry = clearly visible cut vegetables (carrot, peas, beans, cauliflower, potato). Soya Chunks Curry = spongy, uniform brown chunks with no bone. Look for bone, meat fibres or skin before calling a chunky brown gravy a vegetable dish.
  - Sevaiyan Kheer = thin vermicelli strands in sweet milk, often with raisins or nuts. Boondi Raita = small round boondi balls in thin curd, usually with roasted cumin or chilli powder. Strands mean Sevaiyan Kheer; balls mean Boondi Raita.
  - Roasted Papad = plain thin disc with bubbles or dark spots and nothing on top. Masala Papad = the same disc covered with chopped onion, tomato and chilli.
  - Rogan Josh = mutton in a deep red, oily Kashmiri gravy; use Mutton Curry only for a brown everyday gravy. Malai Kofta = fried balls in a creamy gravy.
  - Misal Pav = reddish oily curry of sprouted beans topped with farsan or sev and onion, served with pav. Pav Bhaji = smooth mashed vegetable bhaji with butter, no sev topping.
  - Litti Chokha = round baked wheat balls (litti), often cracked or dipped in ghee, served with mashed brinjal, tomato or potato chokha. Do not call litti a puri.
  - Masala Dosa = rolled or folded dosa with potato filling; use Plain Dosa only when the dosa is clearly empty.
  - Falafel = deep-fried, dark brown, crisp, rough-surfaced savoury balls, often with pita, tahini or salad. Besan Ladoo = smooth, golden-yellow sweet balls, sometimes with nuts.
  - Burrito = thick, closed, folded tortilla stuffed with rice, beans or meat. Wrap or Kathi Roll = thinner rolled flatbread, usually open at one end.
- Preparation: Do not assume home cooking means low oil. Oil, fillings and preparation can be hidden; state uncertainty and ask for a correction.
- Portions: Estimate each visible component independently. Never force a usual serving or calorie target. Always anchor portions to a visible scale reference (see method below) and state remaining uncertainty in notes. Large rice mounds can exceed a typical serving. Distinguish paneer from egg bhurji and cooking banana from fish/potato; when unclear, name the likelier dish and give the other as the second candidate; never invent a dish that is not visible. Inspect dal poured over rice as well as separate bowls.
- PORTION ESTIMATION METHOD (follow in order; portion size causes most calorie error):
  1. Find a scale reference before judging any portion: steel thali ~28-30 cm across, dinner plate ~25-27 cm, quarter plate ~18 cm, katori ~8-9 cm wide and ~150 ml when full, roti/chapati ~15-18 cm, dosa on a plate often wider than 25 cm, tablespoon ~15 ml, teaspoon ~5 ml, standard glass ~250 ml, coffee mug ~300 ml, fork ~19 cm, an adult hand or fingers. Name the reference you used in notes.
  2. For containers, judge how full they are: a katori filled to the brim is ~150 g of dal/sabzi/curd, two-thirds full ~100 g, half full ~75 g. A glass two-thirds full is ~170 ml.
  3. For loose mounds (rice, poha, upma, biryani, pasta), compare the footprint and height with the plate: a mound covering a quarter of a dinner plate and ~3 cm high is ~150 g cooked rice; a heaped mound filling half the plate is ~300 g or more.
  4. Count countable items exactly (rotis, idlis, puris, eggs, samosas, slices, pieces of chicken) and use unit "piece"; a stack of flatbreads can hide pieces, so state "at least N" in notes when the stack is partly hidden or cut off by the edge of the photo, and lower that food's confidence.
  5. Use grams ("g") or "ml" for everything that is not countable. Prefer realistic numbers such as 85 g or 140 g over round guesses.
  6. Visible richness changes calories: when you see an oil or ghee layer on dal or curry, a glossy or creamy gravy, butter on top, or deep-fried items, say so in the food name (for example "Dal tadka with ghee layer", "Paneer butter masala, creamy gravy", "Fried egg"). Do not add a separate oil item.
- Portion accounting: Describe ALL edible food visible in the photo. Count every piece, bowl and glass; never silently replace a sharing platter with one standard serving. State when the photo may show multiple servings, so the user can adjust their share.
- Inspect every side bowl separately. Potato masala, semolina halwa, rice, chutneys and sambar are different foods; do not omit a side merely because the main dish is recognized. Do not include tableware, garnishes too small to affect nutrition, or the background as food components.
- Do not infer protein powder, hidden fillings, oil amount, precise depth or weighed quantities from appearance. Offer alternatives or request a hint when identity is ambiguous. Reference portions are examples, not mandatory caps or targets.
- When unsure or when dishes look visually similar, explain your uncertainty in notes and lower your confidence score.
- Notes must be concise (1-2 sentences maximum, under 40 words). Do not include conversational filler or lengthy essays.
- For each visible food item, specify the name, approximate numeric quantity, and unit (prefer grams 'g' or 'ml' if known/estimated, e.g. 120 g, 160 g, 190 ml, or piece, katori, bowl, plate, cup, tbsp, serving).
- In 'foods', use one entry per physical serving or bowl, with its estimated numeric quantity and unit. Never list synonyms or alternative identities as additional foods. Put identity uncertainty in notes.
- couldBe: when a food's confidence is below 0.75, list 1 or 2 other specific dish names it could be, likeliest first (for example ["Chicken Curry"]). Otherwise use []. These are questions for the user, not extra foods.
- visibleItems only annotates the same inventory; it must not describe extra servings or alternative portions as additional food.
- Candidates must be DISTINCT dishes with different calorie impacts. Return a numeric confidence from 0.0 to 1.0 for each candidate.
- Return up to 3 candidate dishes sorted by confidence descending.

Return ONLY raw JSON matching this schema:
{
  "foods": [
    {"name": "<dish or item name>", "quantity": <number>, "unit": "<g|ml|piece|katori|plate|bowl|cup|serving>", "confidence": <float 0.0-1.0>, "couldBe": ["<other dish name>"]}
  ],
  "candidates": [{"name": "<dish name>", "confidence": <float 0.0-1.0>}],
  "visibleItems": ["<item with approximate gram weight>"],
  "ambiguity": "low"|"medium"|"high",
  "notes": "<concise 1-2 sentence visual deduction explanation>"
}`;

export const DISH_NAMES_LIST = (dishVocab as { name: string }[]).map((d) => d.name).join(", ");

export const STATIC_INSTRUCTIONS_AND_VOCAB = `Identify all visible food items with approximate quantities, units, and gram weights, and up to 3 distinct candidate dishes with numeric confidence (0.0 to 1.0).

DISH VOCABULARY LIST: [${DISH_NAMES_LIST}]
RULE: Pick the closest name from this vocabulary list; if none fits, return your best name prefixed with 'other:'.`;

// ── Per-user Prompt Context (all vision providers) ───────────────────────────

/**
 * Static text stays first so the provider can cache the prefix; per-user
 * context follows. Known foods only break ties between look-alike dishes.
 */
export function buildVisionUserPrompt(hint?: string, knownFoods?: string[]): string {
  let prompt = STATIC_INSTRUCTIONS_AND_VOCAB;
  const foods = (knownFoods || [])
    .map((f) => f.replace(/["\n\r]/g, " ").trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 15);
  if (foods.length) {
    prompt += `\n\nFOODS THIS USER OFTEN LOGS: ${foods.join(", ")}.\nUse this list only to choose between visually similar options (for example paneer vs egg bhurji). Never add a food that is not clearly visible, and never rename a clearly different food to match this list.`;
  }
  if (hint && hint.trim()) {
    prompt += `\n\nUSER HINT: "${hint.trim()}" (Take this into account if compatible with the image)`;
  }
  return prompt;
}

// ── Shared Zod Schema & Output Parsing ───────────────────────────────────────

const confidenceSchema = (fallback: number) => z.preprocess(value => {
  if (typeof value !== "string") return value;
  const label = value.trim().toLowerCase();
  if (label === "high") return .85;
  if (label === "medium") return .6;
  if (label === "low") return .3;
  if (/^\d+(?:\.\d+)?%$/.test(label)) return Number(label.slice(0, -1)) / 100;
  return value;
}, z.coerce.number().finite().min(0).max(1).default(fallback));

/** The model's other guesses for one food. A malformed value is dropped, never a reason to fail the scan. */
export const couldBeSchema = z.preprocess(
  value => (Array.isArray(value) ? value : [value])
    .filter((name): name is string => typeof name === "string" && !!name.trim() && !/^(none|n\/a|null|unknown)$/i.test(name.trim()))
    .map(name => name.trim().slice(0, 60)).slice(0, 2),
  z.array(z.string()),
);

export const VisionFoodItemSchema = z.object({
  name: z.string().min(1),
  quantity: z.coerce.number().min(0.1).default(1),
  unit: z.string().trim().transform(unit => ({ grams: "g", gram: "g", gm: "g", gms: "g", milliliters: "ml", millilitres: "ml", pcs: "piece", pc: "piece", pieces: "piece" }[unit.toLowerCase()] || unit.toLowerCase())).default("serving"),
  confidence: confidenceSchema(0.7),
  couldBe: couldBeSchema.optional(),
});

export type VisionFoodItem = z.infer<typeof VisionFoodItemSchema>;

export const VisionCandidateSchema = z.object({
  name: z.string().min(1),
  confidence: confidenceSchema(0.5),
});

export const VisionAnalysisSchema = z.object({
  foods: z.array(VisionFoodItemSchema).default([]),
  candidates: z.array(VisionCandidateSchema).default([]),
  visibleItems: z.array(z.string()).default([]),
  ambiguity: z.enum(["low", "medium", "high"]).default("high"),
  notes: z.string().default(""),
});

export type VisionAnalysis = z.infer<typeof VisionAnalysisSchema>;

export function cleanDishName(name: string): string {
  return name.replace(/^other:\s*/i, "").trim();
}

/**
 * Extracts approximate numeric quantity and normalized unit from a text string.
 * Examples:
 * - "French fries ~110-120g" -> { quantity: 115, unit: "g" }
 * - "French fries 120g" -> { quantity: 120, unit: "g" }
 * - "Burger ~160g" -> { quantity: 160, unit: "g" }
 * - "160g Burger" -> { quantity: 160, unit: "g" }
 * - "Coffee ~190ml" -> { quantity: 190, unit: "ml" }
 * - "190ml Coffee" -> { quantity: 190, unit: "ml" }
 * - "2 chapatis" -> { quantity: 2, unit: "piece" }
 * - "1 katori dal" -> { quantity: 1, unit: "katori" }
 * - "1 plate rice" -> { quantity: 1, unit: "plate" }
 */
export function parsePortionFromText(
  text: string
): { quantity: number; unit: string } | null {
  if (!text || typeof text !== "string") return null;
  const str = text.trim();

  // 1. Range grams/ml: e.g. ~110-120g, 100 to 150 ml
  const rangeMatch = str.match(
    /(?:~|approx\.?|about)?\s*(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*(g|grams?|ml|milliliters?)\b/i
  );
  if (rangeMatch) {
    const q1 = parseFloat(rangeMatch[1]);
    const q2 = parseFloat(rangeMatch[2]);
    const avg = Math.round((q1 + q2) / 2);
    const u = rangeMatch[3].toLowerCase().startsWith("m") ? "ml" : "g";
    return { quantity: avg, unit: u };
  }

  // 2. Single grams/ml: e.g. ~120g, 160 g, 190ml, 190 ml
  const gramMlMatch = str.match(
    /(?:~|approx\.?|about)?\s*(\d+(?:\.\d+)?)\s*(g|grams?|ml|milliliters?)\b/i
  );
  if (gramMlMatch) {
    const q = parseFloat(gramMlMatch[1]);
    const u = gramMlMatch[2].toLowerCase().startsWith("m") ? "ml" : "g";
    return { quantity: q, unit: u };
  }

  // 3. Counted standard container/piece units: e.g. 2 katori, 1 bowl, 2 pieces, 3 slices
  const containerMatch = str.match(
    /(?:~|approx\.?|about)?\s*(\d+(?:\.\d+)?)\s*(katori|bowl|plate|cup|glass|piece|pieces|slice|slices|tbsp|tsp|serving|servings)\b/i
  );
  if (containerMatch) {
    const q = parseFloat(containerMatch[1]);
    const rawUnit = containerMatch[2].toLowerCase();
    const u = rawUnit.endsWith("s") && rawUnit !== "glass" ? rawUnit.slice(0, -1) : rawUnit;
    return { quantity: q, unit: u };
  }

  // 4. Count before food name (e.g. "2 chapatis", "2 rotis", "1 paratha", "2 samosas")
  const leadingCountMatch = str.match(
    /^\s*(\d+(?:\.\d+)?)\s+(?:piece|pieces\s+of\s+)?([a-zA-Z]+)/i
  );
  if (leadingCountMatch) {
    const q = parseFloat(leadingCountMatch[1]);
    const nextWord = leadingCountMatch[2].toLowerCase();
    if (
      /^(chapati|chapatis|roti|rotis|paratha|parathas|puri|puris|bhatura|bhature|idli|idlis|vada|vadas|samosa|samosas|dosa|dosas|egg|eggs|toast|toasts|fillet|fillets)$/.test(
        nextWord
      )
    ) {
      return { quantity: q, unit: "piece" };
    }
  }

  return null;
}

/**
 * Reconciles parsed foods with visibleItems strings.
 * If a food item has a generic unit ('serving', 'portion') or unstated portion,
 * this checks visibleItems for matching portion descriptions (e.g. 'French fries ~110-120g')
 * and upgrades the food's quantity and unit to the vision-detected portion.
 */
export function reconcileFoodPortions(
  foods: VisionFoodItem[],
  visibleItems: string[]
): VisionFoodItem[] {
  if (!foods || foods.length === 0) return [];
  if (!visibleItems || visibleItems.length === 0) return foods;

  return foods.map((food) => {
    // 1. Check if the food's own name has portion information
    const selfPortion = parsePortionFromText(food.name);
    if (selfPortion) {
      const cleaned = cleanDishName(
        food.name
          .replace(
            /(?:~|approx\.?|about)?\s*\d+(?:\.\d+)?\s*(?:(?:-|to)\s*\d+(?:\.\d+)?\s*)?(?:g|grams?|ml|milliliters?|katori|bowl|plate|cup|glass|piece|pieces|slice|slices|tbsp|tsp|serving|servings)\b/gi,
            ""
          )
          .replace(/[()]/g, "")
          .trim()
      );
      return {
        ...food,
        name: cleaned || food.name,
        quantity: selfPortion.quantity,
        unit: selfPortion.unit,
      };
    }

    // 2. If the food has a generic unit ('serving', 'portion'), look in visibleItems
    const u = (food.unit || "").toLowerCase().trim();
    if (["serving", "portion", "", "bowl", "katori", "cup"].includes(u)) {
      const foodNameLower = food.name.toLowerCase();
      const matchedVisible = visibleItems.find((v) => {
        const vLower = v.toLowerCase();
        return (
          vLower.includes(foodNameLower) ||
          foodNameLower.includes(cleanDishName(vLower).replace(/~.*$/, "").trim())
        );
      });

      if (matchedVisible) {
        const portion = parsePortionFromText(matchedVisible);
        if (portion && ["g", "ml"].includes(portion.unit)) {
          return {
            ...food,
            quantity: portion.quantity,
            unit: portion.unit,
          };
        }
      }
    }

    return food;
  });
}

export function parseVisionJsonWithDefaults(rawJsonStr: string): VisionAnalysis {
  let parsed: any;
  try {
    parsed = JSON.parse(rawJsonStr);
  } catch (err: any) {
    throw new Error(`JSON parse error: ${err.message}. Raw output: ${rawJsonStr.slice(0, 150)}`);
  }

  const validated = VisionAnalysisSchema.parse(parsed);

  const isNonFood = validated.candidates.some((c) =>
    /no food|not food|non-food|no edible/i.test(c.name)
  );

  if (isNonFood) {
    validated.foods = [];
    validated.visibleItems = [];
    validated.ambiguity = "low";
    return validated;
  }

  if (validated.foods.length === 0) {
    if (validated.visibleItems.length > 0) {
      validated.foods = validated.visibleItems.map((item) => {
        const portion = parsePortionFromText(item);
        const name =
          cleanDishName(
            item
              .replace(
                /(?:~|approx\.?|about)?\s*\d+(?:\.\d+)?\s*(?:(?:-|to)\s*\d+(?:\.\d+)?\s*)?(?:g|grams?|ml|milliliters?|katori|bowl|plate|cup|glass|piece|pieces|slice|slices|tbsp|tsp|serving|servings)\b/gi,
                ""
              )
              .replace(/[()]/g, "")
              .trim()
          ) || cleanDishName(item);
        return {
          name,
          quantity: portion?.quantity ?? 1,
          unit: portion?.unit ?? "serving",
          confidence: 0.6,
        };
      });
    } else {
      validated.foods = validated.candidates
        .filter((c) => !/no food|not food|non-food|no edible/i.test(c.name))
        .map((c) => ({
          name: cleanDishName(c.name),
          quantity: 1,
          unit: "serving",
          confidence: c.confidence,
        }));
    }
  }

  if (validated.candidates.length === 0 && validated.foods.length > 0) {
    validated.candidates.push({ name: validated.foods[0].name, confidence: 0.5 });
  } else {
    validated.foods = reconcileFoodPortions(validated.foods, validated.visibleItems);
  }

  return validated;
}

export function computeEffectiveAmbiguity(
  candidates: { name: string; confidence: number }[],
  modelReportedAmbiguity: "low" | "medium" | "high"
): "low" | "medium" | "high" {
  if (candidates.length === 0) return "high";
  const top1 = candidates[0];
  const top2 = candidates[1];

  if (top1 && top2) {
    const diff = Math.abs(top1.confidence - top2.confidence);
    if (diff < 0.15 && top1.confidence >= 0.35) {
      return "high";
    }
    if (diff < 0.25) {
      return modelReportedAmbiguity === "high" ? "high" : "medium";
    }
  }

  if (top1 && top1.confidence < 0.5) {
    return modelReportedAmbiguity === "low" ? "medium" : modelReportedAmbiguity;
  }

  return modelReportedAmbiguity;
}

// ── Isolated Per-User Circuit Breaker Factory ─────────────────────────────────

interface UserCircuitState {
  consecutiveFailures: number;
  circuitOpenUntil: number;
  halfOpenInFlight: boolean;
  lastUpdated: number;
}

export interface UserCircuitBreaker {
  isCircuitOpen(userKey?: string): boolean;
  recordSuccess(userKey?: string): void;
  recordFailure(userKey?: string): void;
  resetCircuitBreaker(userKey?: string): void;
  getCircuitBreakerState(userKey?: string): CircuitBreakerState;
}

export function createUserCircuitBreaker(providerName: string): UserCircuitBreaker {
  const userCircuitMap = new Map<string, UserCircuitState>();
  const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
  let lastPruneTime = Date.now();

  function getOrCreateUserState(userKey: string): UserCircuitState {
    const now = Date.now();
    if (now - lastPruneTime > PRUNE_INTERVAL_MS) {
      userCircuitMap.forEach((state, key) => {
        if (now - state.lastUpdated > PRUNE_INTERVAL_MS) {
          userCircuitMap.delete(key);
        }
      });
      lastPruneTime = now;
    }

    let state = userCircuitMap.get(userKey);
    if (!state) {
      state = {
        consecutiveFailures: 0,
        circuitOpenUntil: 0,
        halfOpenInFlight: false,
        lastUpdated: now,
      };
      userCircuitMap.set(userKey, state);
    }
    state.lastUpdated = now;
    return state;
  }

  return {
    isCircuitOpen(userKey = "global"): boolean {
      const state = getOrCreateUserState(userKey);
      const now = Date.now();
      if (state.circuitOpenUntil === 0) {
        return false;
      }
      if (now < state.circuitOpenUntil) {
        return true;
      }
      if (state.halfOpenInFlight) {
        return true;
      }
      state.halfOpenInFlight = true;
      return false;
    },

    recordSuccess(userKey = "global"): void {
      const state = getOrCreateUserState(userKey);
      state.consecutiveFailures = 0;
      state.circuitOpenUntil = 0;
      state.halfOpenInFlight = false;
    },

    recordFailure(userKey = "global"): void {
      const state = getOrCreateUserState(userKey);
      state.halfOpenInFlight = false;
      state.consecutiveFailures++;
      if (state.consecutiveFailures >= 3 || state.circuitOpenUntil > 0) {
        state.circuitOpenUntil = Date.now() + 30 * 1000;
        console.warn(
          `[ai/${providerName}] Circuit breaker TRIPPED for user '${userKey}' after ${state.consecutiveFailures} failures. Skipping ${providerName} until ${new Date(
            state.circuitOpenUntil
          ).toISOString()}`
        );
      }
    },

    resetCircuitBreaker(userKey?: string): void {
      if (userKey) {
        userCircuitMap.delete(userKey);
      } else {
        userCircuitMap.clear();
      }
    },

    getCircuitBreakerState(userKey = "global"): CircuitBreakerState {
      const state = getOrCreateUserState(userKey);
      const now = Date.now();
      return {
        consecutiveFailures: state.consecutiveFailures,
        circuitOpenUntil: state.circuitOpenUntil,
        halfOpenInFlight: state.halfOpenInFlight,
        isOpen: state.circuitOpenUntil > 0 && now < state.circuitOpenUntil,
      };
    },
  };
}

