import Link from "next/link";
import { Crown } from "lucide-react";
import type { PlanSummary } from "@/lib/ai/planSummary";
import { formatUntil, type ProStatus } from "@/lib/billing/passes";
import { cardClass } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { PLAY_PRO_NOTE } from "@/lib/pricing";

/** The account's plan and how much of this month's AI allowance is used. */
export default function PlanSettings({ summary, access = null }: { summary: PlanSummary; access?: ProStatus | null }) {
  const isPro = summary.plan === "pro";
  const until = access?.plan === "pro" && access.proUntil ? formatUntil(access.proUntil) : null;
  return (
    <div className={cn(cardClass({ size: "md" }), "p-5 space-y-4")}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Crown className="w-4 h-4 text-[#2D6A4F] dark:text-[#34D399]" aria-hidden />
          <h2 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA]">Your plan</h2>
        </div>
        <span className={`text-xs font-bold px-3 py-1 rounded-full ${isPro
          ? "bg-[#2D6A4F] text-white"
          : "bg-[#EFECE4] dark:bg-[#1C221E] text-[#44403C] dark:text-[#D6D3CC] border border-[#1C1917]/[0.05] dark:border-white/[0.08]"}`}>
          {access?.onTrial ? "Pro trial" : summary.planName}
        </span>
      </div>

      {until && (
        <p className="text-xs text-[#57534E] dark:text-[#9CA39E]">
          {access?.onTrial ? `Your free trial ends on ${until}. Nothing will be charged.` : `Pro is on until ${until}. It does not renew by itself.`}
        </p>
      )}

      <ul className="space-y-3">
        {summary.features.map(f => {
          const pct = f.limit > 0 ? Math.round((f.used / f.limit) * 100) : 0;
          const out = f.left === 0;
          return (
            <li key={f.feature}>
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EA]">{f.label.charAt(0).toUpperCase() + f.label.slice(1)}</span>
                <span className={`tabular-nums ${out ? "font-bold text-[#B8432F] dark:text-[#F0A090]" : "text-[#57534E] dark:text-[#9CA39E]"}`}>
                  {out ? `Limit reached · ${f.used} of ${f.limit}` : `${f.used} of ${f.limit} used`}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-[#1C1917]/[0.08] dark:bg-white/[0.08] overflow-hidden"
                role="progressbar" aria-label={`${f.label} used this month`} aria-valuemin={0} aria-valuemax={f.limit} aria-valuenow={f.used}>
                <div className={`h-full rounded-full ${out ? "bg-[#C94A38]" : "bg-[#2D6A4F] dark:bg-[#34D399]"}`} style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>

      <div className="pt-3 border-t border-[#1C1917]/[0.05] dark:border-white/[0.06] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-xs text-[#57534E] dark:text-[#9CA39E]">
          Allowances reset on {summary.resetsOn}.
          <span className="play-only">{" "}{PLAY_PRO_NOTE}</span>
        </p>
        <Link href="/pricing" className={`web-only inline-flex min-h-11 items-center justify-center rounded-full px-4 text-xs font-bold ${isPro
          ? "text-[#2D6A4F] dark:text-[#34D399] border border-[#2D6A4F]/30 hover:bg-[#2D6A4F]/10"
          : "bg-[#2D6A4F] text-white hover:bg-[#23533D]"}`}>
          {until ? (access?.onTrial ? "Get Pro" : "Add more time") : isPro ? "View plans" : "See Pro"}
        </Link>
      </div>
    </div>
  );
}
