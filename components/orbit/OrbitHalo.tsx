"use client";

import React, { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/useReducedMotion";
import type { OrbitState } from "./OrbitMark";

export const ORBIT_MOODS = ["idle", "listening", "thinking", "insight", "happy", "celebrating", "encouraging", "breathe", "sleepy"] as const;
export type OrbitMood = (typeof ORBIT_MOODS)[number];

const STATE_MOOD: Record<OrbitState, OrbitMood> = {
  idle: "idle", active: "idle", thinking: "thinking", responding: "listening", success: "happy", error: "encouraging",
};
export function moodForState(state: OrbitState): OrbitMood { return STATE_MOOD[state] ?? "idle"; }

export interface OrbitHaloProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
  state?: OrbitState;
  /** Overrides the mood derived from `state`. */
  mood?: OrbitMood;
  animated?: boolean;
  /** Eyes follow the pointer while Orbit is idle or listening. */
  watchPointer?: boolean;
}

const CX = 130, CY = 128, R = 62, RCY = 154;
const DK = "#0A1D14";
const OPEN_MOUTH = "M114 143 C120 145.4 140 145.4 146 143 C145.4 152.6 139 160.6 130 160.6 C121 160.6 114.6 152.6 114 143Z";
const DROP = "M0 -6.8 C3.3 -2.3 5 .4 5 2.5 A5 5 0 0 1 -5 2.5 C-5 .4 -3.3 -2.3 0 -6.8Z";
const HEART = "M0 4.8 C-5.8 .6 -6.8 -2.9 -4.8 -5.1 C-3.1 -6.8 -.8 -6 0 -4.1 C.8 -6 3.1 -6.8 4.8 -5.1 C6.8 -2.9 5.8 .6 0 4.8Z";
const STAR = (x: number, y: number, r: number) =>
  `M${x} ${y - r} L${x + r * .28} ${y - r * .28} L${x + r} ${y} L${x + r * .28} ${y + r * .28} L${x} ${y + r} L${x - r * .28} ${y + r * .28} L${x - r} ${y} L${x - r * .28} ${y - r * .28}Z`;
const r2 = (n: number) => Math.round(n * 100) / 100;

function ringPath(rxo: number, ryo: number, rxi: number, ryi: number) {
  return `M${r2(CX - rxo)} ${RCY} A${r2(rxo)} ${r2(ryo)} 0 1 1 ${r2(CX + rxo)} ${RCY} A${r2(rxo)} ${r2(ryo)} 0 1 1 ${r2(CX - rxo)} ${RCY}Z `
    + `M${r2(CX - rxi)} ${RCY} A${r2(rxi)} ${r2(ryi)} 0 1 0 ${r2(CX + rxi)} ${RCY} A${r2(rxi)} ${r2(ryi)} 0 1 0 ${r2(CX - rxi)} ${RCY}Z`;
}

function irisLines(cx: number, cy: number) {
  let d = "";
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    d += `M${r2(cx + Math.cos(a) * 4.9)} ${r2(cy + Math.sin(a) * 4.9)}L${r2(cx + Math.cos(a) * 8.2)} ${r2(cy + Math.sin(a) * 8.2)}`;
  }
  return d;
}

