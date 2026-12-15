"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLandingAuth } from "@/hooks/useLandingAuth";
import type { PricingPlan } from "@/lib/pricing";

const BUTTON = "inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]";

/** The one interactive part of each plan card. */
export default function PlanActions({ plan }: { plan: PricingPlan }) {
  const { isAuthenticated, busy, handleStartOrSignIn } = useLandingAuth();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); triggerRef.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => { setOpen(false); triggerRef.current?.focus(); };

  if (plan.id === "free") {
    return isAuthenticated ? (
      <p className={`${BUTTON} border border-[#1C1917]/15 dark:border-white/15 text-[#44403C] dark:text-[#D6D3CC]`}>Your current plan</p>
    ) : (
      <button type="button" disabled={busy} onClick={() => handleStartOrSignIn("/dashboard")}
        className={`${BUTTON} border border-[#1C1917]/20 dark:border-white/20 text-[#1C1917] dark:text-[#F4F1EA] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-60`}>
        {busy ? "Opening Google…" : "Start free"}
      </button>
    );
  }

  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        className={`${BUTTON} ${plan.featured
          ? "bg-[#2D6A4F] text-white hover:bg-[#23533D]"
          : "bg-[#1A1410] text-white hover:bg-[#2A221C] dark:bg-[#F4F1EA] dark:text-[#1A1410] dark:hover:bg-white"}`}>
        Start 7-day free trial
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4" onClick={close}>
          <div role="dialog" aria-modal="true" aria-labelledby={`soon-${plan.id}`} onClick={e => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#FCFBF9] dark:bg-[#141916] p-6 text-left shadow-2xl">
            <h2 id={`soon-${plan.id}`} className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F4F1EA]">Pro is coming soon</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
              You can&apos;t buy Pro yet. Everything in Free works today, and Pro will start with a 7-day free trial when it launches.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              {isAuthenticated ? (
                <Link href="/dashboard" className={`${BUTTON} bg-[#2D6A4F] text-white hover:bg-[#23533D]`}>Keep using Free</Link>
              ) : (
                <button type="button" onClick={() => handleStartOrSignIn("/dashboard")} className={`${BUTTON} bg-[#2D6A4F] text-white hover:bg-[#23533D]`}>Start free</button>
              )}
              <button ref={closeRef} type="button" onClick={close}
                className={`${BUTTON} text-[#1C1917] dark:text-[#F4F1EA] hover:bg-black/5 dark:hover:bg-white/5`}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
