"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Dumbbell, List, Loader2, Minus, MoreHorizontal, Pencil, PersonStanding, Plus, SkipForward, Trash2, Mic, X } from "lucide-react";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import Sheet from "@/components/ui/Sheet";
import { ExerciseGuideSheet } from "@/components/workout/ExerciseGuide";
import type { Rest } from "@/components/workout/WorkoutBar";
import { haptic } from "@/lib/ui/haptics";
import { useDialogFocus } from "@/lib/useDialogFocus";
import { isExerciseDone, stepAmount, stepSizes, workoutProgress } from "@/lib/workouts/activeWorkout";
import type { ExerciseAdvice } from "@/lib/workouts/adaptWorkout";
import { findExerciseGuide } from "@/lib/workouts/exerciseGuides";
import { REPS_MAX, WEIGHT_MAX_KG, clampReps, clampWeight } from "@/lib/workouts/logging";
import { chimeSet, readyRestSound } from "@/lib/workouts/restAlert";
import { formatSet, hasWork, lastTimeText, setColumns, setSeconds } from "@/lib/workouts/sets";
import { REST_STEP_SECONDS, clockText, restLeft } from "@/lib/workouts/timers";
import { cheerFor, rewardText, type Cheer } from "@/lib/workouts/live";
import type { ExerciseLog, SetLog } from "@/types";

const CHEER_MS = 3000;
const REWARD_MS = 1300;
/** Long enough to see the last set land before the finish screen opens. */
const FINISH_AFTER_MS = 900;

export interface LiveWorkoutProps {
  title: string;
  exercises: ExerciseLog[];
  /** The set to do now; null when every set is ticked. */
  current: { exerciseId: string; setId: string } | null;
  lastSetsOf: (name: string) => SetLog[] | undefined;
  adviceFor: (name: string) => ExerciseAdvice | null;
  firstWeightFor: (name: string) => { kg: number; each: boolean } | null;
  rest: Rest | null;
  startedAt: number | null;
  saving: boolean;
  restPicker: React.ReactNode;
  onChangeSet: (exerciseId: string, setId: string, updates: Partial<SetLog>) => void;
  onToggleSet: (ex: ExerciseLog, set: SetLog) => void;
  onAddSet: (exerciseId: string) => void;
  onRemoveSet: (exerciseId: string, setId: string) => void;
  onAddWeight: (exerciseId: string) => void;
  onStepUp: (ex: ExerciseLog, name: string) => void;
  /** Makes another exercise the one being done. */
  onGo: (exerciseId: string) => void;
  onRename: (ex: ExerciseLog) => void;
  onRemove: (exerciseId: string) => void;
  onRestChange: (rest: Rest | null) => void;
  onAddExercise: () => void;
  onVoice: () => void;
  onCardio: () => void;
  onSeeAll: () => void;
  onFinish: () => void;
  onLeave: () => void;
}

/** The workout, one exercise at a time: the move, the set you are on, one big button. Phones only. */
export default function LiveWorkout(props: LiveWorkoutProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Pop-up messages go to the top here, clear of the button.
  useEffect(() => {
    document.documentElement.dataset.training = "live";
    return () => { delete document.documentElement.dataset.training; };
  }, []);
  return mounted ? createPortal(<Live {...props} />, document.body) : null;
}

