import { existsSync } from "fs";
import { join } from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { metadata as home } from "@/app/page";
import { metadata as pricing } from "@/app/pricing/page";
import { metadata as privacy } from "@/app/privacy/page";
import { metadata as terms } from "@/app/terms/page";
import { metadata as refunds } from "@/app/refunds/page";
import { metadata as credits } from "@/app/credits/page";
import { metadata as deleteAccount } from "@/app/delete-account/page";
import { metadata as calories } from "@/app/calories/page";
import { metadata as exercises } from "@/app/exercises/page";
import FoodPage, { generateMetadata as foodMeta } from "@/app/calories/[slug]/page";
import ExercisePage, { generateMetadata as exerciseMeta } from "@/app/exercises/[id]/page";
import JsonLd from "@/components/seo/JsonLd";
import { INDIAN_FOOD_DATABASE } from "@/lib/ai/nutrition/database";
import { EXERCISE_LIST } from "@/lib/workouts/exerciseGuides";
import { EXERCISE_PAGES, similarExercises } from "@/lib/seo/exercises";
import { FOOD_GROUPS, FOOD_PAGES, findFoodPage } from "@/lib/seo/foods";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/site";

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }), signIn: vi.fn() }));

const paths = sitemap().map((x) => x.url.replace(SITE_URL, "") || "/");
const canonical = (m: { alternates?: unknown }) => (m.alternates as { canonical?: string } | undefined)?.canonical;
const publicFile = (p: string) => existsSync(join(process.cwd(), "public", p));

describe("one main address", () => {
  it("is https with no trailing slash and never a vercel.app address", () => {
    expect(SITE_URL).toMatch(/^https:\/\/[^/]+$/);
    expect(SITE_URL).not.toContain("vercel.app");
  });

  it("every public page names itself as the main copy", () => {
    const pages: [string, { alternates?: unknown }][] = [["/", home], ["/pricing", pricing], ["/privacy", privacy], ["/terms", terms], ["/refunds", refunds], ["/credits", credits], ["/delete-account", deleteAccount], ["/calories", calories], ["/exercises", exercises]];
    for (const [path, m] of pages) {
      expect(canonical(m)).toBe(path);
      expect(paths).toContain(path);
    }
  });
});

describe("robots and sitemap", () => {
  it("keeps signed-in pages out and points to the sitemap", () => {
    const r = robots();
    expect(r.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    expect(r.rules).toMatchObject({ disallow: ["/dashboard", "/onboarding", "/api"] });
    for (const p of paths) expect(p).not.toMatch(/^\/(dashboard|onboarding|api|login|signin)/);
  });

  it("lists every page once, and leaves out thin exercise pages", () => {
    expect(new Set(paths).size).toBe(paths.length);
    for (const f of FOOD_PAGES) expect(paths).toContain(`/calories/${f.slug}`);
    for (const e of EXERCISE_PAGES) expect(paths.includes(`/exercises/${e.id}`)).toBe(e.index);
    expect(EXERCISE_PAGES.filter((e) => e.index).length).toBeGreaterThan(150);
  });
});

describe("titles and descriptions", () => {
  const all = [
    { title: SITE_TITLE, description: SITE_DESCRIPTION },
    ...[pricing, privacy, terms, refunds, credits, deleteAccount, calories, exercises],
    ...FOOD_PAGES.map((f) => foodMeta({ params: { slug: f.slug } })),
    ...EXERCISE_PAGES.map((e) => exerciseMeta({ params: { id: e.id } })),
  ].map((m) => ({ title: String(m.title), description: String(m.description) }));

  it("are all different", () => {
    expect(new Set(all.map((m) => m.title)).size).toBe(all.length);
    expect(new Set(all.map((m) => m.description)).size).toBe(all.length);
  });

  it("have no gaps in the wording and fit in a search result", () => {
    for (const { title, description } of all) {
      expect(`${title} ${description}`).not.toMatch(/undefined|null|NaN| {2}| ,|\bWorks your \./);
      expect(title.length).toBeLessThanOrEqual(90);
      expect(description.length).toBeGreaterThan(50);
      expect(description.length).toBeLessThanOrEqual(230);
    }
  });
});

describe("food pages", () => {
  it("use the app's own numbers", () => {
    const roti = INDIAN_FOOD_DATABASE.find((f) => f.id === "roti_plain")!;
    const page = findFoodPage("roti")!;
    expect(page.serving(1).calories).toBe(Math.round((roti.per100g.calories * roti.gramsPerDefaultUnit) / 100));
    expect(page.amount(1)).toBe("1 piece");
    expect(page.amount(2)).toBe("2 pieces");
  });

  it("have calories that match their protein, carbs and fat", () => {
    for (const f of FOOD_PAGES) {
      const { calories: kcal, protein, carbs, fat } = f.per100;
      expect(Math.abs(protein * 4 + carbs * 4 + fat * 9 - kcal), f.slug).toBeLessThanOrEqual(Math.max(6, kcal * 0.08));
    }
  });

  it("have clean addresses, a group, and photos that exist with a credit", () => {
    expect(new Set(FOOD_PAGES.map((f) => f.slug)).size).toBe(FOOD_PAGES.length);
    expect(FOOD_GROUPS.flatMap((g) => g.foods)).toHaveLength(FOOD_PAGES.length);
    for (const f of FOOD_PAGES) {
      expect(f.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      if (!f.photo) continue;
      expect(publicFile(f.photo.src), f.photo.src).toBe(true);
      const html = renderToStaticMarkup(React.createElement(FoodPage, { params: { slug: f.slug } }));
      expect(html).toContain(f.photo.licenseUrl.replace(/&/g, "&amp;"));
    }
    expect(FOOD_PAGES.filter((f) => f.photo).length).toBeGreaterThan(25);
  });
});

describe("exercise pages", () => {
  it("cover every exercise in the app", () => {
    expect(EXERCISE_PAGES).toHaveLength(EXERCISE_LIST.length);
  });

  it("show the steps, real photos and working links", () => {
    for (const e of EXERCISE_PAGES) {
      expect(e.steps.length, e.id).toBeGreaterThan(0);
      for (const p of e.guide.photos) expect(publicFile(p), p).toBe(true);
      const others = similarExercises(e);
      expect(others.map((o) => o.id)).not.toContain(e.id);
      for (const o of others) expect(o.index).toBe(true);
    }
    const html = renderToStaticMarkup(React.createElement(ExercisePage, { params: { id: "barbell-bench-press-medium-grip" } }));
    expect(html).toContain("How to do Bench Press");
    expect(html).toContain("start position");
  });
});

describe("facts for search engines", () => {
  it("cannot break out of the script tag", () => {
    const html = renderToStaticMarkup(React.createElement(JsonLd, { data: { name: "</script><b>" } }));
    expect(html.match(/<\/script>/g)).toHaveLength(1);
  });
});
