"use client";

import { useMemo, useState } from "react";
import { Dumbbell, Plus, Search } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import { findExerciseGuide, normalizeExerciseName } from "@/lib/workouts/exerciseGuides";
import { mainMuscle, suggestExercises } from "@/lib/workouts/exerciseSearch";

const ROW = "press press-soft w-full min-h-14 px-2 py-1.5 rounded-2xl flex items-center gap-3 text-left cursor-pointer hover:bg-[#EFECE4]/70 dark:hover:bg-white/[0.06]";

/** Pick an exercise from the list, or type one that is not in it. */
export default function AddExerciseSheet({ own, onAdd, onClose }: {
  /** Exercises the user has logged before, newest first. */
  own: string[];
  onAdd: (name: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const found = useMemo(() => suggestExercises(typed, own, typed ? 12 : 20), [typed, own]);
  const exact = found.some((s) => normalizeExerciseName(s.name) === normalizeExerciseName(typed));

  return (
    <Sheet title="Add exercise" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!typed) return;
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
        </label>
      </form>

      <ul className="mt-3 -mx-2 space-y-0.5">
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
                <Plus className="w-4 h-4 shrink-0 text-[#2D6A4F]" aria-hidden="true" />
              </button>
            </li>
          );
        })}
        {typed && !exact && (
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