function Eye({ id, cx, cy, side, detail }: { id: string; cx: number; cy: number; side: "l" | "r"; detail: boolean }) {
  const ref = (n: string) => `url(#${id}-${n})`;
  const s = side === "l" ? -1 : 1;
  const wing = `M${cx + s * 13.4} ${cy - 3.6} q${s * 3.6} -.9 ${s * 6} -4.6 q${-s * 2.8} 1.9 ${-s * 6.4} 1.7Z`;
  return (
    <g className={`orbit-eye orbit-eye-${side}`}>
      <ellipse className="orbit-socket" cx={cx} cy={cy + 1} rx={16.9} ry={18.7} fill="#06160E" opacity=".32" filter={ref("soft")} />
      <g clipPath={ref(`e${side}`)}>
        <ellipse cx={cx} cy={cy} rx={13.5} ry={15.5} fill={ref("sclera")} />
        <g className="orbit-look">
          <circle cx={cx} cy={cy + 1} r={9} fill={ref("iris")} />
          {detail && <path className="orbit-detail" d={irisLines(cx, cy + 1)} stroke="#E6FFF1" strokeOpacity=".3" strokeWidth=".7" />}
          <circle cx={cx} cy={cy + 1} r={8.6} fill="none" stroke="#0A2218" strokeWidth="1.3" />
          <circle className="orbit-pupil" style={{ transformOrigin: `${cx}px ${cy + 1}px` }} cx={cx} cy={cy + 1} r={4.3} fill="#07100B" />
          <ellipse cx={cx + 3.3} cy={cy - 2.5} rx={2.7} ry={2.3} fill="#fff" />
          <circle cx={cx - 2.9} cy={cy + 4.6} r={1.05} fill="#fff" opacity=".85" />
        </g>
        <rect x={cx - 13.5} y={cy - 15.5} width={27} height={31} fill={ref("lidshade")} />
        <g className="orbit-low"><path d={`M${cx - 22} ${cy + 44} V${cy + 24} H${cx - 14} C${cx - 12} ${cy + 14} ${cx + 12} ${cy + 14} ${cx + 14} ${cy + 24} H${cx + 22} V${cy + 44}Z`} fill={ref("body")} /></g>
        <g className="orbit-lid"><g className="orbit-blink">
          <path d={`M${cx - 22} ${cy - 60} H${cx + 22} V${cy} H${cx + 14} C${cx + 13.2} ${cy - 19.4} ${cx - 13.2} ${cy - 19.4} ${cx - 14} ${cy} H${cx - 22}Z`} fill={ref("body")} />
        </g></g>
      </g>
      <g clipPath={ref(`x${side}`)}>
        {detail && <g className="orbit-low orbit-detail">
          <path d={`M${cx - 12} ${cy + 21.6} C${cx - 10} ${cy + 15} ${cx + 10} ${cy + 15} ${cx + 12} ${cy + 21.6}`} stroke={DK} strokeWidth="1.2" fill="none" opacity=".45" strokeLinecap="round" />
          <path d={`M${cx - 11} ${cy + 22.6} C${cx - 9} ${cy + 16.6} ${cx + 9} ${cy + 16.6} ${cx + 11} ${cy + 22.6}`} stroke="#A7DEC0" strokeWidth=".9" fill="none" opacity=".35" strokeLinecap="round" />
        </g>}
        <g className="orbit-lid orbit-lash"><g className="orbit-blink">
          <path d={`M${cx - 14} ${cy} C${cx - 14.8} ${cy - 22.4} ${cx + 14.8} ${cy - 22.4} ${cx + 14} ${cy} C${cx + 13.2} ${cy - 19.4} ${cx - 13.2} ${cy - 19.4} ${cx - 14} ${cy}Z`} fill={DK} />
          <path d={wing} fill={DK} />
        </g></g>
      </g>
      <g className="orbit-closed" stroke={DK} strokeLinecap="round" fill="none">
        <path d={`M${cx - 12} ${cy + 3} Q${cx} ${cy + 10.5} ${cx + 12} ${cy + 3}`} strokeWidth="2.7" />
        {detail && <g className="orbit-detail" strokeWidth="1.4"><path d={`M${cx} ${cy + 6.8} l0 3.2`} /><path d={`M${cx - 6.6} ${cy + 5.6} l-1.1 2.8`} /><path d={`M${cx + 6.6} ${cy + 5.6} l1.1 2.8`} /></g>}
      </g>
    </g>
  );
}

