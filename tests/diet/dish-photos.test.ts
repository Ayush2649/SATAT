import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import data from "@/lib/diet/data/dish-photos.json";
import { findDishPhoto, resolveMealPhoto, isOldStockPhoto, DISH_PHOTO_CREDITS } from "@/lib/diet/dishPhotos";
import { hasDishMatch } from "@/lib/nutrition/fuel-ui";

const OLD_STOCK = [
  "https://images.unsplash.com/photo-1517673400267-0251440c45dc?auto=format&fit=crop&w=300&q=75",
  "https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=300&q=75",
  "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=300&q=75",
];

describe("dish photos: matching a meal name to its own photo", () => {
  it("finds the dish's own photo, not a category photo", () => {
    expect(findDishPhoto("Pav Bhaji")?.dish).toBe("Pav Bhaji");
    expect(findDishPhoto("Chicken Biryani")?.dish).toBe("Chicken Biryani");
    expect(findDishPhoto("Masala Dosa")?.dish).toBe("Masala Dosa");
    expect(findDishPhoto("Gulab Jamun")?.dish).toBe("Gulab Jamun");
  });

  it("matches other spellings and plurals the app already knows", () => {
    expect(findDishPhoto("alu paratha")?.dish).toBe("Aloo Paratha");
    expect(findDishPhoto("2 chapatis")?.dish).toBe("Plain Roti");
    expect(findDishPhoto("Bananas")?.dish).toBe("Banana");
  });

  it("ignores a meal-slot prefix and amounts", () => {
    expect(findDishPhoto("Breakfast: Masala Dosa")?.dish).toBe("Masala Dosa");
    expect(findDishPhoto("1 bowl Rajma Chawal")?.dish).toBe("Rajma Chawal");
  });

  it("uses the first dish named in a combined meal", () => {
    expect(findDishPhoto("Masala Dosa with Sambar")?.dish).toBe("Masala Dosa");
    expect(findDishPhoto("Rajma Chawal with Salad")?.dish).toBe("Rajma Chawal");
  });

  it("prefers the longer, more specific name at the same spot", () => {
    // "paneer bhurji" beats raw "paneer"; it has no photo, so no photo at all.
    expect(findDishPhoto("Paneer Bhurji with 2 Rotis")).toBeNull();
    expect(findDishPhoto("Egg Curry")).toBeNull();
    expect(findDishPhoto("Palak Paneer")?.dish).toBe("Palak Paneer");
  });

  it("shows no photo rather than a wrong one", () => {
    for (const n of ["Grilled Chicken Breast", "Something unusual", "Dal Tadka", "Mushroom Masala", "", "   "]) {
      expect(findDishPhoto(n), n).toBeNull();
    }
  });

  it("handles the meals the old keyword picker was tested on", () => {
    // Soya, whey and Greek yogurt have no good photo: plain tile, never the almond or curd photo.
    expect(findDishPhoto("50 gms Soyabean")).toBeNull();
    expect(findDishPhoto("Whey Protein Shake with Almond Milk")).toBeNull();
    expect(findDishPhoto("Greek Yogurt with Honey")).toBeNull();
    expect(findDishPhoto("Oats with Milk and Almond")?.dish).toBe("Oatmeal Bowl");
    expect(findDishPhoto("Bowl of fresh curd")?.dish).toBe("Plain Curd");
    expect(findDishPhoto("1 piece boiled corn")?.dish).toBe("Sweet Corn");
    expect(findDishPhoto("Mysterious Superfood Blend")).toBeNull();
  });

  it("does not treat a word inside another word as a match", () => {
    // "corn" must not match "cornflakes"; "tea" must not match "steak".
    expect(findDishPhoto("Steak")).toBeNull();
    expect(findDishPhoto("Cornflakes")?.dish).toBe("Muesli");
  });
});

describe("dish photos: what a meal card shows", () => {
  it("keeps the user's own scanned photo", () => {
    const own = "data:image/jpeg;base64,AAAA";
    expect(resolveMealPhoto("Pav Bhaji", own)).toBe(own);
    expect(resolveMealPhoto("Anything", "https://images.openfoodfacts.org/x.jpg")).toBe("https://images.openfoodfacts.org/x.jpg");
  });

  it("replaces the old stock photos saved with earlier manual meals", () => {
    for (const url of OLD_STOCK) expect(isOldStockPhoto(url)).toBe(true);
    expect(resolveMealPhoto("Pav Bhaji", OLD_STOCK[2])).toBe(findDishPhoto("Pav Bhaji")!.src);
    expect(resolveMealPhoto("Something unusual", OLD_STOCK[1])).toBeNull();
  });

  it("returns null for unknown dishes so the card shows the neutral tile", () => {
    expect(resolveMealPhoto("Something unusual")).toBeNull();
    expect(hasDishMatch("Something unusual")).toBe(false);
    expect(hasDishMatch("Dal Chawal")).toBe(true);
  });
});

describe("dish photos: files and credits", () => {
  const photos = data.photos as Record<string, { file: string; artist: string; license: string; licenseUrl: string; source: string }>;

  it("every photo a dish points to exists, and every file is on disk", () => {
    const missing: string[] = [];
    for (const d of data.dishes as { name: string; photo: string | null }[]) {
      if (d.photo && !photos[d.photo]) missing.push(`${d.name} -> ${d.photo}`);
    }
    for (const p of Object.values(photos)) {
      if (!fs.existsSync(path.join(process.cwd(), "public", p.file))) missing.push(p.file);
    }
    expect(missing).toEqual([]);
  });

  it("every photo has an author, a free licence and a source page", () => {
    for (const [id, p] of Object.entries(photos)) {
      expect(p.artist, id).toBeTruthy();
      expect(p.license, id).toMatch(/^(CC BY|CC BY-SA|CC0|Public domain)/i);
      expect(p.source, id).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:|^https:\/\/en\.wikipedia\.org\/wiki\/File:/);
    }
    expect(DISH_PHOTO_CREDITS.length).toBe(Object.keys(photos).length);
  });

  it("the photo credits page lists the dish photos and the exercise sources", () => {
    const page = fs.readFileSync(path.join(process.cwd(), "app/credits/page.tsx"), "utf8");
    expect(page).toContain("DISH_PHOTO_CREDITS");
    expect(page).toContain("free-exercise-db");
    expect(page).toContain("wger");
  });

  it("Settings links to the photo credits page", () => {
    const settings = fs.readFileSync(path.join(process.cwd(), "components/settings/AccountPrivacySettings.tsx"), "utf8");
    expect(settings).toContain('href="/credits"');
  });
});

describe("dish photos: wired into every meal list", () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");
  it("no screen uses the old keyword photo picker", () => {
    for (const f of ["components/diet/DietPage.tsx", "components/diet/VoiceMealModal.tsx", "components/diet/MealScannerModal.tsx", "components/dashboard/HomeView.tsx"]) {
      expect(read(f), f).not.toContain("resolveDishThumbnail");
    }
  });

  it("manual meals no longer save a stock photo address", () => {
    expect(read("components/diet/DietPage.tsx")).not.toMatch(/photoUrl:\s*matchedPhoto/);
  });

  it("meal photos use the shared MealPhoto tile", () => {
    expect(read("components/diet/DietPage.tsx").match(/<MealPhoto\b/g)?.length).toBeGreaterThanOrEqual(3);
    expect(read("components/dashboard/HomeView.tsx")).toContain("<MealPhoto");
  });
});