function Live(p: LiveWorkoutProps) {
  useDialogFocus(p.onLeave);
  const { exercises, current } = p;
  const [guideFor, setGuideFor] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [cheer, setCheer] = useState<(Cheer & { id: number }) | null>(null);
  const [reward, setReward] = useState<{ id: number; text: string; big: boolean } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [said, setSaid] = useState("");
  // The exercise on screen once nothing is left to do.
  const lastShown = useRef(exercises[0].id);
  if (current) lastShown.current = current.exerciseId;
  const latest = useRef(p);
  latest.current = p;

  useEffect(() => {
    if (!cheer) return;
    const timer = setTimeout(() => setCheer(null), CHEER_MS);
    return () => clearTimeout(timer);
  }, [cheer]);
  useEffect(() => {
    if (!reward) return;
    const timer = setTimeout(() => setReward(null), REWARD_MS);
    return () => clearTimeout(timer);
  }, [reward]);
  // Saved only after the last tick is in place, and not if it was taken back meanwhile.
  useEffect(() => {
    if (!finishing) return;
    const timer = setTimeout(() => {
      setFinishing(false);
      if (!latest.current.current) latest.current.onFinish();
    }, FINISH_AFTER_MS);
    return () => clearTimeout(timer);
  }, [finishing]);

  const at = Math.max(0, exercises.findIndex((e) => e.id === lastShown.current));
  const ex = exercises[at];
  const set = current ? ex.sets.find((s) => s.id === current.setId) ?? null : null;
  const { done, total } = workoutProgress(exercises);
  const isLast = total - done === 1;
  const allDone = !current && !finishing;

  const now = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [ex.id]);
  const resting = Boolean(p.rest);
  // Up and down only: scrollIntoView would also follow the exercise while it slides in.
  useEffect(() => {
    const box = body.current, row = now.current;
    if (!box || !row) return;
    const over = row.getBoundingClientRect().bottom + 12 - box.getBoundingClientRect().bottom;
    if (over > 0) box.scrollTop += over;
  }, [current?.setId, resting]);

  const finishSet = () => {
    if (!set) return;
    readyRestSound();
    p.onToggleSet(ex, set);
    if (!hasWork(set)) return; // the page says what is missing
    const cols = setColumns(ex);
    // A first weight carries over to the sets that have none yet.
    if (cols.weight && (set.weight ?? 0) > 0) {
      for (const s of ex.sets) if (s.id !== set.id && !s.completed && !((s.weight ?? 0) > 0)) p.onChangeSet(ex.id, s.id, { weight: set.weight });
    }
    const ticked = exercises.map((e) => (e.id === ex.id ? { ...e, sets: e.sets.map((s) => (s.id === set.id ? { ...s, completed: true } : s)) } : e));
    const next = cheerFor(ticked, ex.id);
    haptic("success");
    chimeSet(Boolean(next) || isLast);
    setReward({ id: Date.now(), text: rewardText(set, ex), big: Boolean(next) || isLast });
    setSaid(next ? `${next.title}. ${next.text}` : `Set ${ex.sets.indexOf(set) + 1} done.`);
    if (next) setCheer({ ...next, id: Date.now() });
    if (isLast) setFinishing(true);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={p.title} tabIndex={-1} className="td lw">
      <header className="lw-top">
        <button type="button" className="lw-icon press" onClick={p.onLeave} aria-label="Leave workout. It stays saved here"><X aria-hidden="true" /></button>
        <div className="lw-segs" role="img" aria-label={`${done} of ${total} sets done`}>
          {exercises.map((e) => <span key={e.id} style={{ flexGrow: e.sets.length }}>{e.sets.map((s) => <i key={s.id} data-on={Boolean(s.completed)} />)}</span>)}
        </div>
        {p.startedAt !== null && <Clock since={p.startedAt} />}
        <button type="button" className="lw-icon press" onClick={() => setMenu(true)} aria-label="More for this workout"><MoreHorizontal aria-hidden="true" /></button>
      </header>

      <div ref={body} className="lw-body no-scrollbar">
        {allDone ? (
          <div className="lw-all">
            <OrbitHalo size={150} mood="celebrating" aria-hidden="true" />
            <h1>That’s all of it.</h1>
            <p>{p.saving ? "Saving your workout." : "Every set is ticked. Finish to save it."}</p>
          </div>
        ) : (
          <div key={ex.id} className="lw-move">
            <Demo name={ex.name} />
            <div className="lw-name">
              <h1>{ex.name}</h1>
              <button type="button" className="press" onClick={() => setGuideFor(ex.name)}>Form help</button>
            </div>
            <Facts {...p} ex={ex} at={at} />
            <ul className="lw-sets">
              {ex.sets.map((s, i) => (
                <li key={s.id}>
                  {s.id === set?.id
                    ? <div ref={now}><NowSet ex={ex} set={s} n={i + 1} onChange={(updates) => p.onChangeSet(ex.id, s.id, updates)} /></div>
                    : s.completed
                      ? <button type="button" className="lw-set" data-past="true" disabled={finishing} aria-label={`Set ${i + 1}, ${formatSet(s, ex)}, done. Change it`} onClick={() => p.onToggleSet(ex, s)}><span>{i + 1}</span><b>{formatSet(s, ex)}</b><Check aria-hidden="true" /></button>
                      : <div className="lw-set"><span>{i + 1}</span><b>{hasWork(s) ? formatSet(s, ex) : "–"}</b></div>}
                </li>
              ))}
            </ul>
            <button type="button" className="lw-add press" onClick={() => p.onAddSet(ex.id)}><Plus aria-hidden="true" />Add a set</button>
          </div>
        )}
      </div>

      <footer className="lw-foot">
        {p.rest && !allDone && <RestCard rest={p.rest} onChange={p.onRestChange} />}
        <div className="lw-go">
          {reward && <Reward key={reward.id} text={reward.text} big={reward.big} />}
          {allDone || p.saving ? (
            <button type="button" className="press" disabled={p.saving} onClick={p.onFinish}>
              {p.saving ? <><Loader2 className="animate-spin" aria-hidden="true" />Saving…</> : "Finish workout"}
            </button>
          ) : (
            <button type="button" className="press" disabled={finishing} onClick={finishSet}>{isLast || finishing ? "Last set done, finish" : "Set done"}</button>
          )}
        </div>
      </footer>

      {cheer && (
        <div key={cheer.id} className="lw-cheer" aria-hidden="true">
          <OrbitHalo size={64} mood="celebrating" />
          <div>
            <b>{cheer.title}</b>
            <span>{cheer.text}</span>
            <em>{Array.from({ length: cheer.total }, (_, i) => <i key={i} data-on={i < cheer.done} />)}</em>
          </div>
        </div>
      )}
      <p className="sr-only" role="status">{said}</p>

      {guideFor && <ExerciseGuideSheet name={guideFor} guide={findExerciseGuide(guideFor)} onClose={() => setGuideFor(null)} />}
      {menu && <Menu {...p} ex={ex} onClose={() => setMenu(false)} />}
    </div>
  );
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="lw-clock" aria-label="Workout time">{clockText(now - since)}</span>;
}

