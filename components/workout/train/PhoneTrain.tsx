"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Dumbbell, Footprints, History, Mic, Play, Plus, SlidersHorizontal, X } from "lucide-react";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import WeekSteps from "@/components/workout/train/WeekSteps";
import { slotForHour } from "@/lib/nutrition/fuel-ui";
import { plural } from "@/lib/plural";
import { countWord, namesText, type LastWorkout } from "@/lib/workouts/trainHome";
import type { WeekSteps as Week } from "@/lib/workouts/week";
import { workoutPhoto } from "@/lib/workouts/workoutPhoto";
import type { WorkoutTemplate } from "@/types";

/** Orbit's offer is put away for the rest of the day, kept on this device. */
const OFFER_KEY = "satat:train-offer";

interface Props {
  today: string;
  weight: string;
  onWeight: () => void;
  /** The workout to start. */
  next: { name: string; muscles: string; photo: string; why: string | null; exercises: number; minutes: number; planned: boolean };
  /** A workout that is started or half filled in. */
  open: { name: string; photo: string; progress: string; editing: boolean } | null;
  /** Today's finished workout. */
  finished: { name: string; photo: string; facts: string; muscles: string; next: string | null } | null;
  saving: boolean;
  short: { on: boolean; exercises: { name: string }[]; onChange: (on: boolean) => void } | null;
  week: Week | null;
  last: LastWorkout | null;
  others: WorkoutTemplate[];
  planButton: string | null;
  onStart: () => void;
  onContinue: () => void;
  onFinish: () => void;
  onDiscard: () => void;
  onReview: () => void;
  onOpenLast: (id: string) => void;
  onHistory: () => void;
  onAllWorkouts: () => void;
  onPick: (tpl: WorkoutTemplate) => void;
  onPast: () => void;
  onWalk: () => void;
  onBuild: () => void;
  onSay: () => void;
  onPlan: () => void;
}

