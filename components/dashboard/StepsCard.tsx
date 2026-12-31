"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Footprints, Loader2, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { todayString } from "@/lib/utils";
import { readSavedDay, saveDay } from "@/lib/health/savedDay";
import {
  STEP_GOAL, STEPS_INPUT_MESSAGE, WATCH_DAY_MESSAGE, canEditManually, parseSteps, stepProgress,
  type StepSource,
} from "@/lib/health/steps";

export type StepsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; steps: number; source: StepSource | null; updatedAt: number | null; goal: number };

const SAVE_FAILED = "Couldn't save your steps. Try again.";
const fmt = (n: number) => n.toLocaleString("en-IN");

/** Saves a typed step count. Bad input never reaches the server. Exported for tests. */
export async function saveSteps(
  date: string,
  raw: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; steps: number } | { ok: false; msg: string }> {
  const steps = parseSteps(raw);
  if (steps === null) return { ok: false, msg: STEPS_INPUT_MESSAGE };
  try {
    const res = await fetchImpl("/api/health/activity", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, steps }),
    });
    if (res.status === 409) return { ok: false, msg: WATCH_DAY_MESSAGE };
    if (!res.ok) return { ok: false, msg: SAVE_FAILED };
    return { ok: true, steps };
  } catch {
    return { ok: false, msg: SAVE_FAILED };
  }
}

/** Sent after a save so every Steps card on the page reloads. */
export const STEPS_UPDATED = "satat:steps-updated";
/** Sent by Orbit after it changes data. */
const DATA_REFRESH = "satat:data-refresh";

// Home mounts the card twice (phone and desktop layouts), so loads for the same
// day share one request while it is in flight.
const inFlight = new Map<string, Promise<StepsState>>();

/** Loads one day's steps. Any failure is the error state, never zero. Exported for tests. */
export function fetchDaySteps(date: string, fetchImpl: typeof fetch = fetch): Promise<StepsState> {
  const pending = inFlight.get(date);
  if (pending) return pending;
  const load = (async (): Promise<StepsState> => {
    try {
      const res = await fetchImpl(`/api/health/activity?date=${encodeURIComponent(date)}`, { cache: "no-store" });
      const d = res.ok ? await res.json().catch(() => null) : null;
      if (!d || typeof d.steps !== "number") return { status: "error" };
      return {
        status: "ready",
        steps: d.steps,
        source: d.source === "watch" || d.source === "manual" ? d.source : null,
        updatedAt: typeof d.updatedAt === "number" ? d.updatedAt : null,
        goal: typeof d.goal === "number" && d.goal > 0 ? d.goal : STEP_GOAL,
      };
    } catch {
      return { status: "error" };
    }
  })();
  inFlight.set(date, load);
  load.finally(() => { if (inFlight.get(date) === load) inFlight.delete(date); });
  return load;
}

const EYEBROW = "text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]";
const MUTED = "text-xs text-[#57534E] dark:text-[#9CA39E]";

