"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLandingAuth } from "@/hooks/useLandingAuth";
import { BILLING_CHANGED_EVENT, type PricingPlan } from "@/lib/pricing";
import { formatUntil, type PassId, type ProStatus } from "@/lib/billing/passes";
import { buyPass } from "@/lib/billing/checkout";

const BUTTON = "press whitespace-nowrap inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]";

type Billing = { signedIn: boolean; paymentsReady: boolean } & Partial<ProStatus>;
type Dialog = { kind: "soon" } | { kind: "done"; title: string; body: string };

/** The one interactive part of each plan card. */
export default function PlanActions({ plan }: { plan: PricingPlan }) {
  const { isAuthenticated, busy, handleStartOrSignIn } = useLandingAuth();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [working, setWorking] = useState<"trial" | "pay" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Paid, waiting for the money to be collected: no second payment, and Pro shows as soon as it is on.
  const [confirming, setConfirming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Whether payments are open, and what this account already has (the Free card too, for "Included in Pro").
  useEffect(() => {
    let alive = true;
    fetch("/api/billing/status", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(b => { if (alive && b) setBilling(b); })
      .catch(() => { /* buttons keep the coming-soon behaviour */ });
    return () => { alive = false; };
  }, [plan.id, isAuthenticated]);

  useEffect(() => {
    if (!dialog) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setDialog(null); triggerRef.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  const heldUntil = billing?.proUntil ?? 0;
  useEffect(() => {
    if (!confirming) return;
    let checks = 0;
    const timer = setInterval(async () => {
      if (++checks >= 30) clearInterval(timer);
      const next = await fetch("/api/billing/status", { cache: "no-store" }).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (next?.plan !== "pro" || (next.proUntil ?? 0) <= heldUntil) return;
      setBilling(next);
      setConfirming(false);
      window.dispatchEvent(new Event(BILLING_CHANGED_EVENT));
    }, 10_000);
    return () => clearInterval(timer);
  }, [confirming, heldUntil]);

  const close = () => { setDialog(null); triggerRef.current?.focus(); };

  if (plan.id === "free") {
    return isAuthenticated ? (
      <p className={`${BUTTON} border border-[#1C1917]/15 dark:border-white/15 text-[#44403C] dark:text-[#D6D3CC]`}>
        {billing?.plan === "pro" ? "Included in Pro" : "Your current plan"}
      </p>
    ) : (
      <button type="button" disabled={busy} onClick={() => handleStartOrSignIn("/dashboard")}
        className={`${BUTTON} border border-[#1C1917]/20 dark:border-white/20 text-[#1C1917] dark:text-[#F4F1EA] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-60`}>
        {busy ? "Opening Google…" : "Start free"}
      </button>
    );
  }

  const passId = plan.id as PassId;
  const ready = billing?.paymentsReady === true;
  const isPro = billing?.plan === "pro";
  const canTrial = ready && isAuthenticated && billing?.trialAvailable === true && !isPro;
  // Until payments are open the button keeps its original wording and opens the coming-soon note.
  const label = !ready || !isAuthenticated || canTrial ? "Start 7-day free trial" : isPro ? "Add more time" : `Get ${plan.name}`;

  const pay = async () => {
    setError(null);
    setWorking("pay");
    const result = await buyPass(passId);
    setWorking(null);
    if (result.outcome === "paid") {
      setBilling(b => ({ signedIn: true, paymentsReady: true, ...b, ...result.status }));
      window.dispatchEvent(new Event(BILLING_CHANGED_EVENT));
      setDialog({ kind: "done", title: "You're on Pro", body: result.status.proUntil ? `Pro is on until ${formatUntil(result.status.proUntil)}. Thank you for supporting SATAT.` : "Pro is on. Thank you for supporting SATAT." });
    } else if (result.outcome === "pending") {
      setConfirming(true);
      setDialog({ kind: "done", title: "Payment received", body: "Your bank is still confirming it. Pro will switch on by itself, usually within a few minutes. Please don't pay again." });
    } else if (result.outcome === "error") {
      setError(result.message);
    }
  };

  const startTrial = async () => {
    setError(null);
    setWorking("trial");
    try {
      const res = await fetch("/api/billing/trial", { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error || "We couldn't start your trial. Please try again.");
        if (body?.code === "TRIAL_USED") setBilling(b => (b ? { ...b, trialAvailable: false } : b));
        return;
      }
      setBilling(b => ({ signedIn: true, paymentsReady: true, ...b, ...body }));
      window.dispatchEvent(new Event(BILLING_CHANGED_EVENT));
      setDialog({ kind: "done", title: "Your 7-day trial has started", body: body?.proUntil ? `You have Pro until ${formatUntil(body.proUntil)}. Nothing will be charged; afterwards you can buy a pass or stay on Free.` : "You have Pro for 7 days. Nothing will be charged." });
    } catch {
      setError("We couldn't start your trial. Please try again.");
    } finally {
      setWorking(null);
    }
  };

  const onPrimary = () => {
    if (!ready) return setDialog({ kind: "soon" });
    if (!isAuthenticated) return void handleStartOrSignIn("/pricing");
    return void (canTrial ? startTrial() : pay());
  };

  return (
    <>
      <button ref={triggerRef} type="button" onClick={onPrimary} disabled={working !== null || busy || confirming} aria-busy={working !== null || confirming}
        aria-haspopup={ready ? undefined : "dialog"}
        className={`${BUTTON} disabled:opacity-60 ${plan.featured
          ? "bg-[#2D6A4F] text-white hover:bg-[#23533D]"
          : "bg-[#1A1410] text-white hover:bg-[#2A221C] dark:bg-[#F4F1EA] dark:text-[#1A1410] dark:hover:bg-white"}`}>
        {confirming ? "Confirming payment…" : working === "trial" ? "Starting your trial…" : working === "pay" ? "Opening payment…" : label}
      </button>

      {canTrial && (
        <button type="button" onClick={pay} disabled={working !== null || confirming}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center text-xs font-semibold text-[#44403C] dark:text-[#D6D3CC] underline underline-offset-4 disabled:opacity-60">
          Or pay {plan.price} now
        </button>
      )}

      {/* Said before paying, not only in the policy. Opens in a new tab so nobody loses their place. */}
      <p className="mt-2 text-center text-xs text-[#57534E] dark:text-[#9CA39E]">
        Payments are final.{" "}
        <Link href="/refunds" target="_blank" rel="noopener" className="whitespace-nowrap underline underline-offset-2">Refund policy</Link>
      </p>

      {isPro && billing?.proUntil && (
        <p className="mt-2 text-center text-xs text-[#57534E] dark:text-[#9CA39E]">
          {billing.onTrial ? "Trial" : "Pro"} until {formatUntil(billing.proUntil)}
        </p>
      )}

      {error && <p role="alert" className="mt-2 text-center text-xs font-semibold text-[#B8432F] dark:text-[#F0A090]">{error}</p>}

      {dialog && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4" onClick={close}>
          <div role="dialog" aria-modal="true" aria-labelledby={`dialog-${plan.id}`} onClick={e => e.stopPropagation()}
            className="popup w-full max-w-sm rounded-3xl bg-[#FCFBF9] dark:bg-[#141916] p-6 text-left shadow-2xl">
            {dialog.kind === "soon" ? (
              <>
                <h2 id={`dialog-${plan.id}`} className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F4F1EA]">Pro is coming soon</h2>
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
              </>
            ) : (
              <>
                <h2 id={`dialog-${plan.id}`} className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F4F1EA]">{dialog.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#44403C] dark:text-[#D6D3CC]">{dialog.body}</p>
                <div className="mt-5 flex flex-col gap-2">
                  <Link href="/dashboard" className={`${BUTTON} bg-[#2D6A4F] text-white hover:bg-[#23533D]`}>Go to SATAT</Link>
                  <button ref={closeRef} type="button" onClick={close}
                    className={`${BUTTON} text-[#1C1917] dark:text-[#F4F1EA] hover:bg-black/5 dark:hover:bg-white/5`}>Close</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