/** The start and the end of the move, one after the other. */
function Demo({ name }: { name: string }) {
  const [broken, setBroken] = useState(false);
  const photos = broken ? [] : findExerciseGuide(name)?.photos ?? [];
  if (!photos.length) return <div className="lw-demo" data-empty="true"><Dumbbell aria-hidden="true" /></div>;
  return (
    <div className="lw-demo" role="img" aria-label={`${name}, start and end`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photos.slice(0, 2).map((src) => <img key={src} src={src} alt="" decoding="async" onError={() => setBroken(true)} />)}
    </div>
  );
}

/** Where this exercise is, last time, and what to aim for. */
function Facts({ ex, at, exercises, lastSetsOf, adviceFor, firstWeightFor, onStepUp, onChangeSet }: LiveWorkoutProps & { ex: ExerciseLog; at: number }) {
  const lastSets = lastSetsOf(ex.name);
  const last = lastSets?.length ? lastTimeText({ name: ex.name, type: ex.type, sets: lastSets }) : "";
  const advice = adviceFor(ex.name);
  const first = !last && setColumns(ex).weight ? firstWeightFor(ex.name) : null;
  const needsWeight = first && ex.sets.some((s) => !s.completed && !((s.weight ?? 0) > 0));
  const started = ex.sets.some((s) => s.completed);
  const stepUp = started ? null : advice?.stepUp ?? null;
  return (
    <div className="lw-facts">
      <p>Exercise {at + 1} of {exercises.length}.{last ? ` Last time: ${last}.` : advice ? " New for you." : ""}</p>
      {(advice?.goal || advice?.why) && <p><b>{advice.goal ? `Aim for ${advice.goal}.` : ""}</b>{advice.why && ` ${advice.why}`}</p>}
      {first && <p><b>Try {first.kg} kg{first.each ? " in each hand" : ""} first.</b> Change it if it feels too easy or too hard.</p>}
      {(stepUp || needsWeight) && (
        <button
          type="button"
          className="press"
          onClick={() => {
            if (stepUp) onStepUp(ex, stepUp);
            else for (const s of ex.sets) if (!s.completed && !((s.weight ?? 0) > 0)) onChangeSet(ex.id, s.id, { weight: first!.kg });
          }}
        >
          {stepUp ? `Try ${stepUp}` : `Use ${first!.kg} kg`}
        </button>
      )}
    </div>
  );
}

