import data from "@/lib/diet/data/dish-photos.json";

/**
 * A real photo of the dish a meal is named after.
 *
 * Photos come from Wikipedia / Wikimedia Commons under free licences
 * (mostly CC BY-SA); each one's author and licence is listed on /credits.
 * Files live in public/dishes/.
 *
 * Matching: the meal name is split into words, and the first dish name (or
 * other spelling) that appears in it wins; when two start at the same word,
 * the longer one wins ("paneer bhurji" over "paneer"). Dishes with no good
 * photo still take part in matching, so a meal never falls back to a photo
 * of a different dish. No match means no photo: the card shows a neutral tile.
 */

interface DishEntry {
  name: string;
  aliases: string[];
  photo: string | null;
}

interface PhotoEntry {
  file: string;
  title: string;
  artist: string;
  license: string;
  licenseUrl: string;
  source: string;
}

export interface DishPhotoMatch {
  dish: string;
  src: string;
}

export interface DishPhotoCredit extends PhotoEntry {
  id: string;
  dishes: string[];
}

const DISHES = data.dishes as DishEntry[];
const PHOTOS = data.photos as Record<string, PhotoEntry>;

function singular(word: string): string {
  if (word.length <= 3 || word.endsWith("ss")) return word;
  if (/(sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

function words(text: string): string[] {
  return (text || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(singular);
}

interface Phrase {
  words: string[];
  dish: DishEntry;
}

let byFirstWord: Map<string, Phrase[]> | null = null;

function index(): Map<string, Phrase[]> {
  if (byFirstWord) return byFirstWord;
  const owner = new Map<string, DishEntry>();
  for (const dish of DISHES) {
    for (const alias of [dish.name, ...dish.aliases]) {
      const key = words(alias).join(" ");
      if (!key) continue;
      // A dish's own name always wins over another dish's alias.
      const isOwnName = key === words(dish.name).join(" ");
      if (!owner.has(key) || isOwnName) owner.set(key, dish);
    }
  }
  byFirstWord = new Map();
  for (const [key, dish] of Array.from(owner.entries())) {
    const ws = key.split(" ");
    const list = byFirstWord.get(ws[0]) ?? [];
    list.push({ words: ws, dish });
    byFirstWord.set(ws[0], list);
  }
  byFirstWord.forEach((list) => list.sort((a, b) => b.words.length - a.words.length));
  return byFirstWord;
}

function firstDish(mealName: string): DishEntry | null {
  const ws = words(mealName.replace(/^\s*(breakfast|lunch|dinner|snacks?)\s*:/i, ""));
  const idx = index();
  for (let i = 0; i < ws.length; i++) {
    for (const phrase of idx.get(ws[i]) ?? []) {
      if (phrase.words.every((w, j) => ws[i + j] === w)) return phrase.dish;
    }
  }
  return null;
}

/** The photo for the first dish named in the meal, or null when there is none. */
export function findDishPhoto(mealName: string): DishPhotoMatch | null {
  const dish = firstDish(mealName || "");
  if (!dish?.photo) return null;
  const photo = PHOTOS[dish.photo];
  return photo ? { dish: dish.name, src: photo.file } : null;
}

// The stock photos the old keyword picker saved with manual meals.
const OLD_STOCK_IDS = [
  "1517673400267-0251440c45dc",
  "1551754655-cd27e38d2076",
  "1630383249896-424e482df921",
  "1515543237350-b3eea1ec8082",
  "1631452180519-c014fe946bc7",
  "1565557623262-b51c2513a641",
  "1546833999-b9f581a1996d",
  "1532550907401-a500c9a57435",
  "1525351484163-7529414344d8",
  "1553530666-ba11a7da3888",
  "1488477181946-6428a0291777",
  "1546069901-ba9599a7e63c",
];

export function isOldStockPhoto(url: string | null | undefined): boolean {
  if (!url || !url.includes("images.unsplash.com")) return false;
  return OLD_STOCK_IDS.some((id) => url.includes(id));
}

/**
 * What a meal card shows: the user's own photo (scan, barcode) when there is
 * one, otherwise the dish's photo, otherwise null (neutral tile).
 */
export function resolveMealPhoto(mealName: string | null | undefined, storedUrl?: string | null): string | null {
  const stored = (storedUrl || "").trim();
  if (stored && !isOldStockPhoto(stored)) return stored;
  return findDishPhoto(mealName || "")?.src ?? null;
}

/** Every dish photo with its author and licence, for the credits page. */
export const DISH_PHOTO_CREDITS: DishPhotoCredit[] = Object.entries(PHOTOS)
  .map(([id, p]) => ({
    id,
    ...p,
    dishes: DISHES.filter((d) => d.photo === id).map((d) => d.name),
  }))
  .sort((a, b) => a.dishes[0]?.localeCompare(b.dishes[0] ?? "") ?? 0);
