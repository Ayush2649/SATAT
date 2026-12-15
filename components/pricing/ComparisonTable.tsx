import { Check } from "lucide-react";
import { COMPARISON, PRICING_PLANS } from "@/lib/pricing";

function Cell({ value }: { value: string }) {
  if (value === "yes") {
    return (
      <>
        <Check aria-hidden className="mx-auto h-5 w-5 text-[#2D6A4F] dark:text-[#34D399]" />
        <span className="sr-only">Included</span>
      </>
    );
  }
  return <span>{value}</span>;
}

export default function ComparisonTable() {
  return (
    <section aria-labelledby="compare-heading" className="mt-16">
      <h2 id="compare-heading" className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight">Compare plans</h2>
      <div className="mt-6 overflow-x-auto rounded-3xl border border-[#1C1917]/10 dark:border-white/10 bg-[#FCFBF9] dark:bg-[#141916]">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-[#1C1917]/10 dark:border-white/10">
              <th scope="col" className="w-[38%] px-3 sm:px-5 py-4 text-left font-semibold">Feature</th>
              {PRICING_PLANS.map(p => (
                <th key={p.id} scope="col" className={`px-1.5 sm:px-3 py-4 text-center font-semibold leading-tight ${p.featured ? "text-[#2D6A4F] dark:text-[#34D399]" : ""}`}>{p.name}</th>
              ))}
            </tr>
          </thead>
          {COMPARISON.map(group => (
            <tbody key={group.group}>
              <tr className="bg-[#F1EDE4] dark:bg-[#1B211D]">
                <th scope="rowgroup" colSpan={4} className="px-3 sm:px-5 py-2 text-left text-xs font-bold uppercase tracking-wider text-[#57534E] dark:text-[#9CA39E]">{group.group}</th>
              </tr>
              {group.rows.map(row => (
                <tr key={row.label} className="border-t border-[#1C1917]/[0.06] dark:border-white/[0.06]">
                  <th scope="row" className="px-3 sm:px-5 py-3 text-left font-medium text-[#1C1917] dark:text-[#F4F1EA]">{row.label}</th>
                  {row.values.map((v, i) => (
                    <td key={i} className="px-1.5 sm:px-3 py-3 text-center tabular-nums text-[#44403C] dark:text-[#D6D3CC]"><Cell value={v} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}
