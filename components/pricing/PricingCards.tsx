import { PRICING_PLANS } from "@/lib/pricing";
import PlanActions from "@/components/pricing/PlanActions";

export default function PricingCards() {
  return (
    <div className="mt-10 grid gap-5 md:grid-cols-3 md:items-stretch">
      {PRICING_PLANS.map(plan => (
        <article key={plan.id} aria-labelledby={`plan-${plan.id}`}
          className={`rise-in relative flex flex-col rounded-3xl p-6 ${plan.featured
            ? "border-2 border-[#2D6A4F] dark:border-[#34D399] bg-[#FCFBF9] dark:bg-[#141916] shadow-[0_16px_40px_rgba(45,106,79,0.16)]"
            : "border border-[#1C1917]/10 dark:border-white/10 bg-[#FCFBF9] dark:bg-[#141916]"}`}>
          {plan.badge && (
            <span className={`absolute -top-3 left-6 rounded-full px-3 py-1 text-xs font-bold ${plan.featured
              ? "bg-[#2D6A4F] text-white"
              : "bg-[#FBBF24] text-[#1A1410]"}`}>{plan.badge}</span>
          )}
          <h2 id={`plan-${plan.id}`} className="font-serif text-2xl font-semibold">{plan.name}</h2>
          <p className="mt-1 text-sm text-[#57534E] dark:text-[#9CA39E]">{plan.tagline}</p>
          <p className="mt-6 flex items-baseline gap-2">
            <span className="font-serif text-4xl font-semibold tracking-tight">{plan.price}</span>
            <span className="text-sm text-[#57534E] dark:text-[#9CA39E]">{plan.period}</span>
          </p>
          <p className="mt-2 min-h-5 text-sm text-[#44403C] dark:text-[#D6D3CC]">
            {plan.strikePrice && (
              <><s className="text-[#57534E] dark:text-[#9CA39E]">{plan.strikePrice}</s><span className="sr-only"> before discount</span>{" "}</>
            )}
            {plan.note}
          </p>
          <div className="mt-auto pt-6"><PlanActions plan={plan} /></div>
        </article>
      ))}
    </div>
  );
}
