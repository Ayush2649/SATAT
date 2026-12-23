import { cardClass } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

const BAR = "rounded-full bg-[#1C1917]/[0.08] dark:bg-white/[0.08]";

/** Holds the plan card's place while the plan and this month's usage load. */
export default function PlanSettingsSkeleton() {
  return (
    <div role="status" aria-label="Loading your plan" className={cn(cardClass({ size: "md" }), "p-5 space-y-4 animate-pulse")}>
      <div className="flex items-center justify-between">
        <div className={`${BAR} h-5 w-24`} />
        <div className={`${BAR} h-6 w-12`} />
      </div>
      <div className="space-y-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i}>
            <div className="flex h-4 items-center justify-between"><div className={`${BAR} h-3 w-24`} /><div className={`${BAR} h-3 w-20`} /></div>
            <div className={`${BAR} mt-1.5 h-1.5`} />
          </div>
        ))}
      </div>
      <div className="pt-3 border-t border-[#1C1917]/[0.05] dark:border-white/[0.06]"><div className={`${BAR} h-11`} /></div>
    </div>
  );
}
