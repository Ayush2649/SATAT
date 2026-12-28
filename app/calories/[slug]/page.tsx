import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import GuideShell, { CARD, LINE, MUTED } from "@/components/seo/GuideShell";
import JsonLd from "@/components/seo/JsonLd";
import { FOOD_PAGES, findFoodPage, type FoodPage } from "@/lib/seo/foods";
import { pageMeta } from "@/lib/site";

type Props = { params: { slug: string } };

export const dynamicParams = false;
export const generateStaticParams = () => FOOD_PAGES.map((f) => ({ slug: f.slug }));

export function generateMetadata({ params }: Props): Metadata {
  const f = findFoodPage(params.slug);
  if (!f) return {};
  const n = f.serving(1);
  return pageMeta({
    title: `Calories in ${f.title}: ${n.calories} kcal per ${f.amount(1).slice(2)}`,
    description: `${f.amount(1)} of ${f.title} (${n.grams} g) has about ${n.calories} calories, ${n.protein} g protein, ${n.carbs} g carbs and ${n.fat} g fat. See 2 and 3 servings, and per 100 g.`,
    path: `/calories/${f.slug}`,
  });
}

/** Asked and answered from the same numbers as the table. */
function questions(f: FoodPage) {
  const a = f.serving(1), b = f.serving(2);
  const share = a.calories > 0 ? Math.round((a.protein * 4 * 100) / a.calories) : 0;
  return [
    { q: `How many calories are in ${f.amount(2)} of ${f.title}?`, a: `About ${b.calories} kcal, with ${b.protein} g of protein, ${b.carbs} g of carbs and ${b.fat} g of fat.` },
    { q: `How much protein is in ${f.title}?`, a: `${f.amount(1)} (${a.grams} g) has about ${a.protein} g of protein. That's roughly ${share}% of its calories.` },
    { q: `How many calories are in 100 g of ${f.title}?`, a: `About ${f.per100.calories} kcal per 100 g.` },
  ];
}

export default function FoodCaloriesPage({ params }: Props) {
  const f = findFoodPage(params.slug);
  if (!f) notFound();
  const n = f.serving(1);
  const faq = questions(f);
  const rows = [
    ...[1, 2, 3].map((k) => ({ name: f.amount(k), v: f.serving(k) })),
    { name: "100 g", v: f.per100 },
  ];
  const others = FOOD_PAGES.filter((o) => o.group === f.group && o.slug !== f.slug).slice(0, 8);

  return (
    <GuideShell
      crumbs={[{ name: "SATAT", path: "/" }, { name: "Indian food calories", path: "/calories" }, { name: f.title, path: `/calories/${f.slug}` }]}
      invite={{
        title: "Eating it now?",
        text: "Take a photo in SATAT and it works out the calories for your whole plate, not just one dish.",
        label: "Scan a meal free",
        to: "/dashboard/diet?action=scan",
      }}
    >
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faq.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
        }}
      />
      <div className={f.photo ? "grid items-start gap-8 sm:grid-cols-[1fr_300px]" : ""}>
        <div>
          <h1 className="mt-2 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">Calories in {f.title}</h1>
          <p className={`mt-4 text-base leading-relaxed ${MUTED}`}>
            {f.amount(1)} of {f.title} ({n.grams} g) has about <strong className="text-[#1C1917] dark:text-[#F4F1EA]">{n.calories} calories</strong> and {n.protein} g of protein.
          </p>
          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[["Protein", n.protein], ["Carbs", n.carbs], ["Fat", n.fat], ["Fibre", n.fibre]].map(([name, v]) => (
              <div key={name} className={`${CARD} px-4 py-3`}>
                <dt className={`text-xs ${MUTED}`}>{name}</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums">{v} g</dd>
              </div>
            ))}
          </dl>
        </div>
        {f.photo && (
          <figure>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.photo.src} alt={f.title} width={480} height={360} className="aspect-[4/3] w-full rounded-3xl object-cover" />
            <figcaption className={`mt-2 text-xs ${MUTED}`}>
              Photo: <a href={f.photo.source} rel="noopener noreferrer" target="_blank" className="underline underline-offset-2">{f.photo.artist}</a>,{" "}
              <a href={f.photo.licenseUrl} rel="noopener noreferrer" target="_blank" className="underline underline-offset-2">{f.photo.license}</a>
            </figcaption>
          </figure>
        )}
      </div>

      <section className="mt-12">
        <h2 className="font-serif text-2xl sm:text-3xl">By portion</h2>
        <div className={`${CARD} mt-4 overflow-x-auto`}>
          <table className="w-full text-left text-[15px] tabular-nums">
            <thead className={`text-xs ${MUTED}`}>
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold sm:px-6">Amount</th>
                {["Calories", "Protein", "Carbs", "Fat"].map((h) => <th key={h} scope="col" className="px-3 py-3 text-right font-semibold last:pr-4 sm:last:pr-6">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ name, v }) => (
                <tr key={name} className={`border-t ${LINE}`}>
                  <th scope="row" className="px-4 py-3 font-medium sm:px-6">{name}</th>
                  <td className="whitespace-nowrap px-3 py-3 text-right">{v.calories}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">{v.protein} g</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">{v.carbs} g</td>
                  <td className="whitespace-nowrap px-3 py-3 pr-4 text-right sm:pr-6">{v.fat} g</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={`mt-3 text-sm leading-relaxed ${MUTED}`}>
          An estimate for a typical home portion, based on standard food composition tables. Oil, ghee, recipe and size change the real number.
        </p>
      </section>

      <section className="mt-12">
        <h2 className="font-serif text-2xl sm:text-3xl">Questions</h2>
        <dl className={`mt-3 divide-y divide-[#1C1917]/10 dark:divide-white/10`}>
          {faq.map((x) => (
            <div key={x.q} className="py-4">
              <dt className="font-semibold">{x.q}</dt>
              <dd className={`mt-1 text-[15px] leading-relaxed ${MUTED}`}>{x.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {others.length > 0 && (
        <section className="mt-12">
          <h2 className="font-serif text-2xl sm:text-3xl">{f.group}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {others.map((o) => (
              <li key={o.slug}>
                <Link href={`/calories/${o.slug}`} className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl border ${LINE} px-4 text-[15px] hover:border-[#2D6A4F]`}>
                  <span className="font-medium">{o.title}</span>
                  <span className={`whitespace-nowrap text-sm tabular-nums ${MUTED}`}>{o.serving(1).calories} kcal</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </GuideShell>
  );
}
