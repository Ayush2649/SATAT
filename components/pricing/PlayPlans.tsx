import { COMPARISON, PLAY_PRO_NOTE } from "@/lib/pricing";

const LIMITS = COMPARISON.find(g => g.group === "AI each month")!.rows;

/** What the pricing page shows inside the Google Play app: the allowances, with no prices or buttons. */
export default function PlayPlans() {
  return (
    <section aria-labelledby="play-plans" className="play-only mt-8">
      <h2 id="play-plans" className="font-serif text-3xl tracking-tight">Free and Pro</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
        Logging meals, workouts and bodyweight by hand is free. Pro has bigger monthly AI allowances and no ads.
      </p>
      <p className="mt-3 text-[15px] leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">{PLAY_PRO_NOTE}</p>
      <ul className="mt-6 divide-y divide-[#1C1917]/10 dark:divide-white/10 rounded-3xl border border-[#1C1917]/10 dark:border-white/10 bg-[#FCFBF9] dark:bg-[#141916] px-5">
        {LIMITS.map(row => (
          <li key={row.label} className="flex items-baseline justify-between gap-4 py-3 text-sm">
            <span className="font-medium">{row.label}</span>
            <span className="shrink-0 tabular-nums text-[#44403C] dark:text-[#D6D3CC]">Free {row.values[0]} · Pro {row.values[2]}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-[#57534E] dark:text-[#9CA39E]">Allowances are per month.</p>
    </section>
  );
}