/** The Orbit character, shared by every Orbit entry point. */
export function OrbitHalo({ size = 48, state = "idle", mood, animated = true, watchPointer = false, className, style, ...props }: OrbitHaloProps) {
  const id = `orbit-${useId().replace(/:/g, "")}`;
  const svgRef = useRef<SVGSVGElement>(null);
  const reduced = useReducedMotion();
  const activeMood = mood ?? moodForState(state);
  const compact = size <= 40;
  const detail = !compact;
  const grain = size >= 96;
  const moving = animated && !reduced;
  const ref = (n: string) => `url(#${id}-${n})`;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !watchPointer || !moving || (activeMood !== "idle" && activeMood !== "listening")) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => { svg.style.removeProperty("--orbit-lx"); svg.style.removeProperty("--orbit-ly"); delete svg.dataset.tracking; };
    const onMove = (e: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / Math.max(r.width, 240)));
      const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / Math.max(r.height, 240)));
      svg.dataset.tracking = "true";
      svg.style.setProperty("--orbit-lx", `${r2(dx * 4.5)}px`);
      svg.style.setProperty("--orbit-ly", `${r2(dy * 4)}px`);
      clearTimeout(timer);
      timer = setTimeout(clear, 3000);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); clearTimeout(timer); clear(); };
  }, [watchPointer, moving, activeMood]);

  const k = compact ? 0.8 : 1;
  const bands = (
    <>
      <path d={ringPath(118 * k, 31, 107 * k, 27)} fillRule="evenodd" fill={ref("ring")} />
      <path d={ringPath(104.8 * k, 26.3, 103.2 * k, 25.7)} fillRule="evenodd" fill="#F7CDBF" opacity=".9" />
      <path d={ringPath(100 * k, 24.8, 90 * k, 21.8)} fillRule="evenodd" fill={ref("ring2")} />
    </>
  );
  const orbitPath = `M${CX - 128} ${RCY} A128 36 0 1 0 ${CX + 128} ${RCY} A128 36 0 1 0 ${CX - 128} ${RCY}`;
  const moons = detail && (
    <g className="orbit-moons">
      <g className="orbit-moon-drop" transform={moving ? undefined : `translate(${CX - 108} ${RCY + 19})`}>
        <path d={DROP} fill={ref("drop")} />
        <ellipse cx={-1.7} cy={1.6} rx={1.1} ry={1.9} fill="#fff" opacity=".75" />
        {moving && <animateMotion dur="18s" repeatCount="indefinite" path={orbitPath} />}
      </g>
      <g className="orbit-moon-heart" transform={moving ? undefined : `translate(${CX + 116} ${RCY - 15})`}>
        <path d={HEART} fill="#E86A55" />
        <ellipse cx={-2.6} cy={-3.3} rx={1.3} ry={.8} fill="#fff" opacity=".6" />
        {moving && <animateMotion dur="18s" begin="-9s" repeatCount="indefinite" path={orbitPath} />}
      </g>
    </g>
  );

  return (
    <svg
      ref={svgRef}
      width={size}
      height={size}
      viewBox={compact ? "30 56 200 144" : "0 0 260 240"}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("orbit-halo", `orbit-halo--${state}`, `orbit-mood--${activeMood}`, compact && "orbit-halo--compact", className)}
      style={{ "--halo-size": `${size}px`, ...style } as React.CSSProperties}
      data-animated={animated}
      data-orbit-artwork="halo"
      {...(watchPointer ? { "data-watch-pointer": "true" } : {})}
      role="img"
      aria-label={`Orbit AI (${mood ?? state})`}
      {...props}
    >
      <defs>
        <radialGradient id={`${id}-body`} gradientUnits="userSpaceOnUse" cx="102" cy="92" r="114">
          <stop stopColor="#A9DCBF" /><stop offset=".3" stopColor="#5DA882" /><stop offset=".62" stopColor="#2F7052" /><stop offset=".9" stopColor="#1A3D2D" /><stop offset="1" stopColor="#112A1F" />
        </radialGradient>
        <radialGradient id={`${id}-vol`} cx="50%" cy="50%" r="50%"><stop offset=".7" stopColor="#05120B" stopOpacity="0" /><stop offset="1" stopColor="#05120B" stopOpacity=".4" /></radialGradient>
        <radialGradient id={`${id}-bounce`} gradientUnits="userSpaceOnUse" cx="150" cy="198" r="72"><stop stopColor="#E05A47" stopOpacity=".34" /><stop offset="1" stopColor="#E05A47" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#E2FFEE" stopOpacity=".95" /><stop offset=".42" stopColor="#E2FFEE" stopOpacity="0" /></linearGradient>
        <linearGradient id={`${id}-ring`} gradientUnits="userSpaceOnUse" x1="12" y1="128" x2="248" y2="184"><stop stopColor="#F7BBA9" /><stop offset=".38" stopColor="#E4634F" /><stop offset=".75" stopColor="#C3422F" /><stop offset="1" stopColor="#8C2A1D" /></linearGradient>
        <linearGradient id={`${id}-ring2`} gradientUnits="userSpaceOnUse" x1="30" y1="128" x2="230" y2="178"><stop stopColor="#EDA08D" /><stop offset=".45" stopColor="#CF513D" /><stop offset="1" stopColor="#7C2418" /></linearGradient>
        <radialGradient id={`${id}-sclera`} cx="50%" cy="36%" r="66%"><stop stopColor="#FFFFFF" /><stop offset=".62" stopColor="#F4F2EA" /><stop offset="1" stopColor="#D2D7C9" /></radialGradient>
        <radialGradient id={`${id}-iris`} cx="50%" cy="30%" r="64%"><stop stopColor="#E2FFF0" /><stop offset=".3" stopColor="#7DD8AB" /><stop offset=".7" stopColor="#2A8A5F" /><stop offset="1" stopColor="#0E3826" /></radialGradient>
        <linearGradient id={`${id}-lidshade`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#0B2016" stopOpacity=".45" /><stop offset=".42" stopColor="#0B2016" stopOpacity="0" /></linearGradient>
        <radialGradient id={`${id}-cheek`}><stop stopColor="#F28B70" stopOpacity=".6" /><stop offset="1" stopColor="#F28B70" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}-brow`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#1E4231" /><stop offset="1" stopColor={DK} /></linearGradient>
        <linearGradient id={`${id}-drop`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#C4EAF8" /><stop offset="1" stopColor="#3C96C4" /></linearGradient>
        <linearGradient id={`${id}-mouth`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#1B0907" /><stop offset="1" stopColor="#4A1B14" /></linearGradient>
        <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.3" /></filter>
        <filter id={`${id}-glow`} x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.8" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        {grain && <filter id={`${id}-grain`} x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves="2" seed="7" stitchTiles="stitch" /><feColorMatrix type="saturate" values="0" /></filter>}
        <clipPath id={`${id}-sphere`}><circle cx={CX} cy={CY} r={R} /></clipPath>
        <clipPath id={`${id}-front`}><rect x="-30" y={RCY} width="320" height="120" /></clipPath>
        <clipPath id={`${id}-front2`}><rect x="-30" y={RCY - 5} width="320" height="120" /></clipPath>
        <clipPath id={`${id}-el`}><ellipse cx="109" cy="120" rx="13.5" ry="15.5" /></clipPath>
        <clipPath id={`${id}-er`}><ellipse cx="151" cy="120" rx="13.5" ry="15.5" /></clipPath>
        <clipPath id={`${id}-xl`}><ellipse cx="109" cy="120" rx="21" ry="20" /></clipPath>
        <clipPath id={`${id}-xr`}><ellipse cx="151" cy="120" rx="21" ry="20" /></clipPath>
        <clipPath id={`${id}-mclip`}><path d={OPEN_MOUTH} /></clipPath>
      </defs>

      {!compact && <ellipse className="orbit-shadow" cx="130" cy="226" rx="64" ry="7" fill="#132018" />}

      <g className="orbit-float"><g className="orbit-react"><g className="orbit-body"><g className="orbit-breath">
        <g className="orbit-ring">{bands}{moons}</g>

        <g className="halo-core">
          <circle cx={CX} cy={CY} r={R} fill={ref("body")} />
          <g clipPath={ref("sphere")}>
            {detail && <g className="orbit-detail">
              <path d="M68 150 C76 139 92 141 97 152 C101 163 92 178 79 180 C70 173 64 161 68 150Z" fill="#79BE97" opacity=".22" />
              <path d="M177 98 C185 103 191 116 190 129 C182 127 174 118 172 109 C171 103 172 98 177 98Z" fill="#79BE97" opacity=".2" />
              <path d="M110 71 C123 66 140 67 151 72 C142 77 127 79 114 77Z" fill="#B7E6CB" opacity=".16" />
              <path d="M158 170 C167 165 178 167 181 174 C172 182 161 180 158 170Z" fill="#163F2C" opacity=".38" />
              <path d="M83 108 C86 104 92 104 93 108 C90 111 85 111 83 108Z" fill="#163F2C" opacity=".22" />
              {grain && <rect x="66" y="64" width="128" height="128" filter={ref("grain")} opacity=".2" style={{ mixBlendMode: "soft-light" }} />}
            </g>}
            <circle cx={CX} cy={CY} r={R} fill={ref("bounce")} />
            <circle cx={CX} cy={CY} r={R} fill={ref("vol")} />
            <g className="orbit-ring"><g clipPath={ref("front2")}>
              <ellipse cx={CX} cy={RCY - 5} rx={112 * k} ry="29" fill="none" stroke="#04110A" strokeWidth="7" opacity=".34" filter={ref("soft")} />
            </g></g>
            <rect className="orbit-scan" x="66" y="125" width="128" height="4" rx="2" fill="#DFFFEE" opacity=".55" />
          </g>
          <circle cx={CX} cy={CY} r={R - 1} fill="none" stroke={ref("rim")} strokeWidth="2.2" />
          <ellipse cx="94" cy="83" rx="12.5" ry="6" fill="#fff" opacity=".2" transform="rotate(-38 94 83)" />
          {detail && <circle className="orbit-detail" cx="103.5" cy="75.5" r="2.1" fill="#fff" opacity=".45" />}
        </g>

        {detail && <g className="orbit-cheeks orbit-detail">
          <ellipse cx="94" cy="141" rx="11.5" ry="6.8" fill={ref("cheek")} />
          <ellipse cx="166" cy="141" rx="11.5" ry="6.8" fill={ref("cheek")} />
        </g>}

        <Eye id={id} cx={109} cy={120} side="l" detail={detail} />
        <Eye id={id} cx={151} cy={120} side="r" detail={detail} />

        <g className="orbit-brows" fill={ref("brow")}>
          <path className="orbit-brow-l" d="M95 100 Q104 89 120 91.5 Q124.5 92.5 123.5 96 Q121.5 98.5 117 97.5 Q105 96 95 100Z" />
          <path className="orbit-brow-r" d="M165 100 Q156 89 140 91.5 Q135.5 92.5 136.5 96 Q138.5 98.5 143 97.5 Q155 96 165 100Z" />
        </g>

        <g className="orbit-mouth">
          <g className="orbit-m-soft">
            <path d="M117 144.5 Q130 151 143 144 Q142.6 147.6 139.5 149.4 Q130 154 120.5 149.6 Q117.4 147.8 117 144.5Z" fill={DK} />
            {detail && <g className="orbit-detail">
              <path d="M123.5 152.8 Q130 154.8 136.5 152.8" stroke="#8DD0AC" strokeWidth="1.1" fill="none" opacity=".4" strokeLinecap="round" />
              <g stroke={DK} strokeWidth="1.3" fill="none" strokeLinecap="round" opacity=".6"><path d="M115.8 142.6 Q114.4 144.6 115.4 146.8" /><path d="M144.2 142.6 Q145.6 144.6 144.6 146.8" /></g>
            </g>}
          </g>
          <g className="orbit-m-open">
            <path d={OPEN_MOUTH} fill={ref("mouth")} />
            <g clipPath={ref("mclip")}>
              <rect x="112" y="141" width="36" height="5.4" rx="2" fill="#FBF8EF" />
              <ellipse cx="131" cy="161.5" rx="11.5" ry="7.2" fill="#DE6E5B" />
              <path d="M131 155.8 V159.4" stroke="#B04D3E" strokeWidth="1.1" strokeLinecap="round" />
            </g>
            <path d={OPEN_MOUTH} fill="none" stroke={DK} strokeWidth="1.7" strokeLinejoin="round" />
          </g>
          <g className="orbit-m-hmm" stroke={DK} fill="none" strokeLinecap="round">
            <path d="M121 149.2 Q128 146.8 139 146.2" strokeWidth="2.8" /><path d="M139 146.2 q2.2 -.3 2.8 -2.4" strokeWidth="1.6" />
          </g>
          <g className="orbit-m-oh"><ellipse cx="130" cy="150" rx="5.2" ry="6.2" fill={ref("mouth")} stroke={DK} strokeWidth="1.5" /></g>
          <g className="orbit-m-purse"><ellipse cx="130" cy="150" rx="3.6" ry="3.2" fill={ref("mouth")} stroke={DK} strokeWidth="1.4" /></g>
          <g className="orbit-m-sleep"><path d="M126 149.4 Q130 152.4 134 149.4" stroke={DK} strokeWidth="2.2" fill="none" strokeLinecap="round" /></g>
        </g>

        <g className="orbit-ring"><g clipPath={ref("front")}>
          {bands}
          {detail && <ellipse className="orbit-detail" cx={CX} cy={RCY} rx={112.5 * k} ry="29" fill="none" stroke="#FFE9DD" strokeWidth="1.6" pathLength="100" strokeDasharray=".35 1.65" opacity=".45" />}
          <ellipse className="orbit-glint" cx={CX} cy={RCY} rx={112.5 * k} ry="29" fill="none" stroke="#FFF5EE" strokeWidth="2" strokeLinecap="round" pathLength="100" opacity=".9" />
          <ellipse className="orbit-progress" cx={CX} cy={RCY} rx={112.5 * k} ry="29" fill="none" stroke="#FFF3EA" strokeWidth="3.4" strokeLinecap="round" pathLength="100" transform="matrix(-1 0 0 1 260 0)" filter={ref("glow")} />
          <ellipse className="orbit-flash" cx={CX} cy={RCY} rx={112.5 * k} ry="29" fill="none" stroke="#FFF7F1" strokeWidth="6" filter={ref("glow")} />
          {moons}
        </g></g>
      </g></g></g></g>

      {detail && <g className="orbit-fx" aria-hidden="true">
        <g className="orbit-fx-idea">
          <path d={STAR(186, 52, 14)} fill="#F2B544" />
          <g stroke="#F2B544" strokeWidth="2.4" strokeLinecap="round"><path d="M186 30 L186 25" /><path d="M206 52 L211 52" /><path d="M200 38 L204 34" /></g>
        </g>
        <g className="orbit-fx-sparkles">
          <path d={STAR(48, 78, 12)} fill="#F2B544" style={{ transformOrigin: "48px 78px" }} />
          <path d={STAR(212, 72, 10)} fill="#E05A47" style={{ transformOrigin: "212px 72px" }} />
          <path d={STAR(222, 140, 8)} fill="#5DA882" style={{ transformOrigin: "222px 140px" }} />
          <path d={STAR(36, 150, 7)} fill="#3C96C4" style={{ transformOrigin: "36px 150px" }} />
        </g>
        <g className="orbit-fx-confetti">
          <rect x="62" y="18" width="6" height="10" rx="2" fill="#E05A47" /><path d="M96 10 c3 -4 8 -4 10 0 c-3 4 -8 4 -10 0z" fill="#86C77B" />
          <rect x="160" y="12" width="6" height="10" rx="2" fill="#F2B544" /><path d="M190 22 c3 -4 8 -4 10 0 c-3 4 -8 4 -10 0z" fill="#5DA882" />
          <rect x="128" y="2" width="5" height="9" rx="2" fill="#3C96C4" /><path d="M44 30 c3 -4 8 -4 10 0 c-3 4 -8 4 -10 0z" fill="#86C77B" />
        </g>
        <path className="orbit-fx-heart" d="M194 82 C186 75 182 70 185 65 C188 61 192 62 194 66 C196 62 200 61 203 65 C206 70 202 75 194 82Z" fill="#E86A55" />
        <g className="orbit-fx-puffs" fill="#9ED8B6">
          <circle cx="130" cy="156" r="3" style={{ "--orbit-px": "-10px" } as React.CSSProperties} />
          <circle cx="133" cy="157" r="2.4" style={{ "--orbit-px": "8px", animationDelay: ".25s" } as React.CSSProperties} />
          <circle cx="128" cy="158" r="2" style={{ "--orbit-px": "2px", animationDelay: ".5s" } as React.CSSProperties} />
        </g>
        <g className="orbit-fx-zz" fill="#5DA882" fontFamily="Georgia, serif" fontWeight="700">
          <text x="178" y="64" fontSize="18">z</text><text x="186" y="54" fontSize="22">z</text><text x="196" y="42" fontSize="26">Z</text>
        </g>
      </g>}
    </svg>
  );
}

export default OrbitHalo;
