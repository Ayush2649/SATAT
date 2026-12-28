import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import GuideShell, { CARD, LINE, MUTED } from "@/components/seo/GuideShell";
import { FOOD_GROUPS, FOOD_PAGES } from "@/lib/seo/foods";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "Indian Food Calories Chart: Roti, Rice, Dal, Dosa & More",
  description: `Calories and protein in ${FOOD_PAGES.length} Indian foods, per piece, katori or plate. Roti, rice, dal, paneer, dosa, idli, biryani and more.`,
  path: "/calories",
});

export default function CaloriesPage() {
  return (
    <GuideShell
      crumbs={[{ name: "SATAT", path: "/" }, { name: "Indian food calories", path: "/calories" }]}
      invite={{
        title: "Don't want to look it up every time?",
        text: "Take a photo of your plate in SATAT. It names the dishes and adds up the calories and protein for you.",
        label: "Scan a meal free",
        to: "/dashboard/diet?action=scan",
      }}
    >
      <h1 className="mt-2 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">Calories in Indian food</h1>
      <p className={`mt-4 max-w-2xl text-base leading-relaxed ${MUTED}`}>
        Calories and protein in {FOOD_PAGES.length} everyday foods, for the amount you actually eat: one roti, one katori of dal, one plate of biryani. Tap a food for carbs, fat and bigger portions.
      </p>

      <nav aria-label="Food groups" className="mt-6 flex flex-wrap gap-2">
        {FOOD_GROUPS.map((g, i) => (
          <a key={g.name} href={`#group-${i}`} className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full border ${LINE} px-4 text-sm font-medium hover:border-[#2D6A4F]`}>{g.name}</a>
        ))}
      </nav>

      {FOOD_GROUPS.map((g, i) => (
        <section key={g.name} id={`group-${i}`} className="mt-12 scroll-mt-6">
          <h2 className="font-serif text-2xl sm:text-3xl">{g.name}</h2>
          <div className={`${CARD} mt-4 overflow-hidden`}>
            <table className="w-full text-left text-[15px]">
              <thead className={`text-xs ${MUTED}`}>
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold sm:px-6">Food</th>
                  <th scope="col" className="px-2 py-3 text-right font-semibold">Calories</th>
                  <th scope="col" className="py-3 pl-2 pr-4 text-right font-semibold sm:pr-6">Protein</th>
                </tr>
              </thead>
              <tbody>
                {g.foods.map((f) => {
                  const n = f.serving(1);
                  return (
                    <tr key={f.slug} className={`border-t ${LINE}`}>
                      <th scope="row" className="px-4 py-2 font-medium sm:px-6">
                        <Link href={`/calories/${f.slug}`} className="block py-1 underline-offset-4 hover:underline">
                          {f.title}
                          <span className={`block text-xs font-normal ${MUTED}`}>{f.amount(1)}, {n.grams} g</span>
                        </Link>
                      </th>
                      <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{n.calories} kcal</td>
                      <td className="whitespace-nowrap py-2 pl-2 pr-4 text-right tabular-nums sm:pr-6">{n.protein} g</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <p className={`mt-8 text-sm leading-relaxed ${MUTED}`}>
        These are estimates for typical home portions, based on standard food composition tables. Oil, ghee, recipe and portion size all change the real number.
      </p>
    </GuideShell>
  );
}
