"use client";

import { useState } from "react";
import { Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/ui/haptics";

/** The pieces of one set row, shared by the phone and desktop layouts. */

export function NumberField({
  label,
  value,
  onChange,
  max,
  decimal = false,
  className,
}: {
  label: string;
  value: number;
  onChange: (raw: string) => void;
  max: number;
  decimal?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("set-field rounded-xl border border-[#1C1917]/[0.08] dark:border-white/10 bg-[#F6F3EC]", className)}>
      <input
        type="number"
        inputMode={decimal ? "decimal" : "numeric"}
        min={0}
        max={max}
        step={decimal ? "any" : 1}
        aria-label={label}
        placeholder="0"
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        className="set-input bg-transparent text-[#1C1917]"
      />
    </span>
  );
}

export function DoneTick({ done, label, onToggle }: { done: boolean; label: string; onToggle: () => void }) {
  // Only a tap plays the ripple, so a restored workout opens calmly.
  const [justDone, setJustDone] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={label}
      data-just-done={justDone && done}
      onClick={() => {
        haptic(done ? "tap" : "success");
        setJustDone(!done);
        onToggle();
      }}
      className="done-tick press h-11 w-11 rounded-full inline-flex items-center justify-center cursor-pointer"
    >
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle className="tick-ripple" cx="16" cy="16" r="15" />
        <circle className="tick-ring" cx="16" cy="16" r="15" />
        <path className="tick-hint" d="M10.5 16.5l3.8 3.8 7.4-8" />
        <circle className="tick-fill" cx="16" cy="16" r="15.75" />
        <path className="tick-mark" pathLength={1} d="M10.5 16.5l3.8 3.8 7.4-8" />
      </svg>
    </button>
  );
}

/** The set's number, or a minus button while sets are being removed. */
export function SetNumber({ n, removing, label, onRemove }: { n: number; removing: boolean; label: string; onRemove: () => void }) {
  if (!removing) {
    return (
      <span className="w-6 h-6 rounded-full bg-[#EFECE4] text-[#57534E] text-xs font-semibold tabular-nums inline-flex items-center justify-center">
        {n}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={label}
      className="press h-11 w-11 -mx-2.5 inline-flex items-center justify-center rounded-full cursor-pointer"
    >
      <span className="icon-in w-6 h-6 rounded-full bg-[#B23D2D] text-white inline-flex items-center justify-center">
        <Minus className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />
      </span>
    </button>
  );
}