/** The phone's Train screen: one workout to start, the week, and what happened last time. */
export default function PhoneTrain(p: Props) {
  const hero = p.open ?? p.finished ?? p.next;
  return (
    <div className="td tr">
      <header className="tr-head">
        <h1>Train</h1>
        <button type="button" className="tr-weight press" onClick={p.onWeight} aria-label={`${p.weight}. Log body weight`}>{p.weight}</button>
      </header>

      <section className="td-next tr-hero" aria-label={p.open ? "Workout in progress" : p.finished ? "Today’s workout, done" : "Today’s workout"}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={hero.photo} src={hero.photo} alt="" decoding="async" onError={(e) => { e.currentTarget.style.display = "none"; }} />
        <div>
          {p.open ? (
            <>
              <span>{p.open.editing ? "Not saved yet" : "In progress"}</span>
              <h2>{p.open.name}</h2>
              <p>{p.open.progress}</p>
              <button type="button" className="td-main press" onClick={p.onContinue}><Play aria-hidden="true" />{p.open.editing ? "Keep editing" : "Continue"}</button>
              <p className="tr-quiet">
                <button type="button" className="press" disabled={p.saving} onClick={p.onFinish}>{p.saving ? "Saving…" : p.open.editing ? "Save it" : "Finish now"}</button>
                <button type="button" className="press" disabled={p.saving} onClick={p.onDiscard}>Discard</button>
              </p>
            </>
          ) : p.finished ? (
            <>
              <span>Today</span>
              <h2>Done for today</h2>
              <p>{p.finished.name}{p.finished.facts && <><br />{p.finished.facts}</>}</p>
              {p.finished.next && <p className="tr-why">Next: {p.finished.next}</p>}
              <button type="button" className="td-main tr-soft press" onClick={p.onReview}>See how it went</button>
            </>
          ) : (
            <>
              <span>{p.next.planned ? "Today" : "Suggested for you"}</span>
              <h2>{p.next.name}</h2>
              <p>{p.next.muscles}{p.next.muscles && <br />}{plural(p.next.exercises, "exercise")}, about {p.next.minutes} min</p>
              {p.next.why && <p className="tr-why">{p.next.why}</p>}
              <button type="button" className="td-main press" onClick={p.onStart}><Play aria-hidden="true" />Start workout</button>
            </>
          )}
        </div>
      </section>

      {!p.open && <Offer {...p} />}

      {p.week && (
        <section aria-labelledby="train-week">
          <div className="td-sec">
            <h2 id="train-week">This week</h2>
            <span className="tr-count">{p.week.done > p.week.target ? `${p.week.done} done` : `${p.week.done} of ${p.week.target} done`}</span>
          </div>
          <div className="td-card"><WeekSteps steps={p.week.steps} /></div>
        </section>
      )}

      {p.last && (
        <section aria-labelledby="train-last">
          <div className="td-sec">
            <h2 id="train-last">Last time</h2>
            <button type="button" className="tr-link press" onClick={p.onHistory}>History<ChevronRight aria-hidden="true" /></button>
          </div>
          <button type="button" className="td-card tr-last press press-soft" onClick={() => p.onOpenLast(p.last!.id)}>
            <span><b>{p.last.name}</b><small>{p.last.when}</small></span>
            {p.last.win && <span className="tr-win">{p.last.win}</span>}
          </button>
        </section>
      )}

      {p.others.length > 0 && !p.open && (
        <section aria-labelledby="train-others">
          <div className="td-sec">
            <h2 id="train-others">Other workouts</h2>
            <button type="button" className="tr-link press" onClick={p.onAllWorkouts}>All<ChevronRight aria-hidden="true" /></button>
          </div>
          <ul className="td-card tr-list">
            {p.others.map((tpl) => (
              <li key={tpl.id}>
                <button type="button" className="press press-soft" onClick={() => p.onPick(tpl)} aria-label={`Start ${tpl.name}, ${plural(tpl.exercises.length, "exercise")}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={workoutPhoto(tpl).src} alt="" loading="lazy" decoding="async" />
                  <span><b>{tpl.name}</b><small>{plural(tpl.exercises.length, "exercise")}</small></span>
                  <ChevronRight aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!p.open && (
        <div className="tr-chips">
          <button type="button" className="press" onClick={p.onPast}><History aria-hidden="true" />Log a past workout</button>
          <button type="button" className="press" onClick={p.onWalk}><Footprints aria-hidden="true" />Log a walk or run</button>
          <button type="button" className="press" onClick={p.onSay}><Mic aria-hidden="true" />Say what I did</button>
          <button type="button" className="press" onClick={p.onBuild}><Plus aria-hidden="true" />Build my own</button>
          {p.planButton && <button type="button" className="press" onClick={p.onPlan}><SlidersHorizontal aria-hidden="true" />{p.planButton}</button>}
          {p.others.length === 0 && <button type="button" className="press" onClick={p.onAllWorkouts}><Dumbbell aria-hidden="true" />All workouts</button>}
          {!p.last && <button type="button" className="press" onClick={p.onHistory}><History aria-hidden="true" />History</button>}
        </div>
      )}
    </div>
  );
}

/** Orbit's one offer: a short version before a workout is skipped, food after it is done. */
function Offer({ today, finished, short }: Pick<Props, "today" | "finished" | "short">) {
  const [show, setShow] = useState(false);
  const [hour, setHour] = useState(12);
  const kind = finished ? "after" : "short";
  useEffect(() => {
    setHour(new Date().getHours());
    try { setShow(localStorage.getItem(OFFER_KEY) !== `${today}:${kind}`); } catch { setShow(true); }
  }, [today, kind]);
  if (!show || (!finished && !short)) return null;
  const hide = () => {
    setShow(false);
    try { localStorage.setItem(OFFER_KEY, `${today}:${kind}`); } catch { /* storage unavailable */ }
  };
  const kept = short?.exercises ?? [];
  return (
    <section className="td-tip" aria-label="From Orbit">
      <OrbitHalo size={62} mood={finished || short?.on ? "happy" : "encouraging"} aria-hidden="true" />
      <div>
        {finished ? (
          <>
            <p><b>{finished.muscles ? `${finished.muscles} worked hard.` : "Good work today."}</b> Water and protein now, sleep later.</p>
            <Link href="/dashboard/diet?action=scan" className="press">Log {slotForHour(hour) === "snack" ? "a snack" : slotForHour(hour)}</Link>
          </>
        ) : short!.on ? (
          <>
            <p role="status"><b>Short version ready.</b> I kept {namesText(kept)}. It still counts for your week.</p>
            <button type="button" className="press" onClick={() => short!.onChange(false)}>Use the full one</button>
          </>
        ) : (
          <>
            <p><b>Only 20 minutes?</b> I can keep the {countWord(kept.length)} exercises that matter most today.</p>
            <button type="button" className="press" onClick={() => short!.onChange(true)}>Make it shorter</button>
          </>
        )}
      </div>
      {(finished || !short!.on) && <button type="button" className="td-tip-x press" aria-label="Hide for today" onClick={hide}><X aria-hidden="true" /></button>}
    </section>
  );
}
