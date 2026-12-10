/**
 * lib/nutrition/scanMemory.ts
 *
 * Learns from the user's own reviewed scans, the way a food diary app learns
 * "your usual". Every saved scan stores, per component, what the photo model
 * originally said (scanName, scanGrams) next to what the user confirmed
 * (name, amount, unit). From recent saved scans we derive:
 *
 *  - renames:   the photo keeps calling the user's egg bhurji "paneer bhurji",
 *               and the user keeps correcting it -> apply the correction.
 *  - portions:  the user consistently changes rice from ~150 g to ~220 g ->
 *               scale photo gram estimates for that food by their usual ratio.
 *  - knownFoods: foods the user logs often, given to the vision model only to
 *               choose between visually similar options.
 *
 * Everything applied is labelled with a memoryNote so the user can see and undo it.
 * No new collection or security rule: this reads the existing meals collection.
 */

export interface StoredScanComponent {
  name?: unknown;
  amount?: unknown;
  unit?: unknown;
  scanName?: unknown;
  scanGrams?: unknown;
  finalGrams?: unknown;
}

export interface MealWithScanReview {
  scanReview?: { components?: StoredScanComponent[] } | null;
}

export interface ScanMemory {
  renames: Map<string, string>;
  portionRatios: Map<string, number>;
  knownFoods: string[];
}

export const EMPTY_SCAN_MEMORY: ScanMemory = { renames: new Map(), portionRatios: new Map(), knownFoods: [] };

/** Portion learning needs repeated, consistent evidence and is clamped. */
export const MIN_PORTION_SAMPLES = 2;
export const PORTION_RATIO_BOUNDS = { min: 0.5, max: 2 } as const;
const PORTION_DEADBAND = 0.12;
const MAX_KNOWN_FOODS = 15;

export function memoryKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/^other:\s*/, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(\w+?)s\b/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const positive = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
};

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function buildScanMemory(meals: MealWithScanReview[]): ScanMemory {
  // per photo name: how often the user kept it vs. changed it to each other name
  const outcomes = new Map<string, Map<string, { count: number; display: string }>>();
  const ratios = new Map<string, number[]>();
  const frequency = new Map<string, { count: number; display: string }>();

  for (const meal of meals) {
    const components = meal?.scanReview?.components;
    if (!Array.isArray(components)) continue;
    for (const c of components) {
      const finalName = str(c?.name);
      if (!finalName) continue;
      const finalKey = memoryKey(finalName);
      if (!finalKey) continue;

      const f = frequency.get(finalKey) ?? { count: 0, display: finalName };
      f.count++;
      frequency.set(finalKey, f);

      const scanName = str(c?.scanName);
      if (scanName) {
        const scanKey = memoryKey(scanName);
        const byOutcome = outcomes.get(scanKey) ?? new Map();
        const o = byOutcome.get(finalKey) ?? { count: 0, display: finalName };
        o.count++;
        byOutcome.set(finalKey, o);
        outcomes.set(scanKey, byOutcome);
      }

      const scanGrams = positive(c?.scanGrams);
      const finalGrams = positive(c?.finalGrams);
      // Only learn portions when the identity was kept; a renamed dish says nothing about grams.
      if (scanGrams && finalGrams && (!scanName || memoryKey(scanName) === finalKey)) {
        const list = ratios.get(finalKey) ?? [];
        list.push(finalGrams / scanGrams);
        ratios.set(finalKey, list);
      }
    }
  }

  const renames = new Map<string, string>();
  outcomes.forEach((byOutcome, scanKey) => {
    const kept = byOutcome.get(scanKey)?.count ?? 0;
    let best: { count: number; display: string; key: string } | null = null;
    byOutcome.forEach((o, key) => {
      if (key !== scanKey && (!best || o.count > best.count)) best = { ...o, key };
    });
    const top = best as { count: number; display: string; key: string } | null;
    // The correction must be the user's majority outcome for that photo name.
    if (top && top.count > kept) renames.set(scanKey, top.display);
  });

  const portionRatios = new Map<string, number>();
  ratios.forEach((list, key) => {
    if (list.length < MIN_PORTION_SAMPLES) return;
    const r = median(list);
    if (Math.abs(r - 1) < PORTION_DEADBAND) return;
    portionRatios.set(key, Math.min(PORTION_RATIO_BOUNDS.max, Math.max(PORTION_RATIO_BOUNDS.min, r)));
  });

  const knownFoods = Array.from(frequency.values())
    .filter((f) => f.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_KNOWN_FOODS)
    .map((f) => f.display);

  return { renames, portionRatios, knownFoods };
}

