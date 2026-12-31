// One ordinary day on the phone home page, told through what the person says and what gets logged.
// The ring that stays at the top fills as you scroll through the day.
"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ArrowDown } from "lucide-react";
import { OrbitMark } from "@/components/orbit/OrbitMark";
import type { OrbitMood } from "@/components/orbit/OrbitHalo";
import DayRing from "./DayRing";

type State = { say: string; eat: number; move: number; do: number };
const STATES: State[] = [
  { say: "Nothing logged yet", eat: 0, move: 0, do: 0 },
  { say: "Breakfast is in", eat: 1, move: 0, do: 0 },
  { say: "First task done", eat: 1, move: 0, do: 1 },
  { say: "Lunch is in", eat: 2, move: 0, do: 1 },
  { say: "Workout done in 20 minutes", eat: 2, move: 1, do: 1 },
  { say: "Dinner is in", eat: 3, move: 1, do: 1 },
  { say: "Day complete", eat: 3, move: 1, do: 2 },
];
const Tick = () => <span className="lday-tick"><Check strokeWidth={3} aria-hidden="true" /></span>;
const Me = ({ children }: { children: React.ReactNode }) => <p className="lday-me">{children}</p>;
const Orbit = ({ children, mood }: { children: React.ReactNode; mood: OrbitMood }) => <div className="lday-orbit"><OrbitMark size={42} mood={mood} /><p>{children}</p></div>;

type Area = "eat" | "move" | "do";
function Moment({ on, time, area, children }: { on: boolean; time: [string, string]; area: Area; children: React.ReactNode }) {
  return (
    <li className={on ? "on" : ""} style={{ "--c": `var(--${area})` } as React.CSSProperties}>
      <time>{time[0]}<small>{time[1]}</small></time>
      <i className="lday-line" aria-hidden="true" />
      <div className="lday-what">{children}</div>
    </li>
  );
}
const SETS = [
  { photo: "/exercises/dumbbell-bench-press/0.webp", name: "Bench press" },
  { photo: "/exercises/one-arm-dumbbell-row/0.webp", name: "One arm row" },
  { photo: "/exercises/dumbbell-shoulder-press/0.webp", name: "Shoulder press" },
];

export default function MobileProblemSection() {
  const [at, setAt] = useState(0), [stuck, setStuck] = useState(false), list = useRef<HTMLOListElement>(null), bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const read = () => { setStuck(!!bar.current && bar.current.getBoundingClientRect().top < 86); setAt(Array.from(list.current?.children ?? []).filter((li) => li.getBoundingClientRect().top < window.innerHeight * 0.6).length); };
    read(); window.addEventListener("scroll", read, { passive: true }); window.addEventListener("resize", read);
    return () => { window.removeEventListener("scroll", read); window.removeEventListener("resize", read); };
  }, []);
  const s = STATES[at], done = at === 6;
  return (
    <section id="rhythm" className="lday scroll-mt-28">
      <div id="problem" className="relative -top-24 pointer-events-none" aria-hidden="true" />
      <div className="lday-head">
        <span className="text-xs font-semibold uppercase tracking-widest text-[#B8432F] dark:text-[#F87171]">ONE DAY WITH SATAT</span>
        <h2 className="font-serif text-3xl text-[#1C1917] dark:text-[#F4F1EA] mt-2 leading-tight">An ordinary day, start to finish.</h2>
        <p className="text-sm text-[#57534E] dark:text-[#9CA39E] leading-relaxed mt-3">A sample day with a late call in it. Scroll and watch the ring fill.</p>
      </div>
      <div ref={bar} className={`lday-bar${stuck ? " stuck" : ""}`}>
        <span className="lday-ring"><DayRing e={s.eat / 3} m={s.move} d={s.do / 2} width={5} />{done && <Check strokeWidth={3} aria-hidden="true" />}</span>
        <div><b key={at}>{s.say}</b><p>{([["Eat", "eat", s.eat, 3], ["Move", "move", s.move, 1], ["Do", "do", s.do, 2]] as [string, Area, number, number][]).map(([label, k, v, of]) => <span key={k}><i style={{ background: `var(--${k})` }} />{label} {v}/{of}</span>)}</p></div>
      </div>
      <ol ref={list}>
        <Moment on={at >= 1} time={["8:10", "am"]} area="eat">
          <Me>2 eggs and chai</Me>
          <div className="lday-row"><img src="/dishes/boiled-egg.webp" width={480} height={360} loading="lazy" alt="Boiled egg" /><img src="/dishes/masala-chai.webp" width={480} height={360} loading="lazy" alt="Masala chai" /><p><b>Breakfast</b>246 kcal, 15 g protein</p><Tick /></div>
        </Moment>
        <Moment on={at >= 2} time={["11:30", "am"]} area="do"><div className="lday-row lday-task"><Tick /><p><b><s>Send the invoice</s></b>Work</p></div></Moment>
        <Moment on={at >= 3} time={["1:15", "pm"]} area="eat">
          <figure className="lday-photo"><img src="/dishes/north-indian-thali.webp" width={480} height={360} loading="lazy" alt="North Indian thali with dal, sabzi, rice and roti" /><figcaption><p><b>North Indian thali</b>720 kcal, 28 g protein</p><Tick /></figcaption></figure>
          <p className="lday-note">One photo. The dishes are named and added up, and you can fix anything that looks off.</p>
        </Moment>
        <Moment on={at >= 4} time={["6:40", "pm"]} area="move">
          <Me>Call ran late. I have 20 minutes.</Me>
          <Orbit mood={at >= 4 ? "encouraging" : "listening"}>Then do these three. The rest can wait.</Orbit>
          <div className="lday-sets">{SETS.map((x) => <div key={x.name}><img src={x.photo} width={600} height={400} loading="lazy" alt="" /><b>{x.name}</b><Tick /></div>)}</div>
        </Moment>
        <Moment on={at >= 5} time={["9:00", "pm"]} area="eat">
          <Me>What should I have for dinner?</Me>
          <Orbit mood={at >= 5 ? "happy" : "listening"}>You have 28 g of protein to go. Palak paneer, 2 rotis and curd will cover it.</Orbit>
          <figure className="lday-photo wide"><img src="/dishes/palak-paneer.webp" width={480} height={360} loading="lazy" alt="Palak paneer with rice and raita" /></figure>
        </Moment>
        <Moment on={at >= 6} time={["10:15", "pm"]} area="do">
          <div className="lday-row lday-task"><Tick /><p><b><s>Read 20 pages</s></b>Personal</p></div>
          <div className="lday-end"><h3>That’s one full day.</h3><p>Each day you finish becomes one ring in your month.</p><button type="button" className="press" onClick={() => document.getElementById("proof")?.scrollIntoView({ behavior: "smooth" })}>See a full month<ArrowDown aria-hidden="true" /></button></div>
        </Moment>
      </ol>
    </section>
  );
}
