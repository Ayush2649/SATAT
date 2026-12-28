import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import Link from "next/link";
import { BackToAppLink, PublicPageHeader } from "@/components/PublicPageNav";
import { DISH_PHOTO_CREDITS } from "@/lib/diet/dishPhotos";
import exerciseIndex from "@/lib/workouts/data/exercise-guide-index.json";

export const metadata: Metadata = pageMeta({
  title: "Photo credits · SATAT",
  description: "Who took the dish and exercise photos used in SATAT, and their licences.",
  path: "/credits",
});

interface ExerciseCreditEntry {
  name: string;
  credit?: { text: string; href: string; license: string; licenseHref: string };
}

const EXERCISE_DRAWINGS = (exerciseIndex as ExerciseCreditEntry[]).filter((e) => e.credit);

const linkClass = "underline underline-offset-2 hover:text-[#1C1917] dark:hover:text-white";

export default function CreditsPage() {
  return (
    <main className="min-h-dvh bg-[#F6F3EC] dark:bg-[#0A0D0B] text-[#1C1917] dark:text-[#F4F1EA]">
      <div className="mx-auto max-w-2xl px-5 py-10 sm:py-14">
        <PublicPageHeader />
        <h1 className="mt-6 font-serif text-3xl sm:text-4xl tracking-tight">Photo credits</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
          SATAT shows photos of dishes and exercises taken and shared by other people under free licences. Thank you to
          everyone listed here. Photos were cropped and resized to fit the app.
        </p>

        <section className="mt-10">
          <h2 className="text-lg font-bold">Exercise photos</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
            Exercise photos and steps come from{" "}
            <a href="https://github.com/yuhonas/free-exercise-db" target="_blank" rel="noopener noreferrer" className={linkClass}>
              free-exercise-db
            </a>
            , released into the public domain. The drawings below come from{" "}
            <a href="https://wger.de" target="_blank" rel="noopener noreferrer" className={linkClass}>
              wger
            </a>
            .
          </p>
          <ul className="mt-3 space-y-2 text-sm text-[#44403C] dark:text-[#D6D3CC]">
            {EXERCISE_DRAWINGS.map((e) => (
              <li key={e.name}>
                <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EA]">{e.name}:</span>{" "}
                <a href={e.credit!.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
                  {e.credit!.text}
                </a>
                {", "}
                <a href={e.credit!.licenseHref} target="_blank" rel="noopener noreferrer" className={linkClass}>
                  {e.credit!.license}
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-bold">Dish photos</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
            From Wikipedia and Wikimedia Commons. Each links to its original page.
          </p>
          <ul className="mt-4 divide-y divide-[#1C1917]/10 dark:divide-white/10 text-sm">
            {DISH_PHOTO_CREDITS.map((c) => (
              <li key={c.id} className="py-3">
                <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EA]">{c.dishes.join(", ")}</p>
                <p className="mt-0.5 text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
                  <a href={c.source} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    {c.title}
                  </a>{" "}
                  by {c.artist}
                  {", "}
                  {c.licenseUrl ? (
                    <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                      {c.license}
                    </a>
                  ) : (
                    c.license
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-bold">Welcome tour</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#57534E] dark:text-[#9CA39E]">
            <a href="https://commons.wikimedia.org/wiki/File:The_Sunrise_of_Yoga_at_Goa.jpg" target="_blank" rel="noopener noreferrer" className={linkClass}>
              The Sunrise of Yoga at Goa
            </a>{" "}
            by Rohit Kumar Batra,{" "}
            <a href="https://creativecommons.org/licenses/by-sa/4.0" target="_blank" rel="noopener noreferrer" className={linkClass}>
              CC BY-SA 4.0
            </a>
            , recoloured.
          </p>
        </section>

        <nav aria-label="Legal" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#1C1917]/10 dark:border-white/10 pt-6 text-sm font-semibold">
          <Link href="/privacy" className="min-h-11 inline-flex items-center underline underline-offset-4">Privacy Policy</Link>
          <Link href="/terms" className="min-h-11 inline-flex items-center underline underline-offset-4">Terms of Service</Link>
          <BackToAppLink />
        </nav>
      </div>
    </main>
  );
}
