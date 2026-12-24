import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { reviewSections } from "@/lib/workouts/review";

/** Orbit's whole written review, laid out for reading. */
export default function SessionReview({ report }: { report: string }) {
  const sections = reviewSections(report);
  if (sections.length === 0) return null;
  return (
    <section aria-label="Orbit's review" className="bg-[#F6F3EC] rounded-2xl p-4">
      <h4 className="text-xs font-semibold text-[#2D6A4F] dark:text-[#34D399] flex items-center gap-1.5">
        <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Orbit&apos;s review
      </h4>
      <div className="mt-3 space-y-3.5">
        {sections.map((s, i) => (
          <div key={i}>
            {s.title && <h5 className="text-xs font-semibold text-[#1C1917]">{s.title}</h5>}
            {s.lines.map((l, j) => (
              <p
                key={j}
                className={cn("text-xs leading-relaxed text-[#57534E] mt-1", l.bullet && "review-bullet")}
              >
                {l.text}
              </p>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
