"use client";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, Droplets, Loader2, Minus, Plus, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { todayString } from "@/lib/utils";
import { readSavedDay, saveDay } from "@/lib/health/savedDay";
import { WATER_GOAL_ML, WATER_STEP_ML, formatWater, waterProgress } from "@/lib/health/water";

export type WaterState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; ml: number; goal: number };

const SAVE_FAILED = "Couldn't save your water. Try again.";
/** Sent after a save so every Water card on the page reloads. */
export const WATER_UPDATED = "satat:water-updated";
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
    }
  })();
  inFlight.set(date, load);
  load.finally(() => { if (inFlight.get(date) === load) inFlight.delete(date); });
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

const EYEBROW = "text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]";
const MUTED = "text-xs text-[#57534E] dark:text-[#9CA39E]";

/** The card itself, with no data fetching. Exported for tests. */
export function WaterCardView({
  state, isToday, isFuture = false, busy = false, confirmed, look = "bar", onChange, onRetry,
}: {
  state: WaterState; isToday: boolean; isFuture?: boolean; busy?: boolean;
  /** The last change that was saved; its button pulses once. */
  confirmed?: { ml: number; n: number };
  /** "glasses" is the phone's Today card: a row of glasses in place of the bar. */
  look?: "bar" | "glasses";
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
      <Card as="section" size="lg" aria-label="Water" className="p-5">
        {header}
        <div role="status" aria-label="Loading water" className="flex items-center gap-2 py-3">
          <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin text-[#57534E] dark:text-[#9CA39E]" />
          <span className={MUTED}>Loading water…</span>
        </div>
      </Card>
    );
  }

  if (state.status === "error") {
    return (
      <Card as="section" size="lg" aria-label="Water" className="p-5">
        {header}
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[140px] inline-flex items-center gap-2 text-xs font-semibold text-[#B8432F]">
            <AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0" />
            Couldn&apos;t load water
          </span>
          <Button variant="quiet" onClick={onRetry}>
            <RefreshCw aria-hidden="true" className="w-3.5 h-3.5" /> Retry
          </Button>
        </div>
      </Card>
    );
  }

  const { ml, goal } = state;

  if (isFuture) {
    return (
      <Card as="section" size="lg" aria-label="Water" className="p-5">
        {header}
        <p className={MUTED}>This day hasn&apos;t happened yet.</p>
      </Card>
    );
  }

  const pct = waterProgress(ml, goal);
  const left = Math.max(0, goal - ml);
  if (look === "glasses") {
    const total = Math.min(12, Math.max(1, Math.round(goal / WATER_STEP_ML)));
    const full = Math.min(total, Math.floor(ml / WATER_STEP_ML));
    return (
      <section className="td-card td-water" aria-label="Water">
        <div className="td-water-top">
          <h3>Water</h3>
          <span>{formatWater(ml)} of {formatWater(goal)}</span>
        </div>
        <div
          className="td-cups" style={{ "--n": total } as React.CSSProperties}
          role="progressbar" aria-label="Water goal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        >
          {Array.from({ length: total }, (_, i) => <i key={i} data-on={i < full} />)}
        </div>
        <div className="td-water-row">
          {ml > 0 && (
            <button type="button" className="td-less press" disabled={busy} onClick={() => onChange(-WATER_STEP_ML)} aria-label={`Remove ${WATER_STEP_ML} ml`}>
              <Minus aria-hidden="true" />
            </button>
          )}
          {[WATER_STEP_ML, WATER_STEP_ML * 2].map((step) => (
            <Button key={step} variant="soft" haptics="success" disabled={busy} pulse={confirmed?.ml === step ? confirmed.n : 0} onClick={() => onChange(step)} className="flex-1 !px-3.5">
              <Plus aria-hidden="true" className="w-3.5 h-3.5" /> {step} ml
            </Button>
          ))}
        </div>
      </section>
    );
  }
  return (
    <Card as="section" size="lg" aria-label="Water" className="p-5">
      {header}
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-serif text-3xl font-semibold text-[#1C1917] dark:text-[#F4F1EA] tabular-nums">{formatWater(ml)}</span>
        <span className={MUTED}>of {formatWater(goal)}</span>
      </div>
      <div
        role="progressbar" aria-label="Water goal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
        className="w-full h-1.5 bg-[#EFECE4] dark:bg-[#1E2621] rounded-full overflow-hidden mt-3"
      >
        <div className="h-full bg-[#2D6A4F] dark:bg-[#34D399] rounded-full fill-spring" style={{ width: `${pct}%` }} />
      </div>
      <p className={`${MUTED} mt-2`}>
        {ml === 0
          ? isToday ? "No water logged yet today." : "No water was logged for this day."
          : left > 0 ? `${formatWater(left)} to go.` : "Goal reached."}
      </p>
      <div className="flex flex-wrap gap-2 mt-3">
        <Button haptics="success" disabled={busy} pulse={confirmed?.ml === WATER_STEP_ML ? confirmed.n : 0} onClick={() => onChange(WATER_STEP_ML)}>
          <Plus aria-hidden="true" className="w-3.5 h-3.5" /> {WATER_STEP_ML} ml
        </Button>
        <Button variant="quiet" disabled={busy} pulse={confirmed?.ml === WATER_STEP_ML * 2 ? confirmed.n : 0} onClick={() => onChange(WATER_STEP_ML * 2)}>
          <Plus aria-hidden="true" className="w-3.5 h-3.5" /> {WATER_STEP_ML * 2} ml
        </Button>
        {ml > 0 && (
          <Button variant="quiet" disabled={busy} onClick={() => onChange(-WATER_STEP_ML)} aria-label={`Remove ${WATER_STEP_ML} ml`}>
            <Minus aria-hidden="true" className="w-3.5 h-3.5" /> {WATER_STEP_ML} ml
          </Button>
        )}
      </div>
    </Card>
  );
}

/** The last numbers seen for this day on this device, shown while fresh ones load. */
const savedState = (userId: string | undefined, date: string) => readSavedDay<WaterState>("water", userId, date);

export default function WaterCard({ date, isToday, userId, look }: { date: string; isToday: boolean; userId?: string; look?: "bar" | "glasses" }) {
  const { toast } = useToast();
  const [state, setState] = useState<WaterState>(() => savedState(userId, date) ?? { status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [confirmed, setConfirmed] = useState<{ ml: number; n: number }>();
  const loadedDate = useRef<string | null>(null);

  useEffect(() => {
    let stale = false;
    setState((prev) => (prev.status === "ready" && loadedDate.current === date ? prev : savedState(userId, date) ?? { status: "loading" }));
    fetchDayWater(date).then((next) => {
      // A save in progress knows more than a load that started before it.
      if (stale || busyRef.current) return;
      loadedDate.current = date;
      setState(next);
      if (isToday && next.status === "ready") saveDay("water", userId, date, next);
    });
    return () => { stale = true; };
  }, [date, reloadKey, userId, isToday]);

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
    // Show the new total at once; the server's answer replaces it, or a failure puts the old one back.
    const before = state;
    if (before.status === "ready") setState({ ...before, ml: Math.max(0, before.ml + changeMl) });
    const result = await changeWater(date, changeMl);
    busyRef.current = false;
    setBusy(false);
    inFlight.delete(date); // anything still loading was asked for before this change
    if (!result.ok) { setState(before); toast(result.msg, "error"); setReloadKey((k) => k + 1); return; }
    setState({ status: "ready", ml: result.ml, goal: result.goal });
    setConfirmed((c) => ({ ml: changeMl, n: (c?.n ?? 0) + 1 }));
    window.dispatchEvent(new Event(WATER_UPDATED));
  };

  return (
    <WaterCardView
      state={state} isToday={isToday} isFuture={date > todayString()} busy={busy} confirmed={confirmed} look={look}
      onChange={change} onRetry={() => setReloadKey((k) => k + 1)}
    />
  );
}
