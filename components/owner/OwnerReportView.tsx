import type { ReactNode } from "react";
import { cardClass } from "@/components/ui/Card";
import type { OwnerReport } from "@/lib/owner/load";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";

const INK = "text-[#1C1917] dark:text-[#F4F1EA]";
const SOFT = "text-[#57534E] dark:text-[#9CA39E]";
const LINE = "border-[#1C1917]/[0.06] dark:border-white/[0.08]";
const DAY_MS = 24 * 60 * 60 * 1000;

// Whole India calendar days, matching how the numbers are counted.
const indiaDay = (t: number) => Math.floor((t + 330 * 60_000) / DAY_MS);
function daysAgo(t: number, now: number): string {
  const days = indiaDay(now) - indiaDay(t);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}
const joined = (t: number, now: number) => new Date(t).toLocaleDateString("en-IN", {
  day: "numeric", month: "short", timeZone: "Asia/Kolkata",
  ...(now - t > 300 * DAY_MS ? { year: "numeric" as const } : {}),
});
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Section({ title, note, className, children }: { title: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <section className={cn(cardClass(), "p-5", className)}>
      <h2 className={cn("text-sm font-bold", INK)}>{title}</h2>
      {note && <p className={cn("mt-1 text-xs leading-relaxed", SOFT)}>{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <div className={cn(cardClass({ size: "sm" }), "p-4")}>
      <dt className={cn("text-xs font-semibold", SOFT)}>{label}</dt>
      <dd>
        <span className={cn("mt-1 block font-serif text-3xl tabular-nums", INK)}>{value}</span>
        <span className={cn("mt-1 block text-xs leading-snug", SOFT)}>{note}</span>
      </dd>
    </div>
  );
}

function DailyBars({ label, days }: { label: string; days: { date: string; count: number }[] }) {
  const max = Math.max(1, ...days.map(d => d.count));
  const total = days.reduce((n, d) => n + d.count, 0);
  return (
    <div>
      <p className={cn("flex items-baseline justify-between text-xs", SOFT)}>
        <span className={cn("font-semibold", INK)}>{label}</span>
        <span className="tabular-nums">{total.toLocaleString("en-IN")} in {days.length} days</span>
      </p>
      <ol className="mt-3 flex items-end gap-1">
        {days.map(d => (
          <li key={d.date} className="min-w-0 flex-1 text-center" aria-label={`${d.date}: ${d.count}`}>
            <span aria-hidden className={cn("block h-4 text-[11px] leading-4 tabular-nums", INK)}>{d.count || ""}</span>
            <span aria-hidden className={cn("flex h-20 items-end border-b", LINE)}>
              <span className="macro-bar-protein w-full rounded-t" style={{ height: `${(d.count / max) * 100}%` }} />
            </span>
            <span aria-hidden className={cn("mt-1 block text-[11px] tabular-nums", SOFT)}>{Number(d.date.slice(8))}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const Rows = ({ items }: { items: { label: string; value: ReactNode }[] }) => (
  <dl className="space-y-2.5">
    {items.map(i => (
      <div key={i.label} className="flex items-baseline justify-between gap-3 text-sm">
        <dt className={SOFT}>{i.label}</dt>
        <dd className={cn("font-semibold tabular-nums", INK)}>{i.value}</dd>
      </div>
    ))}
  </dl>
);

/** Counts and dates only: see the note in lib/owner/report.ts before adding anything. */
export default function OwnerReportView({ report, now }: { report: OwnerReport; now: number }) {
  const { people, cameBack, ai, plans, sources, rows, daily } = report;
  const empty = people.total === 0;
  return (
    <div className="w-full space-y-6 py-1 animate-fade-in">
      <header>
        <h1 className={cn("page-title font-serif text-2xl tracking-tight sm:text-3xl", INK)}>How SATAT is being used</h1>
        <p className={cn("page-description mt-1 text-xs", SOFT)}>
          Only you can open this page. Your own account isn&apos;t counted, and it never shows what people log.
        </p>
      </header>

      {empty ? (
        <div className={cn(cardClass({ tone: "dashed" }), "p-6 text-sm", SOFT)}>No one else has signed in yet. Numbers appear here once they do.</div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="People" value={people.total} note={`${people.newThisWeek} joined in the last 7 days`} />
            <Tile label="Opened today" value={people.activeToday} note={`${people.activeThisWeek} in the last 7 days`} />
            <Tile label="Came back after a week" value={cameBack.eligible ? <>{cameBack.returned}<span className={cn("text-lg", SOFT)}> of {cameBack.eligible}</span></> : "–"}
              note={cameBack.eligible ? "opened SATAT 7 or more days after joining" : "nobody joined 7 days ago yet"} />
            <Tile label="Finished setup" value={<>{people.finishedSetup}<span className={cn("text-lg", SOFT)}> of {people.total}</span></>} note="of everyone who signed in" />
          </dl>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Logged each day" note="Workouts include ones synced from a watch." className="lg:col-span-2">
              <div className="grid gap-8 lg:grid-cols-2">
                <DailyBars label="Meals" days={daily.map(d => ({ date: d.date, count: d.meals }))} />
                <DailyBars label="Workouts" days={daily.map(d => ({ date: d.date, count: d.workouts }))} />
              </div>
            </Section>

            <Section title="AI requests" note={`${plural(report.atLimit, "person has", "people have")} reached a limit this month.`}>
              <table className="w-full text-sm">
                <thead>
                  <tr className={cn("text-xs", SOFT)}>
                    <th scope="col" className="pb-2 text-left font-semibold">Feature</th>
                    <th scope="col" className="pb-2 text-right font-semibold">Today</th>
                    <th scope="col" className="pb-2 text-right font-semibold">This month</th>
                  </tr>
                </thead>
                <tbody>
                  {ai.map(a => (
                    <tr key={a.feature} className={cn("border-t", LINE)}>
                      <th scope="row" className={cn("py-2 text-left font-normal", SOFT)}>{sentence(a.label)}</th>
                      <td className={cn("py-2 text-right font-semibold tabular-nums", INK)}>{a.today.toLocaleString("en-IN")}</td>
                      <td className={cn("py-2 text-right font-semibold tabular-nums", INK)}>{a.month.toLocaleString("en-IN")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <div className="space-y-6">
              <Section title="Plans">
                <Rows items={[
                  { label: "On Pro", value: plans.paid },
                  { label: "On a free trial now", value: plans.trial },
                  { label: "Have used their trial or bought Pro", value: plans.trialsStarted },
                ]} />
              </Section>
              <Section title="Where they heard about SATAT">
                {sources.length ? <Rows items={sources.map(s => ({ label: s.label, value: s.count }))} /> : <p className={cn("text-sm", SOFT)}>Nobody has finished setup yet.</p>}
              </Section>
            </div>
          </div>

          <Section title="People" note={`${rows.length < people.total ? `The ${rows.length} who opened SATAT most recently. ` : ""}Each ID is the end of the account's ID in Firebase. AI means requests this month.`}>
            <ul>
              {rows.map(r => (
                <li key={r.id} className={cn("border-t py-3 first:border-t-0 first:pt-0 last:pb-0", LINE)}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className={cn("font-semibold tabular-nums", INK)}>
                      {r.shortId}
                      {r.plan !== "Free" && <span className="ml-2 text-xs font-bold text-[#2D6A4F] dark:text-[#34D399]">{r.plan}</span>}
                      {!r.setup && <span className={cn("ml-2 text-xs font-normal", SOFT)}>setup not finished</span>}
                    </span>
                    <span className={cn("shrink-0 text-xs", SOFT)}>Opened {daysAgo(r.openedAt, now)}</span>
                  </div>
                  <p className={cn("mt-1 text-xs tabular-nums", SOFT)}>
                    Joined {joined(r.joinedAt, now)} · {plural(r.meals, "meal")} · {plural(r.workouts, "workout")} · {r.aiThisMonth} AI
                  </p>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}
