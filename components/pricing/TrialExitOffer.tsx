"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatUntil } from "@/lib/billing/passes";
import { inPlayApp } from "@/lib/playApp";
import { BILLING_CHANGED_EVENT, TRIAL_OFFER_SEEN_KEY, leavesPricing, shouldOfferTrial, type OfferBilling } from "@/lib/pricing";

const BUTTON = "press whitespace-nowrap inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]";

const seenBefore = () => { try { return localStorage.getItem(TRIAL_OFFER_SEEN_KEY) === "1"; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(TRIAL_OFFER_SEEN_KEY, "1"); } catch { /* private mode */ } };

/**
 * Shown once, when someone who can still start a trial leaves /pricing without buying:
 * a link or Back tap, or the mouse heading for the tab bar on desktop.
 * "No thanks" carries on to wherever they were going.
 */
export default function TrialExitOffer() {
  const [billing, setBilling] = useState<OfferBilling | null>(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "working" | "done">("idle");
  const [until, setUntil] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const proceedRef = useRef<(() => void) | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const eligibleRef = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/billing/status", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(b => { if (alive && b) setBilling(b); })
      .catch(() => {});
    const stand = () => { eligibleRef.current = false; };
    window.addEventListener(BILLING_CHANGED_EVENT, stand);
    return () => { alive = false; window.removeEventListener(BILLING_CHANGED_EVENT, stand); };
  }, []);

  useEffect(() => { eligibleRef.current = !inPlayApp() && shouldOfferTrial(billing, seenBefore()); }, [billing]);

  const show = useCallback((proceed: (() => void) | null) => {
    eligibleRef.current = false;
    markSeen();
    proceedRef.current = proceed;
    setOpen(true);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!eligibleRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = (e.target as Element | null)?.closest?.("a[href], [data-leaves-page]");
      if (!el || el.closest("[data-trial-offer]")) return;
      if (el.tagName === "A") {
        const a = el as HTMLAnchorElement;
        if (!leavesPricing(a.getAttribute("href") || "", location.origin, a.target)) return;
        e.preventDefault();
        e.stopPropagation();
        show(() => location.assign(a.href));
      } else {
        const button = el as HTMLElement;
        e.preventDefault();
        e.stopPropagation();
        // Let the original Back run once the offer is dismissed.
        show(() => { button.removeAttribute("data-leaves-page"); button.click(); });
      }
    };
    const onMouseOut = (e: MouseEvent) => {
      if (eligibleRef.current && !e.relatedTarget && e.clientY <= 0) show(null);
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("mouseout", onMouseOut);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("mouseout", onMouseOut); };
  }, [show]);

  const dismiss = useCallback(() => {
    setOpen(false);
    const go = proceedRef.current;
    proceedRef.current = null;
    if (state !== "done") go?.();
  }, [state]);

  useEffect(() => {
    if (!open) return;
    primaryRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") dismiss(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismiss]);

  const startTrial = async () => {
    setError(null);
    setState("working");
    try {
      const res = await fetch("/api/billing/trial", { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) { setState("idle"); setError(body?.error || "We couldn't start your trial. Please try again."); return; }
      setUntil(typeof body?.proUntil === "number" ? body.proUntil : null);
      setState("done");
      window.dispatchEvent(new Event(BILLING_CHANGED_EVENT));
    } catch {
      setState("idle");
      setError("We couldn't start your trial. Please try again.");
    }
  };

  if (!open) return null;

  return (
    <div data-trial-offer className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4" onClick={dismiss}>
      <div role="dialog" aria-modal="true" aria-labelledby="trial-offer-title" onClick={e => e.stopPropagation()}
        className="rise-in popup w-full max-w-sm rounded-3xl bg-[#FCFBF9] dark:bg-[#141916] p-6 text-left shadow-2xl">
        {state === "done" ? (
          <>
            <h2 id="trial-offer-title" className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F4F1EA]">Your 7-day trial has started</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
              {until ? `You have Pro until ${formatUntil(until)}. ` : "You have Pro for 7 days. "}Nothing will be charged.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <Link href="/dashboard" className={`${BUTTON} bg-[#2D6A4F] text-white hover:bg-[#23533D]`}>Go to SATAT</Link>
              <button type="button" onClick={dismiss} className={`${BUTTON} text-[#1C1917] dark:text-[#F4F1EA] hover:bg-black/5 dark:hover:bg-white/5`}>Close</button>
            </div>
          </>
        ) : (
          <>
            <h2 id="trial-offer-title" className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F4F1EA]">Try Pro free for 7 days</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">
              No payment needed. You get every Pro feature for a week, then pick a pass or stay on Free.
            </p>
            {error && <p role="alert" className="mt-3 text-xs font-semibold text-[#B8432F] dark:text-[#F0A090]">{error}</p>}
            <div className="mt-5 flex flex-col gap-2">
              <button ref={primaryRef} type="button" onClick={startTrial} disabled={state === "working"} aria-busy={state === "working"}
                className={`${BUTTON} bg-[#2D6A4F] text-white hover:bg-[#23533D] disabled:opacity-60`}>
                {state === "working" ? "Starting your trial…" : "Start my free trial"}
              </button>
              <button type="button" onClick={dismiss} disabled={state === "working"}
                className={`${BUTTON} text-[#1C1917] dark:text-[#F4F1EA] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-60`}>No thanks</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