export interface MemoryFood {
  name: string;
  quantity?: number;
  unit?: string;
}

export interface MemoryApplication {
  /** Photo name before memory, for components the memory changed. */
  originalName?: string;
  /** Photo gram estimate before a portion adjustment. */
  photoGrams?: number;
  memoryNote?: string;
}

const isMass = (unit?: string) => /^(g|grams?|ml|milliliters?|millilitres?)$/i.test((unit || "").trim());

/**
 * Applies renames and gram-portion ratios. Returns new food objects (same
 * order and length) plus per-index details for the response.
 */
export function applyScanMemory<T extends MemoryFood>(foods: T[], memory: ScanMemory): { foods: T[]; applied: MemoryApplication[] } {
  const applied: MemoryApplication[] = foods.map(() => ({}));
  const out = foods.map((food, i) => {
    let next = food;
    const notes: string[] = [];
    const renamed = memory.renames.get(memoryKey(food.name));
    if (renamed && memoryKey(renamed) !== memoryKey(food.name)) {
      applied[i].originalName = food.name;
      notes.push(`Changed from “${food.name}” to “${renamed}”, as you corrected before`);
      next = { ...next, name: renamed };
    }
    const ratio = memory.portionRatios.get(memoryKey(next.name));
    if (ratio && isMass(next.unit) && typeof next.quantity === "number" && next.quantity > 0) {
      applied[i].photoGrams = next.quantity;
      const pct = Math.round((ratio - 1) * 100);
      notes.push(`Portion set to your usual (${pct > 0 ? "+" : ""}${pct}% vs. photo)`);
      next = { ...next, quantity: Math.round(next.quantity * ratio) };
    }
    if (notes.length) applied[i].memoryNote = `${notes.join("; ")}. Tap to change.`;
    return next;
  });
  return { foods: out, applied };
}

/** Swap a renamed food's old name in the photo's display labels, so it is not flagged as missing. */
export function renameInLabels(labels: string[], applied: MemoryApplication[], foods: { name: string }[]): string[] {
  let result = [...labels];
  applied.forEach((a, i) => {
    if (!a.originalName) return;
    const escaped = a.originalName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "gi");
    result = result.map((label) => label.replace(re, foods[i].name));
  });
  return result;
}

export const SCAN_MEMORY_MEAL_LIMIT = 80;

/** Reads recent reviewed scans with the Admin SDK. Never throws; memory is best effort. */
export async function loadScanMemory(userId: string | null | undefined, timeoutMs = 1500): Promise<ScanMemory> {
  if (!userId || userId === "anonymous") return EMPTY_SCAN_MEMORY;
  const read = (async () => {
    const { adminDb } = await import("@/lib/firebaseAdmin");
    const snap = await adminDb
      .collection("meals")
      .where("userId", "==", userId)
      .orderBy("createdAt", "desc")
      .limit(SCAN_MEMORY_MEAL_LIMIT)
      .select("scanReview")
      .get();
    return buildScanMemory(snap.docs.map((d) => d.data() as MealWithScanReview));
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ScanMemory>((resolve) => {
    timer = setTimeout(() => resolve(EMPTY_SCAN_MEMORY), timeoutMs);
  });
  try {
    return await Promise.race([read, timeout]);
  } catch (err) {
    console.warn("[scan-memory] Could not read past scans:", (err as Error)?.message);
    return EMPTY_SCAN_MEMORY;
  } finally {
    clearTimeout(timer);
    read.catch(() => undefined);
  }
}
