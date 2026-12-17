"use client";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, Droplets, Loader2, Minus, Plus, RefreshCw } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { todayString } from "@/lib/utils";
import { WATER_GOAL_ML, WATER_STEP_ML, formatWater, waterProgress } from "@/lib/health/water";

export type WaterState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; ml: number; goal: number };

const SAVE_FAILED = "Couldn't save your water. Try again.";
/** Sent after a save so every Water card on the page reloads. */
const WATER_UPDATED = "satat:water-updated";
/** Sent by Orbit after it changes data. */
const DATA_REFRESH = "satat:data-refresh";

// Home mounts the card twice (phone and desktop layouts), so loads for the same
// day share one request while it is in flight.
const inFlight = new Map<string, Promise<WaterState>>();

const toState = (d: any): WaterState =>
  d && typeof d.ml === "number" && d.ml >= 0
    ? { status: "ready", ml: d.ml, goal: typeof d.goal === "number" && d.goal > 0 ? d.goal : WATER_GOAL_ML }
    : { status: "error" };

/** Loads one day's water. Any failure is the error state, never zero. Exported for tests. */
export function fetchDayWater(date: string, fetchImpl: typeof fetch = fetch): Promise<WaterState> {
  const pending = inFlight.get(date);
  if (pending) return pending;
  const load = (async (): Promise<WaterState> => {
    try {
      const res = await fetchImpl(`/api/health/water?date=${encodeURIComponent(date)}`, { cache: "no-store" });
      return toState(res.ok ? await res.json().catch(() => null) : null);
    } catch {
      return { status: "error" };
    } finally {
      inFlight.delete(date);
    }
  })();
  inFlight.set(date, load);
  return load;
}

/** Adds or removes water for a day. Exported for tests. */
export async function changeWater(
  date: string, changeMl: number, fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; ml: number; goal: number } | { ok: false; msg: string }> {
  try {
    const res = await fetchImpl("/api/health/water", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, changeMl }),
    });
    const next = toState(res.ok ? await res.json().catch(() => null) : null);
    return next.status === "ready" ? { ok: true, ml: next.ml, goal: next.goal } : { ok: false, msg: SAVE_FAILED };
  } catch {
    return { ok: false, msg: SAVE_FAILED };
  }
}

const CARD = "bg-[#FCFBF9] dark:bg-[#141916] rounded-[28px] p-5 border border-[#1C1917]/[0.06] dark:border-white/[0.07] shadow-xs";
const EYEBROW = "text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]";
const MUTED = "text-xs text-[#57534E] dark:text-[#9CA39E]";
const ACTION = "min-h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const ACTION_PRIMARY = `${ACTION} bg-[#2D6A4F] text-white hover:bg-[#24573F]`;
const ACTION_QUIET = `${ACTION} border border-[#1C1917]/15 dark:border-white/15 text-[#1C1917] dark:text-[#F4F1EA] hover:bg-[#1C1917]/[0.04] dark:hover:bg-white/[0.06]`;

