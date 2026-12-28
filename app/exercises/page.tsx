import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import GuideShell, { LINE, MUTED } from "@/components/seo/GuideShell";
import { EXERCISE_GROUPS, EXERCISE_PAGES, muscleName } from "@/lib/seo/exercises";
import { pageMeta } from "@/lib/site";

const HOME = EXERCISE_PAGES.filter((e) => e.home).length;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const metadata: Metadata = pageMeta({
  title: `${EXERCISE_PAGES.length} Exercises by Muscle, With Steps for Home & Gym`,
  description: `How to do ${EXERCISE_PAGES.length} exercises, grouped by muscle. ${HOME} need no equipment. Clear steps, with photos and videos for many of them.`,
  path: "/exercises",
});

export default function ExercisesPage() {
  return (
    <GuideShell
      crumbs={[{ name: "SATAT", path: "/" }, { name: "Exercise guides", path: "/exercises" }]}
      invite={{
        title: "Turn these into a plan",
        text: "Tell SATAT your goal, your time and your equipment. It builds the workout, and your next weights follow what you lifted last time.",
        label: "Build my plan free",
        to: "/dashboard/workout",
      }}
    >
      <h1 className="mt-2 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">Exercise guides</h1>
      <p className={`mt-4 max-w-2xl text-base leading-relaxed ${MUTED}`}>
        {EXERCISE_PAGES.length} exercises for home and gym, grouped by the muscle they work. {HOME} of them need no equipment at all.
      </p>
      <nav aria-label="Muscles" className="mt-6 flex flex-wrap gap-2">
        {EXERCISE_GROUPS.map((g, i) => (
          <a key={g.name} href={`#group-${i}`} className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full border ${LINE} px-4 text-sm font-medium hover:border-[#2D6A4F]`}>{capital(muscleName(g.name))}</a>
        ))}
      </nav>
      {EXERCISE_GROUPS.map((g, i) => (
        <section key={g.name} id={`group-${i}`} className="mt-12 scroll-mt-6">
          <h2 className="font-serif text-2xl sm:text-3xl">{capital(muscleName(g.name))}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {g.exercises.map((e) => (
              <li key={e.id}>
                <Link href={`/exercises/${e.id}`} className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl border ${LINE} px-4 py-2 text-[15px] hover:border-[#2D6A4F]`}>
                  <span className="font-medium">{e.name}</span>
                  {e.equipment && <span className={`whitespace-nowrap text-xs ${MUTED}`}>{e.equipment}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </GuideShell>
  );
}
