// The app's small day ring: Eat, Move and Do as three arcs. Used by the timeline and the month.
import React from "react";
export default function DayRing({ e, m, d, day, width = 4.4 }: { e: number; m: number; d: number; day?: number; width?: number }) {
  return (
    <svg className="lring" viewBox="0 0 40 40" aria-hidden="true">
      {([[e, "--eat"], [m, "--move"], [d, "--do"]] as [number, string][]).map(([v, c], i) => (
        <g key={i} transform={`rotate(${-75 + i * 120} 20 20)`} strokeWidth={width}>
          <circle cx="20" cy="20" r="16" pathLength={100} className="lring-t" strokeDasharray="25 75" />
          <circle cx="20" cy="20" r="16" pathLength={100} className="lring-f" stroke={`var(${c})`} strokeDasharray={`${25 * v} 100`} opacity={v ? 1 : 0} />
        </g>
      ))}
      {day !== undefined && <text x="20" y="24">{day}</text>}
    </svg>
  );
}
