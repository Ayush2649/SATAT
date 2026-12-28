"use client";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight, Check, CheckSquare, Droplets, Dumbbell, Footprints, Moon, RotateCcw, Sparkles, Trophy, TrendingUp, Utensils, Volume2, VolumeX, Zap,
} from "lucide-react";
import { OrbitMark } from "@/components/orbit/OrbitMark";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { afterOpening } from "@/lib/opening";
import { REEL_PACE, REEL_SCENES, REEL_SEEN_KEY, fitReel, reelCuesBetween, reelPosition, sceneStartMs, type ReelScene } from "@/lib/onboarding/demoReel";
import { createReelSound, reelSoundOn, saveReelSoundOn, type ReelSound } from "@/lib/onboarding/reelSound";

const TOUR_KEYS = [REEL_SEEN_KEY];

/** First visit to the dashboard: a 28-second, story-style look at SATAT, narrated by Orbit, with sound. */
export default function ProductTour() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const seen = TOUR_KEYS.some(k => { try { return Boolean(localStorage.getItem(k)); } catch { return false; } });
    if (seen) return;
    // The logo opening plays first; the reel follows it.
    let t: ReturnType<typeof setTimeout>;
    const cancel = afterOpening(() => { t = setTimeout(() => setVisible(true), 700); });
    return () => { cancel(); clearTimeout(t); };
  }, []);
  const close = useCallback(() => {
    TOUR_KEYS.forEach(k => { try { localStorage.setItem(k, "1"); } catch { /* ignore */ } });
    setVisible(false);
  }, []);
  if (!visible) return null;
  return <DemoReel onClose={close} />;
}

