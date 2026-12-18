"use client";

import { cn } from "@/lib/utils";
import { haptic } from "@/lib/ui/haptics";

/**
 * iOS-style segmented control: equal segments with a thumb that slides
 * to the selected one.
 */
export interface SegmentedControlProps<T extends string> {
  /** Accessible name for the group. */
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  /** Text shown for an option, when it differs from its value. */
  format?: (value: T) => React.ReactNode;
  className?: string;
}

export default function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  format,
  className,
}: SegmentedControlProps<T>) {
  const index = Math.max(0, options.indexOf(value));
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "relative grid p-1 rounded-full bg-[#EFECE4] dark:bg-[#1A201C] border border-[#1C1917]/[0.05] dark:border-white/[0.06]",
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span aria-hidden="true" className="absolute inset-1 pointer-events-none">
        <span
          className="segmented-thumb block h-full rounded-full bg-[#FCFBF9] dark:bg-[#2D6A4F] shadow-[0_1px_3px_rgba(28,25,23,0.14)]"
          style={{ width: `${100 / options.length}%`, transform: `translateX(${index * 100}%)` }}
        />
      </span>
      {options.map((option) => {
        const selected = option === options[index];
        return (
          <button
            key={option}
            type="button"
            aria-pressed={selected}
            onClick={() => {
              if (!selected) haptic("tap");
              onChange(option);
            }}
            className={cn(
              "press relative z-[1] min-h-11 px-1.5 rounded-full text-xs font-semibold cursor-pointer truncate",
              selected ? "text-[#1C1917] dark:text-white" : "text-[#57534E] dark:text-[#9CA39E] hover:text-[#1C1917] dark:hover:text-white",
            )}
          >
            {format ? format(option) : option}
          </button>
        );
      })}
    </div>
  );
}
