"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Moon, Sun, Laptop } from "lucide-react";

const OPTIONS = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Laptop },
] as const;

export default function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div role="status" aria-label="Loading appearance options" className="rounded-2xl p-4 flex gap-2 animate-pulse bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.06] dark:border-white/[0.07]">
        <div className="h-11 flex-1 bg-black/5 dark:bg-white/5 rounded-xl" />
        <div className="h-11 flex-1 bg-black/5 dark:bg-white/5 rounded-xl" />
        <div className="h-11 flex-1 bg-black/5 dark:bg-white/5 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="rounded-2xl p-4 sm:p-5 bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.06] dark:border-white/[0.07] shadow-sm">
      <p className="text-xs mb-3 text-[#57534E] dark:text-[#9CA39E]">
        Choose light or dark, or follow your device&apos;s setting.
      </p>

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Theme">
        {OPTIONS.map(({ id, label, icon: Icon }) => {
          const isSelected = (theme ?? "system") === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={isSelected}
              // next-themes owns the <html> class; never toggle it by hand.
              onClick={() => setTheme(id)}
              className={`min-h-11 flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl text-xs font-semibold transition-all ${
                isSelected
                  ? "bg-[#2D6A4F]/10 dark:bg-[#1E4D38] border border-[#2D6A4F] dark:border-[#34D399]/40 text-[#2D6A4F] dark:text-[#6EE7B7] shadow-sm"
                  : "bg-[#EFECE4]/60 dark:bg-[#1C221E] border border-[#1C1917]/[0.06] dark:border-white/[0.06] text-[#57534E] dark:text-[#9CA39E] hover:border-[#1C1917]/20 dark:hover:border-white/20"
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