function NowSet({ ex, set, n, onChange }: { ex: ExerciseLog; set: SetLog; n: number; onChange: (updates: Partial<SetLog>) => void }) {
  const cols = setColumns(ex);
  const steps = stepSizes(ex);
  const timed = cols.amount === "seconds";
  const amount = timed ? set.durationSeconds ?? setSeconds(set) : set.reps || 0;
  const setAmount = (value: number) => onChange(timed ? { reps: value, durationSeconds: value } : { reps: value });
  return (
    <div className="lw-set" data-now="true">
      <span>{n}</span>
      <div>
        {cols.weight && set.unit !== "bodyweight" && (
          <Stepper
            label={`Set ${n} weight in kg`} unit="kg" value={set.weight || 0} max={WEIGHT_MAX_KG} decimal
            onStep={(way) => onChange({ weight: stepAmount(set.weight || 0, way * steps.weight, WEIGHT_MAX_KG) })}
            onType={(raw) => onChange({ weight: clampWeight(raw) })}
          />
        )}
        {cols.amount === "distance" ? <b className="lw-fixed">{formatSet(set, ex)}</b> : (
          <Stepper
            label={`Set ${n} ${timed ? "seconds held" : "reps"}`} unit={timed ? "sec" : "reps"} value={amount} max={REPS_MAX}
            onStep={(way) => setAmount(stepAmount(amount, way * steps.amount, REPS_MAX))}
            onType={(raw) => setAmount(clampReps(raw))}
          />
        )}
      </div>
    </div>
  );
}

function Stepper({ label, unit, value, max, decimal = false, onStep, onType }: {
  label: string; unit: string; value: number; max: number; decimal?: boolean; onStep: (way: 1 | -1) => void; onType: (raw: string) => void;
}) {
  const step = (way: 1 | -1) => { haptic("tap"); onStep(way); };
  return (
    <div className="lw-step">
      <button type="button" className="press" aria-label={`Less, ${label}`} onClick={() => step(-1)}><Minus aria-hidden="true" /></button>
      <label>
        <input
          className="text-3xl" // above 16px, so phones do not zoom in on it
          type="number" inputMode={decimal ? "decimal" : "numeric"} min={0} max={max} step={decimal ? "any" : 1} aria-label={label}
          placeholder="0" value={value || ""} onChange={(e) => onType(e.target.value)} onFocus={(e) => e.currentTarget.select()}
          style={{ width: `${Math.max(2, String(value || 0).length) + 0.6}ch` }}
        />
        <span aria-hidden="true">{unit}</span>
      </label>
      <button type="button" className="press" aria-label={`More, ${label}`} onClick={() => step(1)}><Plus aria-hidden="true" /></button>
    </div>
  );
}

