import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import GuideShell, { CARD, LINE, MUTED } from "@/components/seo/GuideShell";
import { EXERCISE_PAGES, findExercisePage, muscleName, similarExercises } from "@/lib/seo/exercises";
import { exerciseVideoWatchUrl } from "@/lib/workouts/exerciseGuides";
import { pageMeta } from "@/lib/site";

type Props = { params: { id: string } };

export const dynamicParams = false;
export const generateStaticParams = () => EXERCISE_PAGES.map((e) => ({ id: e.id }));

const list = (xs: string[]) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function generateMetadata({ params }: Props): Metadata {
  const e = findExercisePage(params.id);
  if (!e) return {};
  const works = list(e.muscles.map(muscleName));
  return pageMeta({
    title: `How to Do ${e.name}: Steps and Muscles Worked`,
    description: `${e.name}, step by step. Works your ${works}. ${e.equipment ? `${e.equipment}, ` : ""}${e.level} level${e.guide.video ? ", with a form video" : ""}. Plus similar exercises to try.`,
    path: `/exercises/${e.id}`,
    index: e.index,
  });
}

export default function ExerciseGuidePage({ params }: Props) {
  const e = findExercisePage(params.id);
  if (!e) notFound();
  const { photos, credit, video } = e.guide;
  const facts = [
    ["Works", capital(list(e.muscles.map(muscleName)))],
    ["Also helps", capital(list(e.secondary.map(muscleName)))],
    ["You need", e.equipment],
    ["Level", capital(e.level)],
  ].filter(([, v]) => v);
  const others = similarExercises(e);

  return (
    <GuideShell
      crumbs={[{ name: "SATAT", path: "/" }, { name: "Exercise guides", path: "/exercises" }, { name: e.name, path: `/exercises/${e.id}` }]}
      invite={{
        title: `Add ${e.name} to your workout`,
        text: "Log your sets in SATAT and next time it shows what you did, with a weight and reps to aim for.",
        label: "Start free",
        to: "/dashboard/workout",
      }}
    >
      <h1 className="mt-2 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">How to do {e.name}</h1>

      <dl className="mt-6 grid grid-cols-2 gap-3">
        {facts.map(([name, v]) => (
          <div key={name} className={`${CARD} px-5 py-3`}>
            <dt className={`text-xs ${MUTED}`}>{name}</dt>
            <dd className="mt-0.5 text-[15px] font-semibold">{v}</dd>
          </div>
        ))}
      </dl>

      {photos.length > 0 && (
        <figure className="mt-8">
          <div className={`grid gap-3 ${photos.length > 1 ? "sm:grid-cols-2" : "max-w-xl"}`}>
            {photos.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={src}
                src={src}
                width={600}
                height={400}
                alt={photos.length > 1 ? `${e.name}, ${i === 0 ? "start" : "end"} position` : e.name}
                className="aspect-[3/2] w-full rounded-3xl bg-white object-contain"
              />
            ))}
          </div>
          {credit && (
            <figcaption className={`mt-2 text-xs ${MUTED}`}>
              <a href={credit.href} rel="noopener noreferrer" target="_blank" className="underline underline-offset-2">{credit.text}</a>,{" "}
              <a href={credit.licenseHref} rel="noopener noreferrer" target="_blank" className="underline underline-offset-2">{credit.license}</a>
            </figcaption>
          )}
        </figure>
      )}

      <section className="mt-10">
        <h2 className="font-serif text-2xl sm:text-3xl">Steps</h2>
        <ol className="mt-4 space-y-4">
          {e.steps.map((s, i) => (
            <li key={i} className="flex gap-4">
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2D6A4F] text-sm font-semibold text-white">{i + 1}</span>
              <p className="pt-1 text-base leading-relaxed">{s}</p>
            </li>
          ))}
        </ol>
        {video && (
          <p className="mt-6">
            <a href={exerciseVideoWatchUrl(video)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-[#2D6A4F] underline underline-offset-4 dark:text-[#6EE7B7]">
              Watch a form video on YouTube
            </a>
          </p>
        )}
        <p className={`mt-4 text-sm leading-relaxed ${MUTED}`}>
          General guidance, not medical advice. Start light, and stop if something hurts.
        </p>
      </section>

      {others.length > 0 && (
        <section className="mt-12">
          <h2 className="font-serif text-2xl sm:text-3xl">Similar exercises</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {others.map((o) => (
              <li key={o.id}>
                <Link href={`/exercises/${o.id}`} className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl border ${LINE} px-4 py-2 text-[15px] hover:border-[#2D6A4F]`}>
                  <span className="font-medium">{o.name}</span>
                  {o.equipment && <span className={`whitespace-nowrap text-xs ${MUTED}`}>{o.equipment}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </GuideShell>
  );
}
