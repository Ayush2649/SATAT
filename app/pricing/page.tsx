import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import Link from "next/link";
import { BackToAppLink, PublicPageHeader } from "@/components/PublicPageNav";
import PricingCards from "@/components/pricing/PricingCards";
import ComparisonTable from "@/components/pricing/ComparisonTable";
import TrialExitOffer from "@/components/pricing/TrialExitOffer";
import PlayPlans from "@/components/pricing/PlayPlans";
import { PRICING_FAQ } from "@/lib/pricing";

export const metadata: Metadata = pageMeta({
  title: "SATAT Pricing: Free, or Pro at ₹59 a month",
  description: "Log meals, workouts and bodyweight by hand for free, with no limit. Pro is ₹59 a month or ₹590 a year for more meal photo scans and Orbit coaching.",
  path: "/pricing",
});

export default function PricingPage() {
  return (
    <main className="min-h-dvh bg-[#F6F3EC] dark:bg-[#0A0D0B] text-[#1C1917] dark:text-[#F4F1EA]">
      <div className="mx-auto max-w-5xl px-5 py-10 sm:py-14">
        <PublicPageHeader />
        <PlayPlans />

        <div className="web-only">
        <h1 className="mt-8 font-serif text-3xl sm:text-5xl tracking-tight">Pick your plan</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
          Logging meals, workouts and bodyweight by hand is free on every plan. Pro gives you more AI each month.
        </p>

        <PricingCards />
        <ComparisonTable />

        <section aria-labelledby="faq-heading" className="mt-16">
          <h2 id="faq-heading" className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight">Questions</h2>
          <dl className="mt-6 divide-y divide-[#1C1917]/10 dark:divide-white/10">
            {PRICING_FAQ.map(item => (
              <div key={item.q} className="py-4">
                <dt className="font-semibold">{item.q}</dt>
                <dd className="mt-1 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>
        </div>

        <nav aria-label="More" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#1C1917]/10 dark:border-white/10 pt-6 text-sm font-semibold">
          <Link href="/privacy" className="min-h-11 inline-flex items-center underline underline-offset-4">Privacy Policy</Link>
          <Link href="/terms" className="min-h-11 inline-flex items-center underline underline-offset-4">Terms of Service</Link>
          <Link href="/refunds" className="web-only min-h-11 inline-flex items-center underline underline-offset-4">Refunds</Link>
          <BackToAppLink />
        </nav>
      </div>
      <TrialExitOffer />
    </main>
  );
}