/** Counts down between sets. The bell, and clearing it when it is over, are the workout bar's. */
function RestCard({ rest, onChange }: { rest: Rest; onChange: (rest: Rest | null) => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [rest]);
  const left = restLeft(rest.endsAt, now);
  const more = () => {
    const endsAt = Math.max(Date.now(), rest.endsAt) + REST_STEP_SECONDS * 1000;
    onChange({ ...rest, endsAt, total: Math.max(rest.total, restLeft(endsAt, Date.now())) });
  };
  return (
    <div className="lw-rest" data-over={left === 0}>
      <div>
        <p><b>{left ? "Rest" : "Rest over"}</b><span>{left ? clockText(left * 1000) : "Go when you’re ready"}</span></p>
        <i aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, left / Math.max(1, rest.total))})` }} /></i>
      </div>
      {left > 0 && <button type="button" className="press" onClick={more} aria-label="15 seconds more rest">+15</button>}
      <button type="button" className="press" onClick={() => onChange(null)}>{left ? "Skip" : "OK"}</button>
    </div>
  );
}

/** What was just done floats up from the button, with a small burst. */
function Reward({ text, big }: { text: string; big: boolean }) {
  const count = big ? 24 : 12;
  return (
    <span className="lw-reward" aria-hidden="true">
      <b>{text}</b>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} data-gold={i % 3 === 1} style={{ "--a": `${(360 / count) * i + (i % 4) * 5}deg`, "--d": `${(big ? 54 : 38) + (i % 5) * 9}px` } as React.CSSProperties} />
      ))}
    </span>
  );
}

function Menu({ ex, onClose, ...p }: LiveWorkoutProps & { ex: ExerciseLog; onClose: () => void }) {
  const pick = (act: () => void) => () => { onClose(); act(); };
  const { exercises } = p;
  const at = exercises.indexOf(ex);
  const later = [...exercises.slice(at + 1), ...exercises.slice(0, at)].find((e) => !isExerciseDone(e));
  const cols = setColumns(ex);
  const spare = ex.sets.length > 1 ? [...ex.sets].reverse().find((s) => !s.completed) : undefined;
  return (
    <Sheet title={p.title} onClose={onClose} className="td lw-menu" footer={(
      <button type="button" className="td-main press w-full" disabled={p.saving} onClick={pick(p.onFinish)}><Check aria-hidden="true" />Finish workout</button>
    )}>
      <h2>Exercises</h2>
      <ul className="td-card">
        {exercises.map((e, i) => {
          const finished = isExerciseDone(e);
          const sets = e.sets.filter((s) => s.completed).length;
          return (
            <li key={e.id}>
              <button type="button" className="press press-soft" aria-current={e.id === ex.id ? "step" : undefined} disabled={finished} onClick={pick(() => p.onGo(e.id))}>
                <i data-done={finished} aria-hidden="true">{finished ? <Check /> : i + 1}</i>
                <span><b>{e.name}</b><small>{finished ? "Done" : `${sets} of ${e.sets.length} sets`}</small></span>
              </button>
            </li>
          );
        })}
        <li><button type="button" className="press press-soft" onClick={pick(p.onAddExercise)}><i aria-hidden="true"><Plus /></i><span><b>Add an exercise</b></span></button></li>
      </ul>

      <h2>{ex.name}</h2>
      <ul className="td-card">
        {later && !isExerciseDone(ex) && <Act icon={<SkipForward />} onClick={pick(() => p.onGo(later.id))}>Do this one later</Act>}
        {spare && <Act icon={<Minus />} onClick={pick(() => p.onRemoveSet(ex.id, spare.id))}>One set less</Act>}
        {!cols.weight && cols.amount === "reps" && <Act icon={<Dumbbell />} onClick={pick(() => p.onAddWeight(ex.id))}>I’m using weight</Act>}
        <Act icon={<Pencil />} onClick={pick(() => p.onRename(ex))}>Change this exercise</Act>
        <Act icon={<Trash2 />} onClick={pick(() => p.onRemove(ex.id))}>Remove this exercise</Act>
      </ul>

      <h2>This workout</h2>
      <ul className="td-card">
        {/* The menu gives its step in the phone's history back first, so Back never does nothing afterwards. */}
        <Act icon={<List />} onClick={() => { onClose(); setTimeout(p.onSeeAll, 60); }}>See and edit everything</Act>
        <Act icon={<Mic />} onClick={pick(p.onVoice)}>Say what I did</Act>
        <Act icon={<PersonStanding />} onClick={pick(p.onCardio)}>Add a walk or run</Act>
      </ul>
      <div className="lw-restpick">{p.restPicker}</div>
    </Sheet>
  );
}

function Act({ icon, onClick, children }: { icon: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return <li><button type="button" className="press press-soft" onClick={onClick}><i aria-hidden="true">{icon}</i><span><b>{children}</b></span></button></li>;
}
