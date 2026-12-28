import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";
import { FOOD_PAGES } from "@/lib/seo/foods";
import { EXERCISE_PAGES } from "@/lib/seo/exercises";

/** Every page worth finding in search. Pages marked "don't index" are left out. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    "/",
    "/calories",
    "/exercises",
    "/pricing",
    ...FOOD_PAGES.map((f) => `/calories/${f.slug}`),
    ...EXERCISE_PAGES.filter((e) => e.index).map((e) => `/exercises/${e.id}`),
    "/privacy",
    "/terms",
    "/refunds",
    "/credits",
    "/delete-account",
  ].map((path) => ({ url: absoluteUrl(path) }));
}
