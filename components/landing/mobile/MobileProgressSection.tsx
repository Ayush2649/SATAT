// The month graph from the Today tab, with sample days. A day keeps the streak if anything was logged.
"use client";

import React, { useEffect, useRef, useState } from "react";
import { Flame } from "lucide-react";
import DayRing from "./DayRing";
const FULL = [2, 3, 8, 9, 11, 14, 16, 17, 20, 25, 26, 27, 28, 29, 30, 31], SOME = [1, 4, 5, 10, 12, 15, 18, 21, 22];
const day = (d: number) => (FULL.includes(d) ? [1, 1, 1] : SOME.includes(d) ? [1, d % 3 === 0 ? 1 : 0, d % 2] : [0, 0, 0]);

export default function MobileProgressSection() {
  const card = useRef<HTMLDivElement>(null), [go, setGo] = useState(false);
  useEffect(() => { const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setGo(true); o.disconnect(); } }, { threshold: 0.45 }); if (card.current) o.observe(card.current); return () => o.disconnect(); }, []);
  return (
    <section id="proof" className="py-16 px-4 w-full mx-auto text-center scroll-mt-28">
      <div id="progress" className="relative -top-24 pointer-events-none" aria-hidden="true" />

      {/* Header */}
      <div className="mb-10 text-center">
        <span className="text-xs font-bold tracking-[0.18em] uppercase text-[#2D6A4F] dark:text-[#6EE7B7] block">
          STREAKS THAT ALLOW REST
        </span>
        <h2 className="font-serif text-3xl sm:text-5xl text-[#1C1917] dark:text-[#F4F1EA] mt-2 mb-3 leading-tight">
          Why continuous beats <span className="italic text-[#B8432F]">perfect.</span>
        </h2>
        <p className="text-xs sm:text-sm text-[#57534E] dark:text-[#9CA39E] leading-relaxed max-w-[540px] mx-auto">
          A rest day still counts. Log anything, even one meal or one finished task, and your streak keeps going.
        </p>
      </div>
      <div ref={card} className={`lmonth${go ? " go" : ""}`}>
        <div className="lmonth-top"><h3>December</h3><span><Flame aria-hidden="true" />7 days in a row</span></div>
        <div className="lmonth-grid" role="img" aria-label="December, one ring a day. Most days have something logged and the last 7 in a row are complete">
          {["M", "T", "W", "T", "F", "S", "S"].map((x, i) => <span key={"h" + i}>{x}</span>)}<span />
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => { const [e, m, o] = day(d); return <div key={d} className={d === 31 ? "now" : ""} style={{ "--i": d } as React.CSSProperties}><DayRing e={e} m={m} d={o} day={d} /></div>; })}
        </div>
        <div className="lmonth-key">{[["Eat", "eat"], ["Move", "move"], ["Do", "do"]].map(([l, k]) => <span key={k}><i style={{ background: `var(--${k})` }} />{l}</span>)}</div>
        <div className="lmonth-rest"><DayRing e={1} m={0} d={0} day={10} /><p><b>The 10th was a rest day.</b> Meals were logged, so the streak kept going.</p></div>
      </div>
    </section>
  );
}
