"use client";

import { useMemo, useState } from "react";
import { Dumbbell, Plus, Search, X } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { cn } from "@/lib/utils";
import { findExerciseGuide, normalizeExerciseName } from "@/lib/workouts/exerciseGuides";
import { EXERCISE_FILTERS, mainMuscle, suggestExercises, type ExerciseFilter } from "@/lib/workouts/exerciseSearch";

const ROW = "press press-soft w-full min-h-14 px-2 py-1.5 rounded-2xl flex items-center gap-3 text-left cursor-pointer hover:bg-[#EFECE4]/70 dark:hover:bg-white/[0.06]";

/** Pick an exercise from the list, or type one that is not in it. With `renaming`, it changes that exercise's name instead. */
export default function AddExerciseSheet({ own, renaming, onAdd, onClose }: {
  /** Exercises the user has logged before, newest first. */
  own: string[];
  /** The name being changed. */
  renaming?: string;
  onAdd: (name: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(renaming ?? "");
  const [filter, setFilter] = useState<ExerciseFilter | null>(null);
  const typed = query.trim();
  const searched = typed === renaming ? "" : typed;
  const found = useMemo(
    () => suggestExercises(searched, own, filter ? 120 : searched ? 20 : 30, filter ?? undefined).filter((s) => s.name !== renaming),
    [searched, own, renaming, filter],
  );
  const exact = found.some((s) => normalizeExerciseName(s.name) === normalizeExerciseName(typed));

  return (
    <Sheet
      title={renaming ? "Edit exercise name" : "Add exercise"}
      description={renaming ? "Your sets and ticks are kept." : undefined}
      onClose={onClose}
      footer={renaming ? (
        <button
          type="submit"
          form="exercise-name"
          disabled={!typed || typed === renaming}
          className={cn(buttonClass({ variant: "accent" }), "w-full min-h-12 whitespace-nowrap")}
        >
          Save name
        </button>
      ) : undefined}
    >
      <form
        id="exercise-name"
        onSubmit={(e) => {
          e.preventDefault();
          if (!typed) return;
          if (renaming) return onAdd(typed);
          onAdd(exact ? found.find((s) => normalizeExerciseName(s.name) === normalizeExerciseName(typed))!.name : typed);
        }}
      >
        <label className="flex items-center gap-2 min-h-12 px-3.5 rounded-2xl bg-[#F6F3EC] dark:bg-[#1E2621] border border-[#1C1917]/[0.08] dark:border-white/10">
          <Search className="w-4 h-4 shrink-0 text-[#6B645A]" aria-hidden="true" />
          <span className="sr-only">Exercise name</span>
          <input
            data-autofocus
            type="text"
            value={query}
            maxLength={60}
            autoComplete="off"
            enterKeyHint="done"
            placeholder="Search or type a name"
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base text-[#1C1917] dark:text-[#F4F1EA] outline-none"
          />
          {renaming && query && (
            <button
              type="button"
              aria-label="Clear name"
              onClick={(e) => {
                setQuery("");
                e.currentTarget.closest("form")?.querySelector("input")?.focus();
              }}
              className="press min-h-11 min-w-11 -mr-2.5 flex items-center justify-center text-[#6B645A] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </label>
      </form>

      <div role="group" aria-label="Show only" className="-mx-1 mt-3 px-1 flex gap-1.5 overflow-x-auto no-scrollbar">
        {EXERCISE_FILTERS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={filter === name}
            onClick={() => setFilter(filter === name ? null : name)}
            className="filter-chip press"
          >
            {name}
          </button>
        ))}
      </div>

      {renaming && found.length > 0 && <p className="mt-4 text-xs font-semibold text-[#6B645A] dark:text-[#A8A29E]">Or pick another exercise</p>}
      <ul className={cn("-mx-2 space-y-0.5", renaming ? "mt-1" : "mt-3")}>
        {found.map((s) => {
          const photo = findExerciseGuide(s.name)?.photos[0];
          return (
            <li key={s.name}>
              <button type="button" onClick={() => onAdd(s.name)} className={ROW}>
                <span className="w-11 h-11 rounded-xl overflow-hidden shrink-0 flex items-center justify-center bg-[#E0F2E9] text-[#2D6A4F] dark:bg-[#1E2621] dark:text-[#6EE7B7]">
                  {photo
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={photo} alt="" width={44} height={44} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    : <Dumbbell className="w-4 h-4" aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EA] truncate">{s.name}</span>
                  <span className="block text-xs text-[#6B645A] dark:text-[#A8A29E] truncate">
                    {[mainMuscle(s.name), s.mine && "Done before"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {!renaming && <Plus className="w-4 h-4 shrink-0 text-[#2D6A4F]" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
        {found.length === 0 && filter && (
          <li className="px-2 py-3 text-sm text-[#6B645A] dark:text-[#A8A29E]">Nothing under {filter} matches. Tap {filter} again to search everything.</li>
        )}
        {typed && !exact && !renaming && (
          <li>
            <button type="button" onClick={() => onAdd(typed)} className={ROW}>
              <span className="w-11 h-11 rounded-xl shrink-0 flex items-center justify-center bg-[#EFECE4] dark:bg-[#1E2621] text-[#57534E] dark:text-[#F4F1EA]">
                <Plus className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EA] truncate">Add “{typed}”</span>
            </button>
          </li>
        )}
      </ul>
    </Sheet>
  );
}
