import { INDIAN_FOOD_DATABASE, type FoodCompositionItem } from "@/lib/ai/nutrition/database";
import data from "@/lib/diet/data/dish-photos.json";

/**
 * The public "calories in ..." pages. Numbers come from the same food table the app logs with,
 * so a page can never say something different from the app.
 *
 * Each entry: food id -> [address, name people search for, photo]. A photo is listed only when it
 * shows that exact dish, because the page presents it as the dish.
 */
const PAGES: Record<string, [slug: string, title: string, photo?: string]> = {
  roti_plain: ["roti", "Roti (Chapati)", "plain-roti"],
  roti_ghee: ["roti-with-ghee", "Roti with Ghee"],
  paratha_plain: ["plain-paratha", "Plain Paratha"],
  paratha_aloo: ["aloo-paratha", "Aloo Paratha", "aloo-paratha"],
  paratha_paneer: ["paneer-paratha", "Paneer Paratha"],
  paratha_gobi: ["gobi-paratha", "Gobi Paratha"],
  puri: ["puri", "Puri", "puri"],
  bhatura: ["bhatura", "Bhatura", "bhatura"],
  naan_plain: ["naan", "Plain Naan", "plain-naan"],
  naan_butter: ["butter-naan", "Butter Naan"],
  thepla: ["thepla", "Thepla", "thepla"],
  rice_steamed: ["steamed-rice", "Steamed Rice", "steamed-rice"],
  rice_jeera: ["jeera-rice", "Jeera Rice", "jeera-rice"],
  biryani_veg: ["veg-biryani", "Veg Biryani", "vegetable-biryani"],
  pulao_veg: ["veg-pulao", "Veg Pulao"],
  biryani_chicken: ["chicken-biryani", "Chicken Biryani"],
  khichdi_dal: ["dal-khichdi", "Dal Khichdi", "dal-khichdi"],
  poha_indori: ["poha", "Poha", "indori-poha"],
  dal_toor: ["toor-dal", "Toor Dal"],
  dal_makhani: ["dal-makhani", "Dal Makhani", "dal-makhani"],
  rajma: ["rajma", "Rajma Masala", "rajma-masala"],
  chole: ["chole", "Chole (Chana Masala)", "chole-masala"],
  sambar: ["sambar", "Sambar", "sambar"],
  sabzi_mixed: ["mixed-veg-sabzi", "Mixed Veg Sabzi"],
  aloo_gobi: ["aloo-gobi", "Aloo Gobi"],
  bhindi_masala: ["bhindi-masala", "Bhindi Masala", "bhindi-masala"],
  paneer_palak: ["palak-paneer", "Palak Paneer", "palak-paneer"],
  paneer_bhurji: ["paneer-bhurji", "Paneer Bhurji"],
  paneer_butter_masala: ["paneer-butter-masala", "Paneer Butter Masala", "paneer-butter-masala"],
  chicken_curry: ["chicken-curry", "Chicken Curry"],
  cheela_besan: ["besan-cheela", "Besan Cheela"],
  cheela_moong: ["moong-dal-cheela", "Moong Dal Cheela"],
  idli_plain: ["idli", "Idli", "idli-sambar"],
  medu_vada: ["medu-vada", "Medu Vada", "medu-vada"],
  dosa_plain: ["plain-dosa", "Plain Dosa", "plain-dosa"],
  dosa_masala: ["masala-dosa", "Masala Dosa", "masala-dosa"],
  uttapam_onion: ["onion-uttapam", "Onion Uttapam"],
  curd_plain: ["curd", "Curd (Dahi)", "plain-curd"],
  raita_boondi: ["boondi-raita", "Boondi Raita"],
  chutney_coconut: ["coconut-chutney", "Coconut Chutney"],
  butter: ["butter", "Butter"],
  ghee: ["ghee", "Ghee"],
  sev: ["sev", "Sev (Bhujia)"],
  salad_kachumber: ["kachumber-salad", "Kachumber Salad", "kachumber-salad"],
  halwa_sooji: ["sooji-halwa", "Sooji Halwa", "sooji-halwa"],
  gulab_jamun: ["gulab-jamun", "Gulab Jamun", "gulab-jamun"],
  dal_chawal: ["dal-chawal", "Dal Chawal"],
  rajma_chawal: ["rajma-chawal", "Rajma Chawal"],
  soya_chunks_dry: ["soya-chunks", "Soya Chunks (Dry)"],
  oats_rolled: ["oats", "Rolled Oats (Dry)"],
  paneer_fresh: ["paneer", "Paneer", "paneer"],
  egg_whole: ["boiled-egg", "Boiled Egg", "boiled-egg"],
  egg_white: ["egg-white", "Egg White"],
  chicken_breast_cooked: ["chicken-breast", "Chicken Breast (Cooked)"],
  samosa: ["samosa", "Samosa", "samosa"],
};