/** The card itself, with no data fetching. Exported for tests. */
export function WaterCardView({
  state, isToday, isFuture = false, busy = false, onChange, onRetry,
}: {
  state: WaterState; isToday: boolean; isFuture?: boolean; busy?: boolean;
  onChange: (changeMl: number) => void; onRetry: () => void;
}) {
  const header = (
    <div className="flex items-center justify-between gap-2 mb-3">
      <span className={`${EYEBROW} inline-flex items-center gap-1.5`}>
        <Droplets aria-hidden="true" className="w-3.5 h-3.5 text-[#2D6A4F] dark:text-[#34D399]" />
        WATER
      </span>
    </div>
  );

  if (state.status === "loading") {
    return (
      <section aria-label="Water" className={CARD}>
        {header}
        <div role="status" aria-label="Loading water" className="flex items-center gap-2 py-3">
          <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin text-[#57534E] dark:text-[#9CA39E]" />
          <span className={MUTED}>Loading water…</span>
        </div>
      </section>
    );
  }

  if (state.status === "error") {
    return (
      <section aria-label="Water" className={CARD}>
        {header}
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[140px] inline-flex items-center gap-2 text-xs font-semibold text-[#B8432F]">
            <AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0" />
            Couldn&apos;t load water
          </span>
          <button type="button" onClick={onRetry} className={ACTION_QUIET}>
            <RefreshCw aria-hidden="true" className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      </section>
    );
  }

  const { ml, goal } = state;

  if (isFuture) {
    return (
      <section aria-label="Water" className={CARD}>
        {header}
        <p className={MUTED}>This day hasn&apos;t happened yet.</p>
      </section>
    );
  }

  const pct = waterProgress(ml, goal);
  const left = Math.max(0, goal - ml);
  return (
    <section aria-label="Water" className={CARD}>
      {header}
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-serif text-3xl font-semibold text-[#1C1917] dark:text-[#F4F1EA] tabular-nums">{formatWater(ml)}</span>
        <span className={MUTED}>of {formatWater(goal)}</span>
      </div>
      <div
        role="progressbar" aria-label="Water goal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        className="w-full h-1.5 bg-[#EFECE4] dark:bg-[#1E2621] rounded-full overflow-hidden mt-3"
      >
        <div className="h-full bg-[#2D6A4F] dark:bg-[#34D399] rounded-full transition-all duration-500 ease-out" style={{ width: `${pct}%` }} />
      </div>
      <p className={`${MUTED} mt-2`}>
        {ml === 0
          ? isToday ? "No water logged yet today." : "No water was logged for this day."
          : left > 0 ? `${formatWater(left)} to go.` : "Goal reached."}
      </p>
      <div className="flex flex-wrap gap-2 mt-3">
        <button type="button" disabled={busy} onClick={() => onChange(WATER_STEP_ML)} className={ACTION_PRIMARY}>
          <Plus aria-hidden="true" className="w-3.5 h-3.5" /> {WATER_STEP_ML} ml
        </button>
        <button type="button" disabled={busy} onClick={() => onChange(WATER_STEP_ML * 2)} className={ACTION_QUIET}>
          <Plus aria-hidden="true" className="w-3.5 h-3.5" /> {WATER_STEP_ML * 2} ml
        </button>
        {ml > 0 && (
          <button type="button" disabled={busy} onClick={() => onChange(-WATER_STEP_ML)} aria-label={`Remove ${WATER_STEP_ML} ml`} className={ACTION_QUIET}>
            <Minus aria-hidden="true" className="w-3.5 h-3.5" /> {WATER_STEP_ML} ml
          </button>
        )}
      </div>
    </section>
  );
}

export default function WaterCard({ date, isToday }: { date: string; isToday: boolean }) {
  const { toast } = useToast();
  const [state, setState] = useState<WaterState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const loadedDate = useRef<string | null>(null);

  useEffect(() => {
    let stale = false;
    setState((prev) => (prev.status === "ready" && loadedDate.current === date ? prev : { status: "loading" }));
    fetchDayWater(date).then((next) => {
      if (stale) return;
      loadedDate.current = date;
      setState(next);
    });
    return () => { stale = true; };
  }, [date, reloadKey]);

  // Reload when the other card saves, when Orbit logs water, or when the app comes back to the front.
  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener(WATER_UPDATED, reload);
    window.addEventListener(DATA_REFRESH, reload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(WATER_UPDATED, reload);
      window.removeEventListener(DATA_REFRESH, reload);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const change = async (changeMl: number) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const result = await changeWater(date, changeMl);
    busyRef.current = false;
    setBusy(false);
    if (!result.ok) { toast(result.msg, "error"); return; }
    setState({ status: "ready", ml: result.ml, goal: result.goal });
    window.dispatchEvent(new Event(WATER_UPDATED));
  };

  return (
    <WaterCardView
      state={state} isToday={isToday} isFuture={date > todayString()} busy={busy}
      onChange={change} onRetry={() => setReloadKey((k) => k + 1)}
    />
  );
}