/** The card itself, with no data fetching. Exported for tests. */
export function StepsCardView({
  state, isToday, isFuture = false, onAdd, onRetry,
}: { state: StepsState; isToday: boolean; isFuture?: boolean; onAdd: () => void; onRetry: () => void }) {
  const header = (right?: React.ReactNode) => (
    <div className="flex items-center justify-between gap-2 mb-3">
      <span className={`${EYEBROW} inline-flex items-center gap-1.5`}>
        <Footprints aria-hidden="true" className="w-3.5 h-3.5 text-[#2D6A4F] dark:text-[#34D399]" />
        STEPS
      </span>
      {right}
    </div>
  );

  if (state.status === "loading") {
    return (
      <Card as="section" size="lg" aria-label="Steps" className="p-5">
        {header()}
        <div role="status" aria-label="Loading steps" className="flex items-center gap-2 py-3">
          <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin text-[#57534E] dark:text-[#9CA39E]" />
          <span className={MUTED}>Loading steps…</span>
        </div>
      </Card>
    );
  }

  if (state.status === "error") {
    return (
      <Card as="section" size="lg" aria-label="Steps" className="p-5">
        {header()}
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[140px] inline-flex items-center gap-2 text-xs font-semibold text-[#B8432F]">
            <AlertCircle aria-hidden="true" className="w-4 h-4 shrink-0" />
            Couldn&apos;t load steps
          </span>
          <Button variant="quiet" onClick={onRetry}>
            <RefreshCw aria-hidden="true" className="w-3.5 h-3.5" /> Retry
          </Button>
        </div>
      </Card>
    );
  }

  const { steps, source, updatedAt, goal } = state;

  if (source === null && isFuture) {
    return (
      <Card as="section" size="lg" aria-label="Steps" className="p-5">
        {header()}
        <p className={MUTED}>This day hasn&apos;t happened yet.</p>
      </Card>
    );
  }

  if (source === null) {
    return (
      <Card as="section" size="lg" aria-label="Steps" className="p-5">
        {header()}
        <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EA]">No steps yet</p>
        <p className={`${MUTED} mt-1`}>
          {isToday ? "Add today's steps, or connect a watch to fill this in for you." : "Nothing was recorded for this day."}
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          <Button onClick={onAdd}>Add steps</Button>
          <Button href="/dashboard/settings#health-sync" variant="quiet">Connect a watch</Button>
        </div>
      </Card>
    );
  }

  const { percent, reached } = stepProgress(steps, goal);
  const editable = canEditManually(source);
  const updated = updatedAt
    ? new Date(updatedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <Card as="section" size="lg" aria-label="Steps" className="p-5">
      {header(
        <span className="text-xs font-semibold text-[#2D6A4F] dark:text-[#34D399]">
          {source === "watch" ? "From your watch" : "Entered by you"}
        </span>,
      )}
      <div className="flex items-end justify-between gap-3">
        <p className="text-[#1C1917] dark:text-[#F4F1EA]">
          <span className="text-3xl font-black tabular-nums">{fmt(steps)}</span>{" "}
          <span className="text-sm font-semibold text-[#57534E] dark:text-[#9CA39E]">/ {fmt(goal)}</span>
        </p>
        {editable && !isFuture && (
          <Button variant="quiet" onClick={onAdd}>Edit</Button>
        )}
      </div>
      <div className="flex items-center gap-3 mt-3">
        <div
          role="progressbar"
          aria-label="Steps towards goal"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="flex-1 h-2 rounded-full bg-[#1C1917]/10 dark:bg-white/10 overflow-hidden"
        >
          <div className="h-full rounded-full bg-[#2D6A4F] dark:bg-[#34D399]" style={{ width: `${percent}%` }} />
        </div>
        <span className="text-xs font-bold tabular-nums text-[#1C1917] dark:text-[#F4F1EA]">{percent}%</span>
      </div>
      <p className={`${MUTED} mt-2`}>
        {reached && <span className="font-bold text-[#2D6A4F] dark:text-[#34D399]">Goal reached</span>}
        {reached && updated && " · "}
        {updated && <>Updated {updated}</>}
      </p>
    </Card>
  );
}

/** The last numbers seen for this day on this device, shown while fresh ones load. */
const savedState = (userId: string | undefined, date: string) => readSavedDay<StepsState>("steps", userId, date);

export default function StepsCard({ date, isToday, userId }: { date: string; isToday: boolean; userId?: string }) {
  const { toast } = useToast();
  const [state, setState] = useState<StepsState>(() => savedState(userId, date) ?? { status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const loadedDate = useRef<string | null>(null);
  const isFuture = date > todayString();
  const fieldId = useId();
  const errorId = useId();

  useEffect(() => {
    let stale = false;
    setState((prev) => (prev.status === "ready" && loadedDate.current === date ? prev : savedState(userId, date) ?? { status: "loading" }));
    fetchDaySteps(date).then((next) => {
      // A save in progress knows more than a load that started before it.
      if (stale || savingRef.current) return;
      loadedDate.current = date;
      setState(next);
      if (isToday && next.status === "ready") saveDay("steps", userId, date, next);
    });
    return () => { stale = true; };
  }, [date, reloadKey, userId, isToday]);

  // Reload when another card saves, when Orbit changes data, or when the app comes back to the front.
  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener(STEPS_UPDATED, reload);
    window.addEventListener(DATA_REFRESH, reload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(STEPS_UPDATED, reload);
      window.removeEventListener(DATA_REFRESH, reload);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // A sheet left open must not save into a different day.
  useEffect(() => { setOpen(false); }, [date]);

  const openSheet = useCallback(() => {
    setValue(state.status === "ready" && state.source === "manual" ? String(state.steps) : "");
    setError(null);
    setOpen(true);
  }, [state]);

  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await saveSteps(date, value);
      inFlight.delete(date); // anything still loading was asked for before this save
      if (!result.ok) {
        setError(result.msg);
        if (result.msg === SAVE_FAILED) setReloadKey((k) => k + 1);
        // A watch sync landed meanwhile: show its value behind the sheet.
        if (result.msg === WATCH_DAY_MESSAGE) window.dispatchEvent(new Event(STEPS_UPDATED));
        return;
      }
      setOpen(false);
      window.dispatchEvent(new Event(STEPS_UPDATED));
      toast("Steps saved", "success");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const editing = state.status === "ready" && state.source === "manual";

  return (
    <>
      <StepsCardView state={state} isToday={isToday} isFuture={isFuture} onAdd={openSheet} onRetry={() => setReloadKey((k) => k + 1)} />
      {open && (
        <Sheet
          variant="dialog"
          size="sm"
          title={editing ? "Edit steps" : "Add steps"}
          onClose={() => { if (!saving) setOpen(false); }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} disabled={saving} className="btn-secondary text-xs min-h-11 px-4">
                Cancel
              </button>
              <button type="submit" form={`${fieldId}-form`} disabled={saving} className="btn-primary text-xs min-h-11 px-4 inline-flex items-center gap-1.5 disabled:opacity-50">
                {saving && <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />}
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          }
        >
          <form id={`${fieldId}-form`} onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
            <label htmlFor={fieldId} className="block text-xs font-bold mb-1.5" style={{ color: "var(--text-2)" }}>
              {isToday ? "Steps today" : "Steps on this day"}
            </label>
            <input
              id={fieldId}
              type="text"
              inputMode="numeric"
              data-autofocus
              autoComplete="off"
              enterKeyHint="done"
              maxLength={7}
              value={value}
              onChange={(e) => { setValue(e.target.value); if (error) setError(null); }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              placeholder="e.g. 6240"
              className="w-full min-h-11 rounded-xl px-3 text-base"
              style={{ background: "var(--surface-3)", color: "var(--text-1)", border: "1px solid var(--border)" }}
            />
            {error && (
              <p id={errorId} role="alert" className="text-xs font-semibold mt-2 text-[#B8432F]">{error}</p>
            )}
          </form>
        </Sheet>
      )}
    </>
  );
}