/** 1 = next, -1 = back, 0 = not a sideways swipe (too short, or mostly vertical). */
export function swipeDirection(dx: number, dy: number): 1 | -1 | 0 {
  if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

const SCENE_ICON = { today: CheckSquare, fuel: Utensils, train: Dumbbell, orbit: Sparkles } as const;
const LAST = REEL_SCENES.length - 1;
type Vars = React.CSSProperties & Record<`--${string}`, string | number>;
/** An animation delay. Scenes are written in their original 5-second timing; REEL_PACE spreads them over 7. */
const d = (s: number, extra: Vars = {}): Vars => ({ "--d": `${+(s * REEL_PACE).toFixed(3)}s`, ...extra });

export function DemoReel({ onClose }: { onClose: () => void }) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState(false);
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(false);
  const paused = held || hidden;
  const elapsed = useRef(0);
  const fills = useRef<(HTMLSpanElement | null)[]>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  // The reel is laid out at a phone's width and scaled as a whole to the space it gets,
  // so a small phone or a short window shrinks it evenly instead of cropping or overlapping.
  const [fit, setFit] = useState(() => fitReel(0, 0));
  useLayoutEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const measure = () => {
      const next = fitReel(el.clientWidth, el.clientHeight);
      setFit((f) => (f.scale === next.scale && f.width === next.width && f.height === next.height ? f : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Sound: on unless muted on this device. Audio starts on the first tap if the browser held it back.
  const [soundOn, setSoundOn] = useState(true);
  const soundOnRef = useRef(true);
  const sound = useRef<ReelSound | null>(null);
  useEffect(() => {
    const s = createReelSound();
    sound.current = s;
    const on = reelSoundOn();
    soundOnRef.current = on;
    setSoundOn(on);
    if (on) s.unlock();
    return () => { s.close(); sound.current = null; };
  }, []);
  const toggleSound = () => {
    const on = !soundOnRef.current;
    soundOnRef.current = on;
    setSoundOn(on);
    saveReelSoundOn(on);
    if (on) sound.current?.unlock();
  };
  const unlockSound = () => { if (soundOnRef.current) sound.current?.unlock(); };

  const paint = useCallback((full = false) => {
    const pos = reelPosition(elapsed.current);
    fills.current.forEach((el, i) => {
      if (!el) return;
      const p = pos.done || i < pos.index ? 1 : i === pos.index ? (full ? 1 : pos.progress) : 0;
      el.style.transform = `scaleX(${p})`;
    });
    if (pos.done) setFinished(true); else setIndex(pos.index);
  }, []);

  const goTo = useCallback((i: number) => {
    elapsed.current = sceneStartMs(Math.max(0, Math.min(LAST, i)));
    setFinished(false);
    paint(reduced);
  }, [paint, reduced]);
  const next = useCallback(() => {
    if (finished) return;
    if (index >= LAST) { elapsed.current = sceneStartMs(LAST) + REEL_SCENES[LAST].durationMs; paint(); }
    else goTo(index + 1);
  }, [finished, index, goTo, paint]);
  const prev = useCallback(() => goTo(finished ? LAST : index - 1), [finished, index, goTo]);

  // The clock: only the progress bars repaint every frame; scenes change when the index does.
  useEffect(() => {
    if (reduced) { paint(true); return; }
    if (finished || paused) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const before = elapsed.current;
      elapsed.current += Math.min(now - last, 100);
      last = now;
      // Play the sounds whose moment the clock just passed (a jump with Back/Next skips them).
      if (soundOnRef.current) for (const cue of reelCuesBetween(before, elapsed.current)) sound.current?.play(cue.kind);
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, finished, paused, paint]);

  useEffect(() => {
    if (finished && !reduced && soundOnRef.current) sound.current?.play("celebrate");
  }, [finished, reduced]);

  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Keyboard and focus: Escape skips, arrows move, Space pauses, Tab stays inside.
  useEffect(() => {
    const root = dialogRef.current;
    root?.querySelector<HTMLElement>("[data-reel-primary]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); next(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); prev(); return; }
      if (e.key === " " && !finished && (e.target as HTMLElement)?.tagName !== "BUTTON") { e.preventDefault(); setHeld(h => !h); return; }
      if (e.key !== "Tab" || !root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>("button:not([disabled])"));
      if (!items.length) return;
      const first = items[0], lastItem = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastItem.focus(); }
      else if (!e.shiftKey && document.activeElement === lastItem) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, next, prev, finished]);

  // Tap right = next, tap left = back, swipe = next/back, press and hold = pause.
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; holding: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    const p = { x: e.clientX, y: e.clientY, holding: false, timer: setTimeout(() => { p.holding = true; setHeld(true); }, 220) };
    press.current = p;
  };
  const endPress = (e: React.PointerEvent, cancelled = false) => {
    const p = press.current; press.current = null;
    if (!p) return;
    clearTimeout(p.timer);
    if (p.holding) { setHeld(false); return; }
    if (cancelled) return;
    const swipe = swipeDirection(e.clientX - p.x, e.clientY - p.y);
    if (swipe === 1) return next();
    if (swipe === -1) return prev();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (e.clientX - box.left < box.width * 0.3) prev(); else next();
  };

  const scene = REEL_SCENES[index];
  const SceneIcon = SCENE_ICON[scene.id];

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center sm:p-4">
      <div className="reel-backdrop absolute inset-0" aria-hidden="true" />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="SATAT in 30 seconds" onPointerDownCapture={unlockSound} onKeyDownCapture={unlockSound}
        className="reel relative isolate flex flex-col w-full h-[100dvh] sm:h-[min(800px,calc(100dvh-2rem))] sm:max-w-[420px] sm:rounded-[36px] overflow-hidden"
        data-theme={finished ? "finale" : scene.id} data-paused={paused ? "true" : "false"}>
        <div className="reel-canvas absolute left-0 top-0 flex flex-col"
          style={{ width: fit.width, height: fit.height, transform: `scale(${fit.scale})`, transformOrigin: "0 0" }}>

        <div className="relative px-4 pt-[max(14px,env(safe-area-inset-top))]">
          <div className="flex gap-1.5" aria-hidden="true">
            {REEL_SCENES.map((s, i) => (
              <span key={s.id} className="reel-seg">
                <span className="reel-seg-fill" ref={el => { fills.current[i] = el; }} />
              </span>
            ))}
          </div>
          <div className="flex items-center justify-between mt-3 min-h-11">
            {finished ? <span /> : (
              <span key={scene.id} className="reel-chip reel-in" style={d(0)}>
                <SceneIcon className="w-3.5 h-3.5" />{scene.label}
                <span className="reel-chip-count">{index + 1}/{REEL_SCENES.length}</span>
              </span>
            )}
            <div className="flex items-center gap-1">
              <button type="button" aria-pressed={soundOn} aria-label="Sound" title={soundOn ? "Mute" : "Turn sound on"} onClick={toggleSound}
                className="reel-skip reel-sound whitespace-nowrap">
                {soundOn ? <Volume2 className="w-4 h-4" aria-hidden="true" /> : <VolumeX className="w-4 h-4" aria-hidden="true" />}
              </button>
              {!finished && <button type="button" onClick={onClose} data-reel-primary
                className="reel-skip whitespace-nowrap">Skip</button>}
            </div>
          </div>
          <p className="sr-only" aria-live="polite">{finished ? "You're all set" : `${scene.label}: ${scene.title.join(" ")} ${scene.line}`}</p>
        </div>

        {finished ? <Finale onClose={onClose} onReplay={() => goTo(0)} /> : <>
          <Headline key={`h-${scene.id}`} title={scene.title} />
          <div className="reel-stage relative flex-1 min-h-0 px-4 pt-4 select-none touch-pan-y"
            onPointerDown={onPointerDown} onPointerUp={e => endPress(e)} onPointerCancel={e => endPress(e, true)} onPointerLeave={e => endPress(e, true)}>
            <div key={scene.id} className="reel-scene h-full" data-scene={scene.id}>
              {scene.id === "today" && <TodayScene />}
              {scene.id === "fuel" && <FuelScene />}
              {scene.id === "train" && <TrainScene />}
              {scene.id === "orbit" && <OrbitScene />}
            </div>
          </div>
          <Narrator key={`n-${scene.id}`} scene={scene} />
          {reduced && <div className="relative flex justify-end gap-2 px-4 pb-4">
            {index > 0 && <button type="button" onClick={prev} className="reel-skip whitespace-nowrap">Back</button>}
            <button type="button" onClick={next} className="reel-cta whitespace-nowrap min-h-11 px-5 text-sm">Next<ArrowRight className="w-3.5 h-3.5" /></button>
          </div>}
        </>}
        </div>
      </div>
    </div>
  );
}

/* ── Building blocks ─────────────────────────────────────────────── */

/** Words rise into place one after another; the ending is set in the scene's colour. */
function Words({ text, start, step = 0.06, accent = false }: { text: string; start: number; step?: number; accent?: boolean }) {
  return <>{text.split(" ").map((w, i) => (
    <React.Fragment key={i}>
      <span className={accent ? "reel-word reel-accent" : "reel-word"} style={d(start + i * step)}>{w}</span>{" "}
    </React.Fragment>
  ))}</>;
}

function Headline({ title }: { title: readonly [string, string] }) {
  const lead = title[0].split(" ").length;
  return (
    <h2 className="reel-headline relative px-5 mt-1">
      <Words text={title[0]} start={0.1} /><br />
      <Words text={title[1]} start={0.12 + lead * 0.06 + 0.06} accent />
    </h2>
  );
}

function Narrator({ scene }: { scene: ReelScene }) {
  return (
    <div className="relative flex items-end gap-2.5 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
      <span className="reel-in shrink-0" style={d(0.3)}><OrbitMark size={54} mood={scene.mood} aria-hidden="true" /></span>
      <p className="reel-in reel-bubble" style={d(0.45)}>{scene.line}</p>
    </div>
  );
}

/** A number that rolls up from `from` to `to`. Screen readers get the final value. */
function Count({ to, from = 0, at, dur = 1.2 }: { to: number; from?: number; at: number; dur?: number }) {
  return <><span className="reel-count" aria-hidden="true" style={d(at, { "--to": to, "--from": from, "--dur": `${dur}s` })} /><span className="sr-only">{to}</span></>;
}

/** A small spark of particles, fired at `at` seconds. */
function Burst({ at, big = false }: { at: number; big?: boolean }) {
  const n = big ? 14 : 8;
  return (
    <span className={big ? "reel-burst reel-burst--big" : "reel-burst"} style={d(at)} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <i key={i} style={{ "--a": `${(360 / n) * i}deg` } as Vars} />)}
    </span>
  );
}

