import React from "react";
import Link from "next/link";
import { MONTHLY_LIMITS } from "@/lib/ai/planLimits";
import { PRO_MONTHLY_INR, PRO_YEARLY_INR } from "@/lib/pricing";
import { HOME_FAQ } from "@/lib/seo/homeFaq";

const MUTED = "text-[#57534E] dark:text-[#B5BDB8]";

const FEATURES = [
  { title: "Count calories from a photo", text: "Works with Indian food: roti, dal, rice, sabzi, dosa, a full thali. You can also type a meal, say it out loud or scan a barcode.", href: "/calories", link: "See calories in Indian food" },
  { title: "Track your workouts", text: "Log sets, kg and reps, with steps and a rest timer. Your next weights follow what you lifted last time.", href: "/exercises", link: "Browse exercise guides" },
  { title: "Plan the rest of your day", text: "Tasks sit next to your meals and workout, so one screen shows what's done and what's left." },
  { title: "Ask Orbit", text: "Your AI coach can see what you logged. Ask what to eat, how last Monday's workout went, or what to do with 20 minutes." },
];

/** What SATAT does and the questions people ask first, in plain words for visitors and for search. */
export default function AboutSatat() {
  return (
    <section id="about" className="mx-auto w-full max-w-[1100px] scroll-mt-28 px-6 py-16 text-left sm:py-24">
      <h2 className="font-serif text-3xl leading-tight text-[#1C1917] dark:text-[#F4F1EA] sm:text-5xl">What you can do with SATAT</h2>
      <div className="mt-8 grid gap-x-12 gap-y-8 sm:mt-10 sm:grid-cols-2">
        {FEATURES.map((f) => (
          <div key={f.title}>
            <h3 className="text-lg font-semibold text-[#1C1917] dark:text-[#F4F1EA]">{f.title}</h3>
            <p className={`mt-1.5 text-[15px] leading-relaxed ${MUTED}`}>{f.text}</p>
            {f.href && (
              <Link href={f.href} className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-[#2D6A4F] underline underline-offset-4 dark:text-[#6EE7B7]">{f.link}</Link>
            )}
          </div>
        ))}
      </div>

      <h2 className="mt-16 font-serif text-3xl leading-tight text-[#1C1917] dark:text-[#F4F1EA] sm:text-4xl">Good to know</h2>
      <div className="mt-4 divide-y divide-[#1C1917]/10 dark:divide-white/10">
        {HOME_FAQ.map((x) => (
          <details key={x.q} className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-semibold text-[#1C1917] dark:text-[#F4F1EA] [&::-webkit-details-marker]:hidden">
              {x.q}
              <span aria-hidden="true" className="text-xl font-normal transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className={`pb-5 text-[15px] leading-relaxed ${MUTED}`}>
              {x.a}
              {x.pro && (
                <span className="web-only"> Pro raises that to {MONTHLY_LIMITS.pro.scan} scans and {MONTHLY_LIMITS.pro.orbit} messages for ₹{PRO_MONTHLY_INR} a month or ₹{PRO_YEARLY_INR} a year, and removes the ads.</span>
              )}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
