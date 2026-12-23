"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { inPlayApp } from "@/lib/playApp";
import { AI_LIMIT_EVENT, type UpgradeOffer } from "@/lib/ai/limitPrompt";

const BUTTON = "inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors";

/** Offers Pro when a Free account uses up a monthly AI allowance. Mounted once in the dashboard. */
export default function UpgradePrompt() {
  const [offer, setOffer] = useState<UpgradeOffer | null>(null);
  const primaryRef = useRef<HTMLAnchorElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onLimit = (e: Event) => setOffer((e as CustomEvent<UpgradeOffer>).detail ?? null);
    window.addEventListener(AI_LIMIT_EVENT, onLimit);
    return () => window.removeEventListener(AI_LIMIT_EVENT, onLimit);
  }, []);

  useEffect(() => {
    if (!offer) return;
    (inPlayApp() ? closeRef : primaryRef).current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOffer(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [offer]);

  if (!offer) return null;

  return (
    <div className="tour-backdrop fixed inset-0 z-[210] flex items-end sm:items-center justify-center bg-black/55 p-3 sm:p-4" onClick={() => setOffer(null)}>
      <div role="dialog" aria-modal="true" aria-labelledby="upgrade-title" onClick={e => e.stopPropagation()}
        className="tour-panel popup w-full max-w-sm rounded-[28px] bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.06] dark:border-white/[0.08] p-6 text-left shadow-2xl">
        <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-[#2D6A4F]/10 dark:bg-[#34D399]/15">
          <Sparkles className="w-6 h-6 text-[#2D6A4F] dark:text-[#34D399]" aria-hidden />
        </div>
        <h2 id="upgrade-title" className="mt-4 font-serif text-2xl text-[#1C1917] dark:text-[#F4F1EA] leading-tight">
          You&apos;ve used this month&apos;s free {offer.label}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
          Free includes {offer.freeLimit} {offer.label} a month. Pro includes {offer.proLimit}. Everything you&apos;ve logged is safe, and you can keep adding entries by hand.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Link ref={primaryRef} href="/pricing" onClick={() => setOffer(null)} className={`${BUTTON} web-only bg-[#2D6A4F] text-white hover:bg-[#23533D]`}>
            See Pro
          </Link>
          <button ref={closeRef} type="button" onClick={() => setOffer(null)} className={`${BUTTON} text-[#1C1917] dark:text-[#F4F1EA] hover:bg-black/5 dark:hover:bg-white/5`}>
            <span className="web-only">Not now</span><span className="play-only">Got it</span>
          </button>
        </div>
      </div>
    </div>
  );
}