function Tick({ at }: { at: number }) {
  return (
    <span className="relative w-6 h-6 shrink-0 rounded-full reel-ring-empty">
      <span className="reel-tick absolute -inset-[1.5px] rounded-full flex items-center justify-center" style={d(at)}>
        <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />
      </span>
      <Burst at={at + 0.05} />
    </span>
  );
}

/** The scene's backdrop: a two-tone brand photo, a tinted grid, or a night sky. */
function Backdrop({ kind, src, pos = "50% 50%" }: { kind: "photo" | "grid" | "night"; src?: string; pos?: string }) {
  return (
    <div className={`reel-panel reel-panel--${kind}`} aria-hidden="true">
      {kind === "photo" && src && <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" className="reel-duo-img reel-kenburns" style={{ objectPosition: pos }} draggable={false} />
        <span className="reel-duo-tint" />
      </>}
      {kind === "night" && <><span className="reel-stars" /><span className="reel-stars reel-stars--far" /><span className="reel-planet" /></>}
      <span className="reel-panel-fade" />
    </div>
  );
}

/* ── Scenes ──────────────────────────────────────────────────────── */

function TodayScene() {
  const C = 2 * Math.PI * 30;
  const tasks: [string, string, React.ElementType, string, number | null][] = [
    ["Sunrise walk", "7:00", Footprints, "var(--r-coral)", 1.2], ["Breakfast logged", "8:30", Utensils, "var(--r-amber)", 1.75],
    ["3 L of water", "All day", Droplets, "var(--r-sage)", 2.3], ["Leg Day", "6:00 PM", Dumbbell, "var(--r-tile-ink)", null],
  ];
  return (
    <div className="relative h-full">
      <Backdrop kind="photo" src="/reel/sunrise.webp" pos="50% 78%" />
      <p className="reel-in reel-photo-caption" style={d(0.2)}>Tue · 7:02 AM · sunrise 6:58</p>
      <div className="relative h-full flex flex-col gap-2 p-3 pt-[92px]">
        <div className="reel-card reel-land flex items-center gap-4 p-3.5" style={d(0.35)}>
          <div className="relative w-[72px] h-[72px] shrink-0">
            <svg viewBox="0 0 72 72" className="w-full h-full -rotate-90">
              <circle cx="36" cy="36" r="30" fill="none" stroke="var(--r-track)" strokeWidth="7" />
              <circle className="reel-ring" cx="36" cy="36" r="30" fill="none" stroke="var(--a1)" strokeWidth="7" strokeLinecap="round"
                strokeDasharray={C} strokeDashoffset={C * 0.14} style={d(0.6, { "--from": C })} />
            </svg>
            <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
              <span className="text-[22px] font-bold tabular-nums"><Count to={86} at={0.6} dur={1.8} /></span>
              <span className="text-[9px] uppercase tracking-[.14em] mt-1 reel-ink-3">score</span>
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-[16px] font-bold leading-snug">Ahead of yesterday<br />by <span style={{ color: "var(--a1)" }}>12%</span></p>
            <div className="flex gap-1.5 mt-2">
              {([[Footprints, "6.2k"], [Moon, "7h 40m"], [Droplets, "2.1 L"]] as const).map(([I, v], i) => (
                <span key={v} className="reel-pill reel-pop" style={d(1.0 + i * 0.12)}><I className="w-3 h-3" />{v}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="relative flex flex-col gap-2">
          {tasks.map(([name, time, Icon, color, at], i) => (
            <div key={name} className="reel-card reel-card--row reel-slide flex items-center gap-3 px-3 h-[48px]" style={d(0.55 + i * 0.08)}>
              <span className="reel-tile" style={{ background: color }}><Icon className="w-4 h-4" /></span>
              <span className="flex-1 min-w-0 text-[15px] font-semibold">
                <span className="relative">{name}{at !== null && <span className="reel-strike" style={d(at + 0.12)} />}</span>
              </span>
              <span className="text-xs tabular-nums whitespace-nowrap reel-ink-3">{time}</span>
              {at !== null ? <Tick at={at} /> : <span className="w-6 h-6 shrink-0 rounded-full reel-ring-empty" />}
            </div>
          ))}
          <span className="reel-cursor reel-cursor--today" aria-hidden="true" />
        </div>
      </div>

      <div className="reel-notify reel-card flex items-start gap-3 p-3" style={d(2.95)}>
        <span className="shrink-0"><OrbitMark size={34} mood="insight" aria-hidden="true" /></span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold tracking-[.08em] reel-ink-3 flex justify-between gap-2"><span>ORBIT</span><span className="font-medium tracking-normal">now</span></p>
          <p className="text-[13.5px] leading-snug mt-0.5">You slept 5 h, so I moved <b style={{ color: "var(--a1)" }}>Leg Day to 6 PM</b> and kept the morning light.</p>
        </div>
      </div>
    </div>
  );
}

function FuelScene() {
  const pins: [string, number, number, number, boolean][] = [
    ["Figs", 36, 42, 1.75, true], ["Blueberries", 54, 28, 1.9, false], ["Nut butter", 67, 48, 2.05, false], ["Banana", 48, 63, 2.2, false],
  ];
  const macros: [string, number, string, number, string][] = [
    ["Protein", 16, "g", 0.5, "var(--macro-protein)"], ["Carbs", 62, "g", 0.78, "var(--macro-carbs)"], ["Fat", 26, "g", 0.72, "var(--macro-fat)"],
  ];
  const C = 2 * Math.PI * 15;
  return (
    <div className="relative h-full">
      <Backdrop kind="grid" />
      <div className="relative h-full flex flex-col gap-2.5 p-3">
        <div className="reel-land relative" style={d(0.1)}>
          <div className="reel-photo relative overflow-hidden rounded-[22px] aspect-[4/3]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/reel/oat-bowl.webp" alt="" className="reel-kenburns absolute inset-0 w-full h-full object-cover" draggable={false} />
            <span className="reel-scan" aria-hidden="true" />
            {["top-3 left-3 border-t-[3px] border-l-[3px] rounded-tl-[10px]", "top-3 right-3 border-t-[3px] border-r-[3px] rounded-tr-[10px]",
              "bottom-3 left-3 border-b-[3px] border-l-[3px] rounded-bl-[10px]", "bottom-3 right-3 border-b-[3px] border-r-[3px] rounded-br-[10px]"].map((c, i) => (
              <span key={c} className={`reel-bracket absolute w-7 h-7 border-white ${c}`} style={d(0.6 + i * 0.04)} aria-hidden="true" />
            ))}
            {pins.map(([name, x, y, at, left]) => (
              <span key={name} className={`reel-pin${left ? " reel-pin--left" : ""}`} style={d(at, { left: `${x}%`, top: `${y}%` })}>
                <i /><b className="whitespace-nowrap">{name}</b>
              </span>
            ))}
            <span className="reel-badge-scan reel-pop" style={d(1.55)}><Zap className="w-3 h-3" />4 items found</span>
            <span className="reel-shutter" style={d(0.2)} aria-hidden="true"><span className="reel-cursor reel-cursor--tap" style={d(0.2)} /></span>
          </div>
        </div>

        <div className="reel-sheet reel-card p-3.5" style={d(2.45)}>
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[.12em] reel-ink-3">Fig &amp; banana oatmeal</p>
              <p className="text-[30px] font-bold leading-none mt-1 tabular-nums"><Count to={540} at={2.6} dur={1.3} /><span className="text-[15px] font-semibold reel-ink-2 ml-1">kcal</span></p>
            </div>
            <span className="reel-pill reel-pill--solid reel-pop whitespace-nowrap shrink-0" style={d(3.3)}><Sparkles className="w-3 h-3" />98% sure</span>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-3">
            {macros.map(([label, v, u, f, color], i) => (
              <div key={label} className="flex items-center gap-2">
                <svg viewBox="0 0 36 36" className="w-9 h-9 -rotate-90 shrink-0">
                  <circle cx="18" cy="18" r="15" fill="none" stroke="var(--r-track)" strokeWidth="4" />
                  <circle className="reel-ring" cx="18" cy="18" r="15" fill="none" stroke={color} strokeWidth="4" strokeLinecap="round"
                    strokeDasharray={C} strokeDashoffset={C * (1 - f)} style={d(2.8 + i * 0.12, { "--from": C })} />
                </svg>
                <div className="leading-tight">
                  <p className="text-[15px] font-bold tabular-nums">{v}{u}</p>
                  <p className="text-[10.5px] reel-ink-3">{label}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="reel-card reel-card--row reel-land flex items-center gap-3 px-3 py-2.5" style={d(3.6)}>
          <span className="reel-tile" style={{ background: "var(--r-sage)" }}><Check className="w-4 h-4" strokeWidth={3} /></span>
          <div className="flex-1 min-w-0">
            <div className="flex justify-between text-xs font-semibold">
              <span>Added to breakfast</span><span className="tabular-nums reel-ink-2">540 / 2,000 kcal</span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden mt-1.5" style={{ background: "var(--r-track)" }}>
              <div className="reel-bar h-full rounded-full" style={d(3.75, { width: "27%", "--from-x": 0 })} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TrainScene() {
  const weeks = [55, 57.5, 60, 62.5, 65, 70];
  const W = 300, H = 96;
  const pts = weeks.map((w, i) => [8 + i * ((W - 16) / (weeks.length - 1)), H - 8 - ((w - 52) / 20) * (H - 16)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${H} L${pts[0][0].toFixed(1)} ${H} Z`;
  const [lx, ly] = pts[pts.length - 1];
  return (
    <div className="relative h-full">
      <Backdrop kind="photo" src="/exercises/barbell-bench-press-medium-grip/0.webp" pos="50% 30%" />
      <p className="reel-in reel-photo-caption" style={d(0.2)}>Push Day · 6:04 PM</p>
      <div className="relative h-full flex flex-col gap-2.5 p-3 pt-[96px]">
        <div className="reel-card reel-land p-3.5" style={d(0.3)}>
          <div className="flex items-center gap-3">
            <span className="reel-tile reel-tile--lg" style={{ background: "var(--r-ink)" }}><Dumbbell className="w-5 h-5" /></span>
            <div className="flex-1 min-w-0">
              <p className="text-[17px] font-bold leading-tight">Bench Press</p>
              <p className="text-xs reel-ink-3">Set 3 of 3</p>
            </div>
            <span className="reel-pill"><span className="reel-live" />Live</span>
          </div>
          <div className="flex items-end gap-2 mt-3">
            <span className="text-[52px] font-bold leading-[.9] tabular-nums tracking-tight"><Count to={70} from={60} at={0.7} dur={1.6} /></span>
            <span className="text-lg font-semibold reel-ink-2 mb-1">kg</span>
            <span className="text-lg font-semibold reel-ink-3 mb-1 ml-1">× 8</span>
            <span className="reel-logset ml-auto whitespace-nowrap">Log set<span className="reel-cursor reel-cursor--triple" /></span>
          </div>
          <div className="flex gap-1.5 mt-3">
            {[0.9, 1.4, 1.9].map((at, i) => (
              <span key={i} className="reel-setbar"><span className="reel-setbar-fill" style={d(at)} /></span>
            ))}
          </div>
        </div>

        <div className="relative">
          <div className="reel-pr relative overflow-hidden" style={d(2.35)}>
            <Trophy className="w-5 h-5 shrink-0" style={{ color: "var(--r-amber)" }} />
            <div className="min-w-0">
              <p className="text-[15px] font-bold leading-tight">New personal best</p>
              <p className="text-xs opacity-75">+5 kg on last Monday</p>
            </div>
          </div>
          <Burst at={2.5} big />
        </div>

        <div className="reel-card p-3 reel-land" style={d(2.9)}>
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold reel-ink-2">6-week strength</p>
            <span className="reel-pill reel-pill--solid reel-pop" style={d(4.0)}><TrendingUp className="w-3 h-3" />+27%</span>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[96px] mt-1 overflow-visible" aria-hidden="true">
            <defs><linearGradient id="reel-g-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--a1)" stopOpacity=".22" /><stop offset="1" stopColor="var(--a1)" stopOpacity="0" /></linearGradient></defs>
            <path className="reel-area" d={area} fill="url(#reel-g-area)" style={d(3.4)} />
            <path className="reel-draw" d={line} fill="none" stroke="var(--a1)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" pathLength={1} style={d(3.0)} />
            <circle className="reel-dot" cx={lx} cy={ly} r="5.5" fill="var(--a1)" stroke="var(--r-card)" strokeWidth="2.5" style={d(3.9)} />
          </svg>
        </div>
      </div>
    </div>
  );
}

function OrbitScene() {
  const answer = "After a short night, go easy: dal khichdi with curd and paneer tikka. That's 38 g protein, and it closes today's gap.";
  return (
    <div className="relative h-full">
      <Backdrop kind="night" />
      <div className="relative h-full flex flex-col gap-2.5 p-3">
        <div className="reel-slide-l self-end max-w-[84%] reel-me" style={d(0.3)}>
          <Words text="What should I eat after leg day?" start={0.4} step={0.05} />
        </div>
        <div className="flex items-center gap-2 reel-in" style={d(0.95)}>
          <OrbitMark size={34} mood="thinking" aria-hidden="true" />
          <span className="reel-thinking" style={d(1.0)}>Checking your week…</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {([[Dumbbell, "Leg Day", "today"], [Utensils, "92 g", "protein so far"], [Moon, "5 h", "sleep"]] as const).map(([I, v, l], i) => (
            <div key={l} className="reel-card reel-card--row reel-pop px-2.5 py-2" style={d(1.15 + i * 0.15)}>
              <I className="w-3.5 h-3.5" style={{ color: "var(--a1)" }} />
              <p className="text-[14px] font-bold mt-1 leading-tight">{v}</p>
              <p className="text-[10.5px] reel-ink-3 leading-tight">{l}</p>
            </div>
          ))}
        </div>
        <div className="reel-land reel-card max-w-[94%] px-4 py-3 text-[15px] leading-relaxed" style={d(1.9)}>
          <Words text={answer} start={2.0} step={0.035} />
        </div>
        <div className="reel-card p-3 reel-land" style={d(3.0)}>
          <div className="flex justify-between text-xs font-semibold">
            <span className="reel-ink-2">Protein today</span>
            <span className="tabular-nums"><Count to={130} from={92} at={3.3} dur={1.1} /> / 130 g</span>
          </div>
          <div className="h-2 rounded-full overflow-hidden mt-2" style={{ background: "var(--r-track)" }}>
            <div className="reel-bar h-full rounded-full" style={d(3.2, { width: "100%", "--from-x": 0.71 })} />
          </div>
        </div>
        <div className="flex gap-2">
          {["Add to dinner", "Show recipe"].map((c, i) => (
            <span key={c} className={`reel-pill reel-pill--lg reel-pop whitespace-nowrap${i === 0 ? " reel-pill--solid" : ""}`} style={d(3.6 + i * 0.12)}>{c}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Finale({ onClose, onReplay }: { onClose: () => void; onReplay: () => void }) {
  return (
    <div className="relative flex-1 flex flex-col items-center justify-center text-center px-6 pb-[max(24px,env(safe-area-inset-bottom))]">
      <div className="relative">
        <div className="reel-sun" aria-hidden="true"><i /><i /><i /></div>
        <div className="reel-land relative" style={d(0.05)}><OrbitMark size={176} mood="celebrating" aria-hidden="true" /></div>
      </div>
      <h2 className="reel-headline reel-headline--xl relative mt-10">
        <Words text="Your wellness," start={0.25} /><br /><Words text="in orbit." start={0.45} accent />
      </h2>
      <p className="reel-in relative text-[15px] leading-relaxed mt-3 max-w-[300px] reel-ink-2" style={d(0.7)}>
        Start with today. I&apos;ll be right here whenever you need me.
      </p>
      <div className="reel-in relative flex flex-col gap-2 w-full max-w-[300px] mt-8" style={d(0.85)}>
        <button type="button" onClick={onClose} data-reel-primary autoFocus
          className="reel-cta whitespace-nowrap min-h-[52px] px-6 text-[16px]">Let&apos;s go<ArrowRight className="w-4 h-4" /></button>
        <button type="button" onClick={onReplay}
          className="reel-skip whitespace-nowrap justify-center"><RotateCcw className="w-3.5 h-3.5" />Watch again</button>
      </div>
    </div>
  );
}
