"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import { buttonClass } from "@/components/ui/Button";
import { cardClass } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import type { MemoryItem } from "@/lib/orbit/memory";
import { whenWords, type OrbitPromise } from "@/lib/orbit/promises";
import { cn, todayString } from "@/lib/utils";

const MUTED = "text-xs leading-relaxed text-[#57534E] dark:text-[#9CA39E]";

/** A plan, said the way the rest of the list is. */
const planText = (p: OrbitPromise) => `Orbit will ask about: ${p.text} ${whenWords(p, todayString()).replace(/ (?=[AP]M)/, "\u00A0")}`;

/** What Orbit remembers about the person, with a way to remove one thing or all of it. */
export default function OrbitMemorySettings() {
  const { toast } = useToast();
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch("/api/orbit/memory", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const { items: facts = [], promises = [] } = (await res.json()) as { items?: MemoryItem[]; promises?: OrbitPromise[] };
      setItems([...facts, ...promises.map((p) => ({ id: p.id, text: planText(p), savedAt: p.savedAt }))]);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const forget = async (id: string | "all") => {
    if (busy) return;
    setBusy(id);
    try {
      const res = await fetch("/api/orbit/memory", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id === "all" ? { all: true } : { id }),
      });
      if (!res.ok) throw new Error();
      setItems((now) => (id === "all" ? [] : (now ?? []).filter((i) => i.id !== id)));
      setConfirmAll(false);
      toast(id === "all" ? "Orbit has forgotten everything on this list." : "Forgotten.", "success");
    } catch {
      toast("Couldn't forget that. Try again.", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={cn(cardClass({ size: "md" }), "p-5")}>
      <p className={MUTED}>Things you told Orbit about yourself, so its advice fits you. Remove anything you don&apos;t want it to use.</p>

      {failed ? (
        <div role="alert" className="mt-3 flex items-center justify-between gap-3">
          <p className={MUTED}>Couldn&apos;t load this list.</p>
          <button type="button" onClick={load} className={"btn-secondary text-xs min-h-11 px-4 whitespace-nowrap"}>Try again</button>
        </div>
      ) : items === null ? (
        <div role="status" aria-label="Loading what Orbit remembers" className="mt-3 space-y-2 animate-pulse">
          <div className="h-11 rounded-xl bg-black/5 dark:bg-white/5" />
          <div className="h-11 rounded-xl bg-black/5 dark:bg-white/5" />
        </div>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-[#1C1917] dark:text-[#F4F1EA]">Nothing yet. Tell Orbit something like “my knee hurts on squats” or “I train at 7 in the evening”.</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-[#1C1917]/[0.06] dark:divide-white/[0.08]">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1 break-words text-sm text-[#1C1917] dark:text-[#F4F1EA]">{item.text}</span>
                <button type="button" onClick={() => forget(item.id)} disabled={busy !== null} aria-label={`Forget “${item.text}”`}
                  className="press grid h-11 w-11 flex-none place-items-center rounded-full text-[#6B645A] hover:text-[#B8432F] disabled:opacity-50 dark:text-[#9CA39E]">
                  {busy === item.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setConfirmAll(true)} disabled={busy !== null}
            className="press mt-2 inline-flex min-h-11 items-center whitespace-nowrap rounded-full border border-[#C94A38]/30 px-4 text-xs font-bold text-[#B8432F] hover:bg-red-500/10 disabled:opacity-50">
            Forget everything
          </button>
        </>
      )}

      {confirmAll && (
        <Sheet
          variant="dialog"
          title="Forget everything?"
          onClose={() => { if (!busy) setConfirmAll(false); }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmAll(false)} disabled={busy !== null} className="btn-secondary text-xs min-h-11 px-4">Cancel</button>
              <button type="button" onClick={() => forget("all")} disabled={busy !== null} aria-busy={busy === "all"} className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}>
                {busy === "all" && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                {busy === "all" ? "Forgetting…" : "Forget everything"}
              </button>
            </div>
          }
        >
          <p className="text-sm text-[#57534E] dark:text-[#9CA39E]">This clears the list and can&apos;t be undone. Your meals, workouts and tasks stay.</p>
        </Sheet>
      )}
    </div>
  );
}