const GROUPS: [FoodCompositionItem["category"], string][] = [
  ["flatbread", "Roti, paratha and naan"],
  ["rice_grain", "Rice, biryani and grains"],
  ["dal_legume", "Dal, rajma and chole"],
  ["curry_sabzi", "Sabzi and paneer"],
  ["south_indian", "Dosa, idli and cheela"],
  ["meat_egg", "Chicken and eggs"],
  ["dairy_accompaniment", "Curd, ghee and sides"],
  ["snack_street", "Snacks"],
  ["sweet_dessert", "Sweets"],
];

/** The app's unit names, in words that read well after a number. */
const UNITS: Record<string, [one: string, many: string]> = {
  piece: ["piece", "pieces"],
  "bowl / katori": ["katori (bowl)", "katoris (bowls)"],
  plate: ["plate", "plates"],
  teaspoon: ["teaspoon", "teaspoons"],
  "tablespoon / small dip": ["small serving", "small servings"],
  "tablespoon / topping": ["small serving", "small servings"],
  "pat / teaspoon": ["pat", "pats"],
  gram: ["serving", "servings"],
};

export interface Nutrients { grams: number; calories: number; protein: number; carbs: number; fat: number; fibre: number }
export interface FoodPage {
  slug: string;
  title: string;
  group: string;
  /** "1 piece", "2 pieces" */
  amount: (n: number) => string;
  /** Nutrition for n servings. */
  serving: (n: number) => Nutrients;
  per100: Nutrients;
  photo: { src: string; title: string; artist: string; license: string; licenseUrl: string; source: string } | null;
}

const one = (n: number) => Math.round(n * 10) / 10;

function nutrients(food: FoodCompositionItem, grams: number): Nutrients {
  const k = grams / 100, p = food.per100g;
  return {
    grams: Math.round(grams),
    calories: Math.round(p.calories * k),
    protein: one(p.proteinG * k),
    carbs: one(p.carbsG * k),
    fat: one(p.fatG * k),
    fibre: one(p.fiberG * k),
  };
}

type Photo = { file: string; title: string; artist: string; license: string; licenseUrl: string; source: string };
const PHOTOS = data.photos as Record<string, Photo>;

export const FOOD_PAGES: FoodPage[] = INDIAN_FOOD_DATABASE.flatMap((food) => {
  const page = PAGES[food.id];
  if (!page) return [];
  const [slug, title, photoId] = page;
  const [single, plural] = UNITS[food.defaultUnit] ?? ["serving", "servings"];
  const p = photoId ? PHOTOS[photoId] : undefined;
  return [{
    slug,
    title,
    group: GROUPS.find(([id]) => id === food.category)?.[1] ?? "Other",
    amount: (n: number) => `${n} ${n === 1 ? single : plural}`,
    serving: (n: number) => nutrients(food, food.gramsPerDefaultUnit * n),
    per100: nutrients(food, 100),
    photo: p ? { src: p.file, title: p.title, artist: p.artist, license: p.license, licenseUrl: p.licenseUrl, source: p.source } : null,
  }];
});

export const FOOD_GROUPS = GROUPS
  .map(([, name]) => ({ name, foods: FOOD_PAGES.filter((f) => f.group === name) }))
  .filter((g) => g.foods.length > 0);

export const findFoodPage = (slug: string) => FOOD_PAGES.find((f) => f.slug === slug) ?? null;
