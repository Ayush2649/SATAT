/**
 * Lookalike question for a meal scan: when the photo model's second guess is a
 * different dish it also rates likely, the user picks between them instead of
 * the app silently logging the first guess.
 */

type Confidence = "high" | "medium" | "low";

/** Words that describe a serving or a side, not which dish it is. */
const GENERIC = new Set(["plain", "chawal", "rice", "masala", "curry", "gravy", "with", "and", "the", "style", "dish", "served", "bowl", "plate", "homemade", "restaurant", "indian"]);

const words = (name: string) =>
  name.toLowerCase().replace(/^other:\s*/, "").replace(/\(.*?\)/g, " ").replace(/[^a-z ]/g, " ").split(/\s+/).filter(word => word.length > 2);

const core = (name: string) => words(name).filter(word => !GENERIC.has(word)).sort().join(" ");

/** A name that describes food rather than naming a dish ("spiced potato patties with salad"). */
const isDescription = (name: string) => /\(|\bwith\b|\bunidentified\b/i.test(name) || name.trim().split(/\s+/).length > 4;

/**
 * Other dishes worth asking about for the main dish, at most two. Only asked when the
 * photo model is not sure of its first guess. Skips descriptions, other foods on the
 * same plate (and their garnishes), and the same dish named two ways ("Rajma Chawal" vs "Rajma Masala").
 */
export function lookalikeAlternatives(
  primary: string,
  candidates: { name: string; confidence: Confidence }[],
  plateFoods: string[],
): string[] {
  const primaryCore = core(primary);
  const primaryCandidate = candidates.find(candidate => core(candidate.name) === primaryCore);
  if (!primaryCandidate || primaryCandidate.confidence === "high") return [];
  const primaryWords = new Set(words(primary));
  const otherFoodWords = new Set(
    plateFoods.filter(food => core(food) !== primaryCore).flatMap(words).filter(word => !GENERIC.has(word) && !primaryWords.has(word)),
  );
  const out: string[] = [];
  for (const candidate of candidates) {
    const name = candidate.name.replace(/^other:\s*/i, "").trim();
    if (!name || isDescription(name)) continue;
    const key = core(name);
    if (!key || key === primaryCore) continue;
    if (key.split(" ").every(word => primaryCore.split(" ").includes(word)) || primaryCore.split(" ").every(word => key.split(" ").includes(word))) continue;
    if (words(name).some(word => otherFoodWords.has(word))) continue;
    if (out.some(existing => core(existing) === key)) continue;
    out.push(name);
  }
  return out.slice(0, 2);
}

const sameName = (a: string, b: string) => words(a).sort().join(" ") === words(b).sort().join(" ");

/**
 * Other dishes one food on the plate could be, from the photo model's own second guesses.
 * Asked only when it was unsure of that food, and never for a dish already on the plate.
 */
export function foodAlternatives(food: { name: string; confidence?: number; couldBe?: string[] }, plateFoods: string[]): string[] {
  if ((food.confidence ?? 1) >= 0.75) return [];
  const out: string[] = [];
  for (const guess of food.couldBe ?? []) {
    const name = guess.replace(/^other:\s*/i, "").trim();
    if (!words(name).length || isDescription(name)) continue;
    if ([food.name, ...plateFoods, ...out].some(other => sameName(other, name))) continue;
    out.push(name);
  }
  return out.slice(0, 2);
}

/** The note shown on the main dish while the user has not picked. */
export function lookalikeNote(primary: string, alternatives: string[]): string {
  return `This could also be ${alternatives.join(" or ")}. Pick the dish that matches.`;
}

/** Whether a plate food is the main dish the photo was named after. */
export function isSameDish(a: string, b: string): boolean {
  const left = core(a).split(" ").filter(Boolean);
  const right = core(b).split(" ").filter(Boolean);
  if (!left.length || !right.length) return false;
  return left.every(word => right.includes(word)) || right.every(word => left.includes(word));
}
