/**
 * lib/ai/nutrition/database.ts
 * 
 * Deterministic Indian Food Composition Database.
 * Nutrition estimates are based on standard Indian food composition references
 * (ICMR-NIN IFCT 2017 & USDA FoodData Central) and serving-size assumptions.
 * 
 * Macro values are defined per 100g of prepared/cooked food:
 * - calories (kcal)
 * - proteinG (g)
 * - carbsG (g)
 * - fatG (g)
 * - fiberG (g)
 */

export interface FoodCompositionItem {
  id: string;
  name: string;
  aliases: string[];
  category:
    | "flatbread"
    | "rice_grain"
    | "dal_legume"
    | "curry_sabzi"
    | "dairy_accompaniment"
    | "south_indian"
    | "snack_street"
    | "sweet_dessert"
    | "meat_egg";
  defaultUnit: string;
  gramsPerDefaultUnit: number;
  per100g: {
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    fiberG: number;
  };
  verified: boolean;
}

export const INDIAN_FOOD_DATABASE: FoodCompositionItem[] = [
  // ── FLATBREADS ─────────────────────────────────────────────────────────────
  {
    id: "roti_plain",
    name: "Plain Roti",
    aliases: [
      "roti",
      "plain roti",
      "chapati",
      "phulka",
      "fulka",
      "atta roti",
      "whole wheat roti",
      "rotis",
      "chapatis",
      "roti / chapati",
      "dry roti",
      "roti chapati",
    ],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 35, // 1 medium standard roti = 35g
    per100g: { calories: 297, proteinG: 8.86, carbsG: 60.0, fatG: 2.29, fiberG: 3.9 }, // ~104 kcal / 3.1g P / 21g C / 0.8g F per 35g
    verified: true,
  },
  {
    id: "roti_ghee",
    name: "Roti with Ghee",
    aliases: ["ghee roti", "roti with ghee", "ghee chapati", "butter roti"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 38, // 35g roti + ~3g ghee brushed on top
    per100g: { calories: 345, proteinG: 8.2, carbsG: 55.3, fatG: 10.0, fiberG: 3.6 }, // ~131 kcal / 3.1g P / 21g C / 3.8g F per 38g (plain roti + 3g ghee)
    verified: true,
  },
  {
    id: "paratha_plain",
    name: "Plain Paratha",
    aliases: ["plain paratha", "tawa paratha", "layered paratha", "parantha", "triangle paratha", "paratha", "parathas"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 60, // 1 medium plain paratha = ~60g
    per100g: { calories: 250, proteinG: 5.0, carbsG: 36.7, fatG: 10.0, fiberG: 4.2 }, // ~150 kcal per pc
    verified: true,
  },
  {
    id: "paratha_aloo",
    name: "Aloo Paratha",
    aliases: [
      "aloo paratha",
      "alu paratha",
      "potato paratha",
      "stuffed aloo paratha",
      "aloo parathas",
      "stuffed paratha",
      "paratha with curd",
      "paratha with dahi",
      "aloo ka paratha",
    ],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 100, // 1 stuffed aloo paratha = ~100g
    per100g: { calories: 200, proteinG: 5.0, carbsG: 28.0, fatG: 8.0, fiberG: 3.5 }, // ~200 kcal per pc
    verified: true,
  },
  {
    id: "paratha_paneer",
    name: "Paneer Paratha",
    aliases: ["paneer paratha", "cottage cheese paratha", "stuffed paneer paratha"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 110,
    per100g: { calories: 236, proteinG: 9.1, carbsG: 25.5, fatG: 10.0, fiberG: 2.7 }, // ~260 kcal per pc
    verified: true,
  },
  {
    id: "paratha_gobi",
    name: "Gobi Paratha",
    aliases: ["gobi paratha", "gobhi paratha", "cauliflower paratha"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 185, proteinG: 4.5, carbsG: 26.0, fatG: 7.0, fiberG: 4.0 }, // ~185 kcal per pc
    verified: true,
  },
  {
    id: "puri",
    name: "Puri",
    aliases: ["puri", "poori", "fried bread", "puris"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 35,
    per100g: { calories: 357, proteinG: 6.5, carbsG: 45.0, fatG: 17.0, fiberG: 3.5 }, // ~125 kcal per pc
    verified: true,
  },
  {
    id: "bhatura",
    name: "Bhatura",
    aliases: ["bhatura", "bhatoora", "bhature"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 90,
    per100g: { calories: 320, proteinG: 7.0, carbsG: 45.0, fatG: 13.0, fiberG: 2.0 }, // ~290 kcal per pc
    verified: true,
  },
  {
    id: "naan_plain",
    name: "Plain Naan",
    aliases: ["naan", "plain naan", "tandoori naan"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 90,
    per100g: { calories: 290, proteinG: 8.5, carbsG: 50.0, fatG: 6.0, fiberG: 3.0 }, // ~260 kcal per pc
    verified: true,
  },
  {
    id: "naan_butter",
    name: "Butter Naan",
    aliases: ["butter naan", "naan with butter"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 330, proteinG: 8.0, carbsG: 48.0, fatG: 12.0, fiberG: 2.8 }, // ~330 kcal per pc
    verified: true,
  },
  {
    id: "thepla",
    name: "Thepla",
    aliases: ["thepla", "methi thepla"],
    category: "flatbread",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 40,
    per100g: { calories: 280, proteinG: 8.0, carbsG: 44.0, fatG: 8.5, fiberG: 5.0 }, // ~112 kcal per pc
    verified: true,
  },

  // ── RICE & GRAIN DISHES ────────────────────────────────────────────────────
  {
    id: "rice_steamed",
    name: "Steamed Rice",
    aliases: [
      "steamed rice",
      "plain rice",
      "white rice",
      "chawal",
      "boiled rice",
      "rice",
      "bhat",
      "cooked rice",
      "basmati rice",
      "cooked basmati rice",
      "steamed white rice",
      "plain steamed rice",
    ],
    category: "rice_grain",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150, // 1 standard katori = 150g
    per100g: { calories: 130, proteinG: 2.7, carbsG: 28.7, fatG: 0.3, fiberG: 0.7 }, // ~195 kcal per 150g
    verified: true,
  },
  {
    id: "rice_jeera",
    name: "Jeera Rice",
    aliases: ["jeera rice", "cumin rice", "zeera rice", "jeera tadka rice", "tempered rice"],
    category: "rice_grain",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 147, proteinG: 2.7, carbsG: 28.7, fatG: 2.0, fiberG: 0.7 }, // ~220 kcal per 150g
    verified: true,
  },
  {
    id: "biryani_veg",
    name: "Vegetable Biryani",
    aliases: [
      "vegetable biryani",
      "veg biryani",
      "dum veg biryani",
      "veg pulao",
      "vegetable pulao",
      "pulao",
      "pulav",
      "veg pulav",
    ],
    category: "rice_grain",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 200,
    per100g: { calories: 140, proteinG: 3.0, carbsG: 22.5, fatG: 4.0, fiberG: 2.0 }, // ~280 kcal per 200g
    verified: true,
  },
  {
    id: "pulao_veg",
    name: "Vegetable Pulao",
    aliases: [
      "vegetable pulao",
      "veg pulao",
      "pulao",
      "pulav",
      "tawa pulao",
      "peas pulao",
      "matar pulao",
      "veg pulav",
      "vegetable pulao (rice with peas, carrots, beans, spices)",
      "spiced vegetable rice",
    ],
    category: "rice_grain",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 200,
    per100g: { calories: 140, proteinG: 3.0, carbsG: 22.5, fatG: 4.0, fiberG: 2.0 }, // ~280 kcal per 200g
    verified: true,
  },
  {
    id: "biryani_chicken",
    name: "Chicken Biryani",
    aliases: ["chicken biryani", "dum chicken biryani", "hyderabadi chicken biryani"],
    category: "rice_grain",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 250,
    per100g: { calories: 152, proteinG: 8.8, carbsG: 18.0, fatG: 4.8, fiberG: 1.2 }, // ~380 kcal per 250g
    verified: true,
  },
  {
    id: "khichdi_dal",
    name: "Dal Khichdi",
    aliases: [
      "dal khichdi",
      "khichdi",
      "khichrri",
      "moong dal khichdi",
      "khichri",
      "khichdi dal",
      "dal khichri",
    ],
    category: "rice_grain",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 200,
    per100g: { calories: 105, proteinG: 3.5, carbsG: 18.0, fatG: 2.0, fiberG: 1.5 }, // ~210 kcal per 200g
    verified: true,
  },
  {
    id: "poha_indori",
    name: "Indori Poha",
    aliases: [
      "indori poha",
      "poha",
      "kanda poha",
      "flattened rice",
      "cooked flattened rice",
      "beaten rice",
      "poha with sev",
      "flattened rice flakes",
      "cooked flattened rice with onions and green chilies",
      "cooked flattened rice with onions",
    ],
    category: "rice_grain",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 180,
    per100g: { calories: 130, proteinG: 2.6, carbsG: 23.5, fatG: 2.8, fiberG: 2.0 }, // ~234 kcal per 180g
    verified: true,
  },

  // ── DALS & LEGUMES ────────────────────────────────────────────────────────
  {
    id: "dal_toor",
    name: "Toor Dal (Yellow Dal)",
    aliases: [
      "dal",
      "yellow dal",
      "toor dal",
      "arhar dal",
      "tadka dal",
      "dal tadka",
      "dal fry",
      "yellow dal (lentil soup)",
      "plain dal",
    ],
    category: "dal_legume",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 180,
    per100g: { calories: 83, proteinG: 5.5, carbsG: 13.8, fatG: 1.1, fiberG: 2.8 }, // ~150 kcal per 180g
    verified: true,
  },
  {
    id: "dal_makhani",
    name: "Dal Makhani",
    aliases: ["dal makhani", "dal makhni", "black dal", "maa ki dal"],
    category: "dal_legume",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 180,
    per100g: { calories: 133, proteinG: 6.1, carbsG: 13.9, fatG: 6.7, fiberG: 3.3 }, // ~240 kcal per 180g
    verified: true,
  },
  {
    id: "rajma",
    name: "Rajma Masala",
    aliases: [
      "rajma",
      "rajma masala",
      "red kidney beans curry",
      "rajma curry",
      "rajma with rice",
      "bean curry",
    ],
    category: "dal_legume",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 200,
    per100g: { calories: 105, proteinG: 6.0, carbsG: 16.0, fatG: 2.0, fiberG: 4.0 }, // ~210 kcal per 200g
    verified: true,
  },
  {
    id: "chole",
    name: "Chole (Chana Masala)",
    aliases: ["chole", "chana masala", "chhole", "punjabi chole", "chickpea curry"],
    category: "dal_legume",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 200,
    per100g: { calories: 115, proteinG: 6.5, carbsG: 17.5, fatG: 2.5, fiberG: 4.5 }, // ~230 kcal per 200g
    verified: true,
  },
  {
    id: "sambar",
    name: "Sambar",
    aliases: ["sambar", "sambhar"],
    category: "dal_legume",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 57, proteinG: 2.7, carbsG: 9.3, fatG: 1.0, fiberG: 2.0 }, // ~85 kcal per 150g
    verified: true,
  },

  // ── VEGETABLES & CURRIES ──────────────────────────────────────────────────
  {
    id: "sabzi_mixed",
    name: "Mixed Vegetable Sabzi",
    aliases: [
      "sabzi",
      "subzi",
      "mixed vegetable sabzi",
      "mix veg",
      "dry sabzi",
      "tarkari",
      "sabji",
      "veg sabzi",
      "dry veg sabzi",
    ],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 80, proteinG: 2.0, carbsG: 10.0, fatG: 3.5, fiberG: 2.7 }, // ~120 kcal per 150g
    verified: true,
  },
  {
    id: "tarkari",
    name: "Tarkari (Dry Veg Curry)",
    aliases: [
      "tarkari",
      "nepali tarkari",
      "dry veg tarkari",
      "aloo tarkari",
      "mixed veg curry",
      "tarkari / sabzi",
      "veg tarkari",
    ],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 95, proteinG: 2.2, carbsG: 11.5, fatG: 4.5, fiberG: 3.0 }, // ~95 kcal per 100g
    verified: true,
  },
  {
    id: "mixed_veg_curry",
    name: "Mixed Vegetable Curry",
    aliases: ["mixed vegetable curry", "mix veg curry", "vegetable curry", "veg curry"],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 95, proteinG: 2.2, carbsG: 10.0, fatG: 5.2, fiberG: 3.0 }, // ~143 kcal per 150g, with gravy oil
    verified: true,
  },
  {
    // Recipe estimate: 50g dry soya + 150g onion-tomato + 15-20g oil, about 370g cooked.
    id: "soya_chunks_curry",
    name: "Soya Chunks Curry",
    aliases: ["soya chunks curry", "soya chunk curry", "soya curry", "soyabean curry", "soya bean curry", "soybean curry", "nutrela curry", "soya chunks masala", "soya chunks sabzi", "soyabean ki sabzi"],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 110, proteinG: 8.0, carbsG: 8.0, fatG: 5.0, fiberG: 2.5 }, // ~165 kcal per 150g
    verified: true,
  },
  {
    id: "aloo_gobi",
    name: "Aloo Gobi",
    aliases: ["aloo gobi", "aloo gobhi", "potato cauliflower curry"],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 85, proteinG: 2.0, carbsG: 12.0, fatG: 3.5, fiberG: 2.5 }, // ~128 kcal per 150g
    verified: true,
  },
  {
    id: "bhindi_masala",
    name: "Bhindi Masala",
    aliases: ["bhindi", "bhindi masala", "okra sabzi"],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 130,
    per100g: { calories: 88, proteinG: 2.2, carbsG: 9.5, fatG: 4.5, fiberG: 3.5 }, // ~114 kcal per 130g
    verified: true,
  },
  {
    id: "paneer_palak",
    name: "Palak Paneer",
    aliases: ["palak paneer", "saag paneer", "spinach cottage cheese"],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 180,
    per100g: { calories: 155, proteinG: 8.9, carbsG: 5.6, fatG: 11.1, fiberG: 2.2 }, // ~280 kcal per 180g
    verified: true,
  },
  {
    id: "paneer_bhurji",
    name: "Paneer Bhurji",
    aliases: ["paneer bhurji", "scrambled paneer"],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 193, proteinG: 13.3, carbsG: 3.3, fatG: 14.7, fiberG: 0.7 }, // ~290 kcal per 150g
    verified: true,
  },
  {
    id: "paneer_butter_masala",
    name: "Paneer Butter Masala",
    aliases: ["paneer butter masala", "paneer makhani", "shahi paneer"],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 180,
    per100g: { calories: 194, proteinG: 7.8, carbsG: 6.7, fatG: 15.6, fiberG: 1.1 }, // ~350 kcal per 180g
    verified: true,
  },
  {
    id: "chicken_curry",
    name: "Chicken Curry",
    aliases: ["chicken curry", "tari chicken", "homestyle chicken curry"],
    category: "meat_egg",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 200,
    per100g: { calories: 140, proteinG: 14.0, carbsG: 3.0, fatG: 8.0, fiberG: 0.8 }, // ~280 kcal per 200g
    verified: true,
  },

  // ── SOUTH INDIAN & TRADITIONAL PANCAKES ───────────────────────────────────
  {
    id: "cheela_besan",
    name: "Besan Cheela",
    aliases: [
      "besan cheela",
      "besan chilla",
      "gram flour pancake",
      "besan puda",
      "cheela",
      "chilla",
      "besan cheelas",
      "cheelas",
      "chillas",
      "chickpea flour pancake",
      "moong dal cheela",
      "besan cheela with chutney",
    ],
    category: "south_indian",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 100, // 1-2 home-cooked cheelas = 100g
    per100g: { calories: 195, proteinG: 8.5, carbsG: 25.0, fatG: 6.8, fiberG: 4.0 }, // ~195 kcal per 100g
    verified: true,
  },
  {
    id: "cheela_moong",
    name: "Moong Dal Cheela",
    aliases: ["moong dal cheela", "moong dal chilla", "moong cheela"],
    category: "south_indian",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 70,
    per100g: { calories: 185, proteinG: 10.0, carbsG: 24.0, fatG: 5.7, fiberG: 5.7 }, // ~130 kcal per pc
    verified: true,
  },
  {
    id: "idli_plain",
    name: "Plain Idli",
    aliases: [
      "idli",
      "plain idli",
      "steamed idli",
      "idlis",
      "idli with sambar",
      "idli with chutney",
      "idli sambar",
    ],
    category: "south_indian",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 50, // 1 standard idli = 50g
    per100g: { calories: 130, proteinG: 4.0, carbsG: 28.0, fatG: 0.4, fiberG: 2.0 }, // ~65 kcal per pc
    verified: true,
  },
  {
    id: "medu_vada",
    name: "Medu Vada",
    aliases: ["medu vada", "vada", "urad dal vada"],
    category: "south_indian",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 50,
    per100g: { calories: 300, proteinG: 8.0, carbsG: 32.0, fatG: 16.0, fiberG: 4.0 }, // ~150 kcal per pc
    verified: true,
  },
  {
    id: "dosa_plain",
    name: "Plain Dosa",
    aliases: [
      "plain dosa",
      "sada dosa",
      "dosa",
      "crisp rolled dosa",
      "crisp dosa",
      "benne masala dosa",
      "butter masala dosa",
      "benne dosa",
    ],
    category: "south_indian",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 170, proteinG: 4.0, carbsG: 29.0, fatG: 4.0, fiberG: 2.0 }, // ~170 kcal per pc
    verified: true,
  },
  {
    id: "dosa_masala",
    name: "Masala Dosa",
    aliases: ["masala dosa", "potato masala dosa"],
    category: "south_indian",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 180, // with aloo filling
    per100g: { calories: 172, proteinG: 3.3, carbsG: 25.0, fatG: 6.7, fiberG: 2.2 }, // ~310 kcal per pc
    verified: true,
  },
  {
    id: "uttapam_onion",
    name: "Onion Uttapam",
    aliases: ["onion uttapam", "uttapam", "plain uttapam"],
    category: "south_indian",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 150, proteinG: 3.5, carbsG: 26.0, fatG: 3.5, fiberG: 2.5 }, // ~225 kcal per pc
    verified: true,
  },

  // ── DAIRY, CONDIMENTS & ACCOMPANIMENTS ─────────────────────────────────────
  {
    id: "curd_plain",
    name: "Plain Curd (Dahi)",
    aliases: ["curd", "dahi", "plain curd", "plain yogurt", "yogurt"],
    category: "dairy_accompaniment",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 60, proteinG: 3.1, carbsG: 4.5, fatG: 3.1, fiberG: 0.0 }, // ~60 kcal per 100g
    verified: true,
  },
  {
    id: "raita_boondi",
    name: "Boondi Raita",
    aliases: [
      "boondi raita",
      "dahi boondi",
      "raita",
      "dahi raita",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 120,
    per100g: { calories: 75, proteinG: 2.8, carbsG: 6.5, fatG: 4.0, fiberG: 0.5 }, // ~90 kcal per 120g
    verified: true,
  },
  {
    id: "chutney_coconut",
    name: "Coconut Chutney",
    aliases: [
      "coconut chutney",
      "nariyal chutney",
      "white chutney",
      "coconut or curd chutney",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "tablespoon / small dip",
    gramsPerDefaultUnit: 30,
    per100g: { calories: 180, proteinG: 2.5, carbsG: 8.0, fatG: 16.0, fiberG: 3.5 }, // ~54 kcal per 30g
    verified: true,
  },
  {
    id: "butter",
    name: "Butter",
    aliases: [
      "butter",
      "makhan",
      "amul butter",
      "salted butter",
      "table butter",
      "butter cube",
      "pat of butter",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "pat / teaspoon",
    gramsPerDefaultUnit: 10,
    per100g: { calories: 717, proteinG: 0.9, carbsG: 0.1, fatG: 81.0, fiberG: 0.0 }, // ~72 kcal per 10g
    verified: true,
  },
  {
    id: "ghee",
    name: "Desi Ghee",
    aliases: [
      "ghee",
      "desi ghee",
      "cow ghee",
      "clarified butter",
      "tsp ghee",
      "spoon ghee",
      "teaspoon ghee",
      "1 tsp ghee",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "teaspoon",
    gramsPerDefaultUnit: 5,
    per100g: { calories: 900, proteinG: 0.0, carbsG: 0.0, fatG: 99.5, fiberG: 0.0 }, // ~45 kcal per 5g tsp
    verified: true,
  },
  {
    id: "sev",
    name: "Sev (Bhujia)",
    aliases: [
      "sev",
      "bhujia",
      "besan sev",
      "ratlami sev",
      "aloo bhujia",
      "namkeen sev",
      "sev topping",
    ],
    category: "snack_street",
    defaultUnit: "tablespoon / topping",
    gramsPerDefaultUnit: 15,
    per100g: { calories: 540, proteinG: 13.0, carbsG: 44.0, fatG: 35.0, fiberG: 3.5 }, // ~81 kcal per 15g
    verified: true,
  },
  {
    id: "pickle",
    name: "Indian Pickle (Achaar)",
    aliases: [
      "pickle",
      "achaar",
      "achar",
      "mango pickle",
      "mixed pickle",
      "indian pickle",
      "nimbu achar",
      "pickle/chutney",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "condiment / teaspoon",
    gramsPerDefaultUnit: 10,
    per100g: { calories: 185, proteinG: 1.5, carbsG: 10.0, fatG: 15.5, fiberG: 2.0 }, // ~19 kcal per 10g
    verified: true,
  },
  {
    // USDA papad (dry-roasted, no oil); a thin papad weighs about 12g.
    id: "papad_roasted",
    name: "Roasted Papad",
    aliases: ["roasted papad", "plain papad", "plain roasted papad", "roasted papadum"],
    category: "snack_street",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 12,
    per100g: { calories: 371, proteinG: 25.6, carbsG: 59.9, fatG: 3.3, fiberG: 18.6 }, // ~45 kcal per papad
    verified: true,
  },
  {
    id: "salad_kachumber",
    name: "Kachumber Salad",
    aliases: [
      "kachumber",
      "kachumber salad",
      "cucumber salad",
      "onion salad",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 80,
    per100g: { calories: 25, proteinG: 1.0, carbsG: 4.5, fatG: 0.2, fiberG: 1.5 }, // ~20 kcal per 80g
    verified: true,
  },

  // ── SWEETS & DESSERTS ─────────────────────────────────────────────────────
  {
    id: "halwa_sooji",
    name: "Sooji Halwa (Rava Sheera)",
    aliases: [
      "sooji halwa",
      "suji halwa",
      "rava sheera",
      "sheera",
      "kesari bath",
      "halwa",
      "rava halwa",
      "suji sheera",
      "semolina halwa",
      "semolina pudding",
      "sooji ka halwa",
      "suji halwa (sheera)",
      "suji halwa mound",
      "sooji halwa mound",
    ],
    category: "sweet_dessert",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 120,
    per100g: { calories: 280, proteinG: 4.0, carbsG: 42.0, fatG: 10.8, fiberG: 1.0 }, // ~336 kcal per 120g
    verified: true,
  },
  {
    // Recipe estimate: 500ml milk + 50g vermicelli + 50g sugar + 10g ghee + nuts, about 520g cooked.
    id: "sevaiyan_kheer",
    name: "Sevaiyan Kheer",
    aliases: ["sevaiyan kheer", "seviyan kheer", "sevai kheer", "vermicelli kheer", "semiya payasam", "sheer khurma", "sevaiyan", "sevaiya", "seviyan", "seviya"],
    category: "sweet_dessert",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 120,
    per100g: { calories: 160, proteinG: 4.5, carbsG: 21.7, fatG: 6.3, fiberG: 0.5 }, // ~192 kcal per 120g
    verified: true,
  },
  {
    id: "gulab_jamun",
    name: "Gulab Jamun",
    aliases: ["gulab jamun"],
    category: "sweet_dessert",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 50,
    per100g: { calories: 300, proteinG: 4.5, carbsG: 50.0, fatG: 10.0, fiberG: 0.5 }, // ~150 kcal per pc
    verified: true,
  },

  // ── COMBINATION THALIS ───────────────────────────────────────────────────
  {
    id: "dal_chawal",
    name: "Dal Chawal",
    aliases: ["dal chawal", "dal and rice", "dal rice"],
    category: "rice_grain",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 330, // 180g dal + 150g rice
    per100g: { calories: 105, proteinG: 4.2, carbsG: 20.6, fatG: 0.8, fiberG: 1.6 }, // ~345 kcal per 330g
    verified: true,
  },
  {
    id: "rajma_chawal",
    name: "Rajma Chawal",
    aliases: ["rajma chawal", "rajma with rice"],
    category: "rice_grain",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 350, // 200g rajma + 150g rice
    per100g: { calories: 115, proteinG: 4.6, carbsG: 22.5, fatG: 1.0, fiberG: 2.1 }, // ~405 kcal per 350g
    verified: true,
  },
  {
    id: "roti_sabzi_raita",
    name: "Roti Sabzi Raita",
    aliases: ["roti sabzi raita", "roti with sabzi and raita"],
    category: "flatbread",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 330, // 2 rotis (60g) + 150g sabzi + 120g raita
    per100g: { calories: 112, proteinG: 3.4, carbsG: 16.3, fatG: 3.7, fiberG: 2.1 }, // ~370 kcal per plate
    verified: true,
  },
  {
    id: "dal_bhat_tarkari",
    name: "Dal Bhat Tarkari",
    aliases: ["dal bhat tarkari", "dal bhat", "dal bhat with sabzi", "nepali thali"],
    category: "rice_grain",
    defaultUnit: "plate",
    gramsPerDefaultUnit: 450, // 150g rice + 180g dal + 120g tarkari
    per100g: { calories: 98, proteinG: 3.8, carbsG: 18.0, fatG: 1.4, fiberG: 1.8 }, // ~440 kcal per plate
    verified: true,
  },
  // ── FITNESS & HIGH-PROTEIN STAPLES ──────────────────────────────────────
  {
    id: "soya_chunks_dry",
    name: "Soya Chunks (Dry / Raw)",
    aliases: [
      "soya chunks",
      "raw soya chunks",
      "dry soya chunks",
      "soya nuggets",
      "nutrela soya",
      "soya",
    ],
    category: "dal_legume",
    defaultUnit: "gram",
    gramsPerDefaultUnit: 50,
    per100g: { calories: 345, proteinG: 52.0, carbsG: 33.0, fatG: 0.5, fiberG: 13.0 },
    verified: true,
  },
  {
    id: "soya_chunks_boiled",
    name: "Soya Chunks (Boiled / Cooked)",
    aliases: [
      "boiled soya chunks",
      "cooked soya chunks",
      "soaked soya chunks",
      "boiled soya",
    ],
    category: "dal_legume",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 120, proteinG: 18.0, carbsG: 11.0, fatG: 0.2, fiberG: 4.5 },
    verified: true,
  },
  {
    id: "oats_rolled",
    name: "Rolled Oats (Dry)",
    aliases: ["oats", "rolled oats", "quaker oats", "raw oats", "dry oats"],
    category: "rice_grain",
    defaultUnit: "gram",
    gramsPerDefaultUnit: 40,
    per100g: { calories: 375, proteinG: 12.5, carbsG: 67.5, fatG: 6.2, fiberG: 10.0 },
    verified: true,
  },
  {
    id: "paneer_fresh",
    name: "Fresh Paneer (Raw)",
    aliases: ["paneer", "fresh paneer", "raw paneer", "cottage cheese", "paneer block"],
    category: "dairy_accompaniment",
    defaultUnit: "gram",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 268, proteinG: 18.0, carbsG: 4.0, fatG: 20.0, fiberG: 0.0 },
    verified: true,
  },
  {
    id: "egg_whole",
    name: "Whole Egg (Boiled)",
    aliases: ["egg", "boiled egg", "whole egg", "hard boiled egg"],
    category: "meat_egg",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 50,
    per100g: { calories: 148, proteinG: 12.6, carbsG: 0.8, fatG: 10.0, fiberG: 0.0 },
    verified: true,
  },
  {
    id: "egg_white",
    name: "Egg White (Boiled)",
    aliases: ["egg white", "boiled egg white", "egg whites", "anda safedi"],
    category: "meat_egg",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 33,
    per100g: { calories: 52, proteinG: 10.9, carbsG: 0.7, fatG: 0.2, fiberG: 0.0 },
    verified: true,
  },
  {
    id: "chicken_breast_cooked",
    name: "Chicken Breast (Cooked / Grilled)",
    aliases: [
      "chicken breast",
      "grilled chicken breast",
      "cooked chicken breast",
      "boiled chicken breast",
    ],
    category: "meat_egg",
    defaultUnit: "gram",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 165, proteinG: 31.0, carbsG: 0.0, fatG: 3.6, fiberG: 0.0 },
    verified: true,
  },
  {
    id: "whey_isolate",
    name: "Whey Protein Isolate",
    aliases: ["whey", "whey protein", "whey isolate", "protein scoop", "protein powder"],
    category: "dairy_accompaniment",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 30,
    per100g: { calories: 387, proteinG: 83.3, carbsG: 5.0, fatG: 3.3, fiberG: 0.0 },
    verified: true,
  },

  // ── MULTI-CUISINE, STREET & FITNESS STAPLES ───────────────────────────────
  {
    id: "samosa",
    name: "Samosa",
    aliases: [
      "samosa",
      "samosas",
      "aloo samosa",
      "punjabi samosa",
      "fried samosa",
      "samosa with chutney",
    ],
    category: "snack_street",
    defaultUnit: "piece",
    gramsPerDefaultUnit: 80,
    per100g: { calories: 263, proteinG: 4.5, carbsG: 32.0, fatG: 13.0, fiberG: 2.0 },
    verified: true,
  },
  {
    id: "salmon_grilled",
    name: "Grilled Salmon",
    aliases: [
      "salmon",
      "grilled salmon",
      "baked salmon",
      "salmon fillet",
      "fish fillet",
      "grilled fish",
      "cooked salmon",
      "salmon with broccoli",
      "salmon rice broccoli",
    ],
    category: "meat_egg",
    defaultUnit: "piece / fillet",
    gramsPerDefaultUnit: 150,
    per100g: { calories: 205, proteinG: 22.0, carbsG: 0.0, fatG: 13.0, fiberG: 0.0 },
    verified: true,
  },
  {
    id: "avocado_toast",
    name: "Avocado Toast",
    aliases: [
      "avocado toast",
      "avo toast",
      "guacamole toast",
      "avocado on toast",
      "toast with avocado",
      "sourdough avocado toast",
      "eggs avocado toast",
    ],
    category: "snack_street",
    defaultUnit: "slice",
    gramsPerDefaultUnit: 120,
    per100g: { calories: 189, proteinG: 4.5, carbsG: 18.0, fatG: 11.0, fiberG: 4.5 },
    verified: true,
  },
  {
    id: "pasta_arrabbiata",
    name: "Pasta Arrabbiata",
    aliases: [
      "pasta",
      "pasta arrabbiata",
      "penne arrabbiata",
      "spaghetti",
      "tomato pasta",
      "red sauce pasta",
      "pasta in red sauce",
      "cooked pasta",
      "pasta with tomato sauce",
      "penne",
      "tomato basil pasta",
    ],
    category: "rice_grain",
    defaultUnit: "plate / bowl",
    gramsPerDefaultUnit: 260,
    per100g: { calories: 156, proteinG: 5.2, carbsG: 26.0, fatG: 3.5, fiberG: 2.2 },
    verified: true,
  },
  {
    id: "quinoa_cooked",
    name: "Cooked Quinoa",
    aliases: [
      "quinoa",
      "cooked quinoa",
      "boiled quinoa",
      "quinoa bowl",
      "steamed quinoa",
    ],
    category: "rice_grain",
    defaultUnit: "bowl / cup",
    gramsPerDefaultUnit: 185,
    per100g: { calories: 120, proteinG: 4.4, carbsG: 21.3, fatG: 1.9, fiberG: 2.8 },
    verified: true,
  },
  {
    id: "coffee_black",
    name: "Black Coffee",
    aliases: [
      "black coffee",
      "espresso",
      "americano",
      "coffee without milk",
      "black tea",
      "green tea",
      "black coffee / espresso",
      "drip coffee",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "cup",
    gramsPerDefaultUnit: 200,
    per100g: { calories: 2, proteinG: 0.2, carbsG: 0.3, fatG: 0.0, fiberG: 0.0 },
    verified: true,
  },
  {
    id: "smoothie_fruit",
    name: "Fruit / Protein Smoothie",
    aliases: [
      "smoothie",
      "protein smoothie",
      "banana smoothie",
      "fruit smoothie",
      "berry smoothie",
      "shake",
      "protein shake",
      "banana shake",
      "berry protein smoothie",
    ],
    category: "dairy_accompaniment",
    defaultUnit: "glass",
    gramsPerDefaultUnit: 300,
    per100g: { calories: 79, proteinG: 3.0, carbsG: 14.0, fatG: 1.2, fiberG: 1.5 },
    verified: true,
  },
  {
    id: "tofu_grilled",
    name: "Grilled Tofu",
    aliases: [
      "tofu",
      "grilled tofu",
      "pan fried tofu",
      "firm tofu",
      "tofu cubes",
      "baked tofu",
      "cooked tofu",
    ],
    category: "curry_sabzi",
    defaultUnit: "piece / serving",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 100, proteinG: 10.0, carbsG: 2.5, fatG: 5.5, fiberG: 1.0 },
    verified: true,
  },
  {
    id: "edamame_boiled",
    name: "Boiled Edamame",
    aliases: [
      "edamame",
      "boiled edamame",
      "steamed edamame",
      "edamame beans",
      "green soybeans",
    ],
    category: "dal_legume",
    defaultUnit: "bowl / cup",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 125, proteinG: 11.0, carbsG: 9.0, fatG: 5.0, fiberG: 5.0 },
    verified: true,
  },
  {
    id: "broccoli_cooked",
    name: "Steamed / Sautéed Broccoli",
    aliases: [
      "broccoli",
      "steamed broccoli",
      "cooked broccoli",
      "sautéed broccoli",
      "sauteed broccoli",
      "boiled broccoli",
    ],
    category: "curry_sabzi",
    defaultUnit: "bowl / katori",
    gramsPerDefaultUnit: 100,
    per100g: { calories: 40, proteinG: 2.8, carbsG: 6.0, fatG: 0.5, fiberG: 2.6 },
    verified: true,
  },
  {
    id: "chia_seeds",
    name: "Chia Seeds",
    aliases: ["chia seeds", "chia", "sabja seeds"],
    category: "snack_street",
    defaultUnit: "tablespoon / topping",
    gramsPerDefaultUnit: 15,
    per100g: { calories: 490, proteinG: 16.5, carbsG: 42.0, fatG: 28.5, fiberG: 34.4 },
    verified: true,
  },
  {
    id: "mixed_berries",
    name: "Mixed Fresh Berries",
    aliases: [
      "berries",
      "mixed berries",
      "blueberries",
      "strawberries",
      "raspberries",
      "fresh berries",
    ],
    category: "snack_street",
    defaultUnit: "bowl / cup",
    gramsPerDefaultUnit: 80,
    per100g: { calories: 60, proteinG: 0.7, carbsG: 14.0, fatG: 0.3, fiberG: 2.4 },
    verified: true,
  },
];
