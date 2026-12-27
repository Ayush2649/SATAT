"use client";

import { useState, useMemo } from "react";
import { cn, localDateString, todayString } from "@/lib/utils";
import { plural } from "@/lib/plural";
import { DEFAULT_MACRO_GOALS } from "@/lib/nutrition/goals";
import { trendFuelLabel } from "@/lib/nutrition/goalDisplay";
import {
  bucketTrendDays, describeBucket, RANGE_DAYS, RANGE_TITLE, UNKNOWN,
  type TrendBucket, type TrendDay, type TrendRange,
} from "@/components/dashboard/todayData";
import type { Task, WorkoutSession, MealEntry, MacroGoals } from "@/types";

interface ProgressTrendChartProps {
  sessions?: WorkoutSession[];
  tasks?: Task[];
  allMeals?: MealEntry[];
  goals?: MacroGoals | null;
  /** False: show what was logged, never a comparison with a calorie target. */
  showTarget?: boolean;
  /** History failed to load: show "–" instead of zeros. */
  unavailable?: boolean;
}

interface ChartPoint extends TrendBucket {
  x: number;
  y: number;
}

export default function ProgressTrendChart({
  sessions = [],
  tasks = [],
  allMeals = [],
  goals,
  showTarget = true,
  unavailable = false,
}: ProgressTrendChartProps) {
  const [range, setRange] = useState<TrendRange>("7D");
  const [selectedNodeIndex, setSelectedNodeIndex] = useState<number | null>(null);

  // Compute 100% dynamic points and KPIs based on real database records
  const chartData = useMemo(() => {
    const today = todayString();
    const numDays = RANGE_DAYS[range];
    const goalIsDefault = !goals?.calories;
    const targetKcal = goals?.calories || DEFAULT_MACRO_GOALS.calories;

    const rawDays: TrendDay[] = [];

    for (let i = numDays - 1; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      const ds = localDateString(dt);
      const isToday = ds === today;

      const dayMeals = allMeals.filter((m) => m.date === ds);
      const calories = dayMeals.reduce((acc, m) => acc + (m.macros?.calories || 0), 0);
      const daySessions = sessions.filter((s) => s.date === ds);
      const dayTasks = tasks.filter((t) => t.completedAt && localDateString(new Date(t.completedAt)) === ds);

      const hasMeal = dayMeals.length > 0;
      const hasWorkout = daySessions.length > 0;
      const hasTask = dayTasks.length > 0;

      // 0 to 100% adherence score for the day based on habits logged
      const score = Math.round(((hasMeal ? 1 : 0) + (hasWorkout ? 1 : 0) + (hasTask ? 1 : 0)) / 3 * 100);

      const workoutName = daySessions[0]?.summary && !daySessions[0]?.summary.startsWith("**") && daySessions[0]?.summary.length < 35
        ? daySessions[0]?.summary
        : (daySessions[0]?.exercises?.[0]?.name ? `${daySessions[0].exercises[0].name} +` : (hasWorkout ? "Session complete" : undefined));

      rawDays.push({
        dateStr: ds,
        score,
        mealsCount: dayMeals.length,
        calories,
        workoutName,
        tasksCount: dayTasks.length,
        isToday,
      });
    }

    // Average adherence across elapsed period
    const totalScore = rawDays.reduce((acc, d) => acc + d.score, 0);
    const avgAdherence = Math.round(totalScore / rawDays.length);
    const totalWorkouts = rawDays.filter((d) => !!d.workoutName).length;

    // Fuel calculation from real intake
    const daysWithMeals = rawDays.filter((d) => d.mealsCount > 0);
    const avgCalories = daysWithMeals.length > 0
      ? daysWithMeals.reduce((acc, d) => acc + d.calories, 0) / daysWithMeals.length
      : 0;

    const fuel = trendFuelLabel(avgCalories, targetKcal, showTarget);

    // 7D: one point per day. 30D/90D: one point per 7-day block (see bucketTrendDays).
    const buckets = bucketTrendDays(rawDays, range);
    const xCoords = [40, 148, 256, 364, 472, 580, 660];
    const xFor = (j: number, n: number) =>
      n === 7 ? xCoords[j] : n <= 1 ? 350 : Math.round(40 + (j * 620) / (n - 1));

    const points: ChartPoint[] = buckets.map((src, j) => {
      // Map score 0..100 smoothly into [34, 98]
      const y = Math.round(98 - (src.score / 100) * 64);
      return { ...src, x: xFor(j, buckets.length), y };
    });

    return {
      adherence: `${avgAdherence}%`,
      workouts: plural(totalWorkouts, "session"),
      fuel,
      fuelVsDefault: showTarget && goalIsDefault && avgCalories > 0,
      targetKcal,
      points,
      // Default selection: the latest point (today / this week)
      defaultIndex: points.length - 1,
    };
  }, [range, sessions, allMeals, tasks, goals, showTarget]);

  const activeIdx = selectedNodeIndex !== null ? selectedNodeIndex : chartData.defaultIndex;
  const activePoint = chartData.points[activeIdx] || chartData.points[0];
  const tooltipText = activePoint ? describeBucket(activePoint) : "";

  // With many weekly points, print every other date so labels don't collide.
  const labelEvery = chartData.points.length > 7 ? 2 : 1;

  // Construct smooth monotone cubic Bezier path for SVG
  const pathD = useMemo(() => {
    const pts = chartData.points;
    if (pts.length < 2) return "";
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const smoothing = 0.35;
      const dx = (p1.x - p0.x) * smoothing;
      d += ` C ${p0.x + dx} ${p0.y}, ${p1.x - dx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  }, [chartData.points]);

  const areaD = useMemo(() => {
    if (!pathD) return "";
    const pts = chartData.points;
    const last = pts[pts.length - 1];
    const first = pts[0];
    return `${pathD} L ${last.x} 128 L ${first.x} 128 Z`;
  }, [pathD, chartData.points]);

  return (
    <div className="bg-[#FCFBF9] dark:bg-[#141916] rounded-[28px] p-5 border border-[#1C1917]/[0.06] dark:border-white/[0.07] shadow-xs">
      {/* 1. Header Row — Fixed Single-Line Title without truncation */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="shrink-0">
          <div className="text-xs font-bold tracking-[0.15em] uppercase text-[#6B645A] dark:text-[#6E7872]">
            PROGRESS
          </div>
          <h2 className="font-serif text-[1.15rem] sm:text-xl text-[#1C1917] dark:text-[#F4F1EA] leading-tight whitespace-nowrap">
            {RANGE_TITLE[range]}
          </h2>
        </div>

        {/* 3-Pill Range Switcher */}
        <div role="group" aria-label="Chart range" className="bg-[#EFECE4] dark:bg-[#1C221E] p-1 rounded-full inline-flex items-center gap-0.5 shrink-0">
          {(["7D", "30D", "90D"] as const).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={range === r}
              aria-label={RANGE_TITLE[r]}
              onClick={() => {
                setRange(r);
                setSelectedNodeIndex(null);
              }}
              className={`rounded-full min-h-11 min-w-11 text-xs font-semibold transition-all ${
                range === r
                  ? "bg-[#191D1A] dark:bg-[#1E4D38] text-white dark:text-[#E6F4ED] px-3 font-bold shadow-xs"
                  : "text-[#6B645A] dark:text-[#6E7872] hover:text-[#1C1917] dark:hover:text-[#F4F1EA] px-2.5"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* 2. 3-Column KPI Strip */}
      <div className="bg-[#F6F3EC] dark:bg-[#181E1A] rounded-2xl p-3 grid grid-cols-3 divide-x divide-[#1C1917]/[0.07] dark:divide-white/[0.08] mt-4 text-center">
        {/* Column 1: Adherence */}
        <div className="px-2">
          <div className="text-xs font-bold tracking-wider uppercase text-[#6B645A]">
            ADHERENCE
          </div>
          <div className="flex items-center justify-center gap-1.5 mt-0.5 text-xs font-bold text-[#1C1917] dark:text-[#F4F1EA]">
            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#2D6A4F]" />
            <span>{unavailable ? UNKNOWN : chartData.adherence}</span>
          </div>
        </div>

        {/* Column 2: Workouts (real session count) */}
        <div className="px-2">
          <div className="text-xs font-bold tracking-wider uppercase text-[#6B645A]">
            WORKOUTS
          </div>
          <div className="flex items-center justify-center gap-1 mt-0.5 text-xs font-bold text-[#1C1917] dark:text-[#F4F1EA]">
            <span className="text-[#2D6A4F] dark:text-[#34D399]">{unavailable ? UNKNOWN : chartData.workouts}</span>
          </div>
        </div>

        {/* Column 3: Fuel */}
        <div className="px-2">
          <div className="text-xs font-bold tracking-wider uppercase text-[#6B645A]">
            FUEL
          </div>
          <div className="mt-0.5 text-xs font-bold text-[#2D6A4F] dark:text-[#34D399]">
            {unavailable ? UNKNOWN : chartData.fuel}
          </div>
        </div>
      </div>

      {unavailable ? (
        <p role="status" className="mt-4 text-xs text-[#6B645A] dark:text-[#9CA39E]">
          Couldn&apos;t load your history, so this chart is empty for now.
        </p>
      ) : (
        <>
          {chartData.fuelVsDefault && (
            <p className="mt-2 text-xs text-[#6B645A] dark:text-[#9CA39E]">
              Fuel is compared with the default {chartData.targetKcal.toLocaleString()} kcal goal. Set your own in Fuel.
            </p>
          )}
          {range !== "7D" && (
            <p className="mt-2 text-xs text-[#6B645A] dark:text-[#9CA39E]">Each point is a 7-day average.</p>
          )}

          {/* 3. Smooth Bezier Area Curve SVG + Floating Tooltip */}
          <div className="mt-7 relative pt-4">
            {/* Floating Dark Tooltip Positioned Cleanly Above Curve */}
            <div
              aria-live="polite"
              className="absolute top-0 right-2 sm:right-4 bg-[#191D1A] dark:bg-[#1E2822] text-white dark:text-[#F4F1EA] border border-transparent dark:border-white/10 rounded-full px-3 py-1 text-xs font-semibold shadow-md whitespace-nowrap z-20 pointer-events-none transition-all duration-200 flex items-center gap-1.5"
            >
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#34D399]" />
              <span>{tooltipText}</span>
            </div>

            {/* Full-Width Responsive Bezier Area SVG (decorative; the date buttons below are the accessible controls) */}
            <svg
              viewBox="0 0 700 140"
              className="w-full h-auto overflow-visible block"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="momentumGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2D6A4F" stopOpacity="0.32" />
                  <stop offset="70%" stopColor="#2D6A4F" stopOpacity="0.08" />
                  <stop offset="100%" stopColor="#2D6A4F" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Subtle Horizontal Reference Grid Lines */}
              <line x1="20" y1="34" x2="680" y2="34" stroke="currentColor" strokeDasharray="4 4" className="text-stone-200 dark:text-white/[0.06]" />
              <line x1="20" y1="66" x2="680" y2="66" stroke="currentColor" strokeDasharray="4 4" className="text-stone-200 dark:text-white/[0.06]" />
              <line x1="20" y1="98" x2="680" y2="98" stroke="currentColor" strokeDasharray="4 4" className="text-stone-200 dark:text-white/[0.06]" />

              {/* Area Fill */}
              <path d={areaD} fill="url(#momentumGradient)" />

              {/* Vertical dashed guide line from Active Node down to baseline */}
              {activePoint && (
                <line
                  x1={activePoint.x}
                  y1={activePoint.y}
                  x2={activePoint.x}
                  y2="120"
                  stroke="#2D6A4F"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                  opacity="0.5"
                  className="transition-all duration-300 dark:stroke-[#34D399]"
                />
              )}

              {/* Smooth Bezier Line Stroke */}
              <path
                d={pathD}
                stroke="#2D6A4F"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
                fill="none"
                strokeLinecap="round"
                className="dark:stroke-[#34D399]"
              />

              {/* Circular Markers — mouse/touch only; not focusable inside the hidden SVG */}
              {chartData.points.map((pt, idx) => {
                const isSelected = idx === activeIdx;
                const isToday = pt.isToday;

                return (
                  <g
                    key={idx}
                    className="cursor-pointer group"
                    onClick={() => setSelectedNodeIndex(idx)}
                  >
                    {/* Hit target */}
                    <circle cx={pt.x} cy={pt.y} r="16" fill="transparent" />

                    {/* Outer halo when selected */}
                    {isSelected && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="10"
                        fill="none"
                        stroke={isToday ? "#E05A47" : "#2D6A4F"}
                        strokeWidth="2"
                        opacity="0.35"
                        className="dark:stroke-[#34D399]"
                      />
                    )}

                    {/* Solid Dot sitting dead-center on the curve */}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 6.5 : 5.5}
                      fill={isSelected ? (isToday ? "#E05A47" : "#2D6A4F") : (isToday ? "#E05A47" : "#FCFBF9")}
                      stroke={isToday ? "#E05A47" : (isSelected ? "#FCFBF9" : "#2D6A4F")}
                      strokeWidth={isSelected ? 2.5 : 2}
                      className={cn(
                        "transition-all duration-200",
                        !isSelected && !isToday && "dark:fill-[#141916] dark:stroke-[#34D399]",
                        isSelected && !isToday && "dark:fill-[#34D399] dark:stroke-[#141916]"
                      )}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Bottom X-Axis Labels aligned with the point coordinates */}
            <div className="relative h-11 mt-0.5">
              {chartData.points.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedNodeIndex(idx)}
                  aria-label={describeBucket(pt)}
                  aria-pressed={idx === activeIdx}
                  style={{ left: `${(pt.x / 700) * 100}%` }}
                  className={cn(
                    "absolute top-0 -translate-x-1/2 h-11 flex items-center justify-center whitespace-nowrap text-xs font-semibold transition-colors cursor-pointer",
                    chartData.points.length > 7 ? "min-w-6" : "min-w-11",
                    idx === activeIdx
                      ? "text-[#2D6A4F] dark:text-[#34D399] font-bold"
                      : pt.isToday
                      ? "text-[#B8432F] dark:text-[#F87171] font-bold"
                      : "text-[#6B645A] dark:text-[#6E7872] hover:text-[#1C1917] dark:hover:text-[#F4F1EA]"
                  )}
                >
                  <span aria-hidden="true">
                    {idx % labelEvery === 0 ? pt.label : "·"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
