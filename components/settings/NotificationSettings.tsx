"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useFirebaseAuth } from "@/components/FirebaseAuthProvider";
import {
  Bell, BellOff, Utensils, Dumbbell, CheckSquare,
  Check, Loader2, Clock, Share, Plus, Send, AlertCircle, RefreshCw,
} from "lucide-react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { cn } from "@/lib/utils";
import { getNotificationPrefs } from "@/lib/firestore";
import { getUserKey } from "@/lib/auth/userKey";
import { useToast } from "@/components/ui/Toast";
import { DEFAULT_NOTIFICATION_PREFS } from "@/types";
import type { NotificationPrefs } from "@/types";

// ── Helpers ───────────────────────────────────────────────────────────────────
function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const arr = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) arr[i] = rawData.charCodeAt(i);
  return arr.buffer;
}

/**
 * What to write for one change. When the user already has a prefs document only
 * the changed fields are merged in, so a stale screen can't overwrite other
 * fields. With no document yet the full set is written once.
 */
export function prefsPayload(
  patch: Partial<NotificationPrefs>,
  current: NotificationPrefs,
  hasDoc: boolean,
  timezone: string,
): Partial<NotificationPrefs> {
  return hasDoc ? { ...patch, timezone } : { ...DEFAULT_NOTIFICATION_PREFS, ...current, ...patch, timezone };
}

/** A time value is only saved when it is a real "HH:MM". */
export function isSavableTime(v: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export type NotifPlatform = "ios" | "android" | "desktop";

export function detectNotifPlatform(ua: string, maxTouchPoints = 0): NotifPlatform {
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

/** How to un-block notifications on this kind of device. */
export function blockedHelp(platform: NotifPlatform): string {
  switch (platform) {
    case "ios":
      return "Open your iPhone's Settings app → Notifications → SATAT and turn on Allow Notifications.";
    case "android":
      return "Tap the icon left of the address bar → Permissions → Notifications → Allow. If you installed SATAT, long-press its icon → App info → Notifications instead.";
    default:
      return "Click the icon left of the address bar → Site settings → Notifications → Allow, then reload this page.";
  }
}

/** Plain-language result of the test-push request. */
export function describeTestPush(res: { ok: boolean; status: number } | null, data: any): { ok: boolean; msg: string } {
  if (!res) return { ok: false, msg: "Couldn't reach SATAT. Check your connection and try again." };
  if (res.status === 401) return { ok: false, msg: "Please sign in again." };
  if (!res.ok) {
    if (res.status === 500 && /not configured/i.test(String(data?.error ?? ""))) {
      return { ok: false, msg: "Push notifications aren't set up on the server yet." };
    }
    return { ok: false, msg: "Couldn't send a test right now. Try again." };
  }
  if (typeof data?.sent === "number" && data.sent > 0) return { ok: true, msg: "Test sent — check your notifications." };
  if (data?.errorStatus) return { ok: false, msg: `The push service rejected it (code ${data.errorStatus}). Try turning notifications off and on.` };
  return { ok: false, msg: "This device isn't set up for notifications yet. Tap Allow notifications again." };
}

// ── iOS / PWA detection ───────────────────────────────────────────────────────
function useIOSPWAStatus() {
  const [status, setStatus] = useState<{
    isIOS: boolean;
    isStandalone: boolean;
    notifSupported: boolean;
    platform: NotifPlatform;
  }>({ isIOS: false, isStandalone: false, notifSupported: false, platform: "desktop" });

  useEffect(() => {
    const platform = detectNotifPlatform(navigator.userAgent, navigator.maxTouchPoints);
    const isIOS = platform === "ios";
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as any).standalone === true;
    const notifSupported = typeof window !== "undefined" && "Notification" in window;
    setStatus({ isIOS, isStandalone, notifSupported, platform });
  }, []);

  return status;
}

// ── Toggle ────────────────────────────────────────────────────────────────────
// The button is a 44px hit area; the visible track sits inside it.
function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="min-h-11 min-w-11 -my-2 -mr-1.5 px-1.5 shrink-0 inline-flex items-center justify-center cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        aria-hidden
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200",
          checked ? "bg-[#2D6A4F] dark:bg-[#34D399]" : "bg-[#6B645A] dark:bg-[#6E7872]"
        )}
      >
        <span
          className={cn(
            "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform transition-transform duration-200",
            checked ? "translate-x-5" : "translate-x-0"
          )}
        />
      </span>
    </button>
  );
}

// ── Time Picker Row ───────────────────────────────────────────────────────────
// Typing/scrubbing only changes the draft; it is saved on blur or after a short
// pause. Empty or partial values are never saved.
function TimeRow({
  label,
  value,
  onCommit,
  disabled,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!focusedRef.current) setDraft(value);
  }, [value]);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const commit = (v: string) => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (isSavableTime(v) && v !== value) onCommit(v);
  };

  return (
    <div
      className={cn(
        "flex items-center justify-between py-2.5 px-3 rounded-xl transition-opacity bg-[#F6F3EC] dark:bg-[#1C221E] border border-[#1C1917]/[0.06] dark:border-white/10",
        disabled ? "opacity-40 pointer-events-none" : ""
      )}
    >
      <div className="flex items-center gap-2">
        <Clock className="w-3.5 h-3.5 shrink-0 text-[#6B645A] dark:text-[#9CA39E]" />
        <span className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EA]">{label}</span>
      </div>
      <input
        type="time"
        aria-label={label}
        value={draft}
        disabled={disabled}
        onFocus={() => { focusedRef.current = true; }}
        onChange={e => {
          const v = e.target.value;
          setDraft(v);
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => commit(v), 1200);
        }}
        onBlur={() => {
          focusedRef.current = false;
          if (isSavableTime(draft)) commit(draft);
          else { if (timerRef.current) clearTimeout(timerRef.current); setDraft(value); }
        }}
        className="min-h-11 text-xs font-mono font-bold rounded-lg px-2 py-1 border border-[#1C1917]/10 dark:border-white/10 bg-[#FCFBF9] dark:bg-[#141916] text-[#1C1917] dark:text-[#F4F1EA] outline-none focus:ring-1 focus:ring-[#2D6A4F] dark:focus:ring-[#34D399]"
      />
    </div>
  );
}

// ── Section Card ──────────────────────────────────────────────────────────────
function SectionCard({
  icon: Icon,
  iconColor,
  iconBg,
  title,
  subtitle,
  enabled,
  onToggle,
  disabled,
  children,
  gridLayout = false,
}: {
  icon: React.ElementType;
  iconColor: string;
  iconBg: string;
  title: string;
  subtitle: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  disabled?: boolean;
  children?: React.ReactNode;
  gridLayout?: boolean;
}) {
  return (
    <div className="rounded-[22px] overflow-hidden bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.06] dark:border-white/[0.08] shadow-xs">
      {/* Header row */}
      <div className="flex items-center gap-3 px-4 py-3.5">
        <div className={cn("w-9 h-9 rounded-xl flex items-center justify-center shrink-0", iconBg)}>
          <Icon className={cn("w-4.5 h-4.5", iconColor)} style={{ width: 18, height: 18 }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA]">{title}</p>
          <p className="text-xs mt-0.5 truncate text-[#6B645A] dark:text-[#9CA39E]">{subtitle}</p>
        </div>
        <Toggle checked={enabled} onChange={onToggle} label={title} disabled={disabled} />
      </div>

      {/* Time rows — 2x2 grid layout where applicable */}
      {children && (
        <div className={cn("px-3.5 pb-3.5", gridLayout ? "grid grid-cols-1 sm:grid-cols-2 gap-2" : "space-y-2")}>
          {children}
        </div>
      )}
    </div>
  );
}

// ── iOS Add-to-Home-Screen guide ──────────────────────────────────────────────
function IOSInstallGuide() {
  return (
    <div
      className="rounded-2xl px-4 py-4 space-y-3"
      style={{ background: "var(--accent-soft)", border: "1px solid var(--accent-glow)" }}
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-indigo-500/12">
          <Bell style={{ width: 18, height: 18 }} className="text-indigo-400" />
        </div>
        <div>
          <p className="text-sm font-bold" style={{ color: "var(--text-1)" }}>
            Install SATAT to enable notifications
          </p>
          <p className="text-xs mt-0.5 leading-relaxed" style={{ color: "var(--text-3)" }}>
            iPhone requires the app to be added to your Home Screen before notifications can be enabled.
          </p>
        </div>
      </div>

      {/* Step-by-step */}
      <div className="space-y-2 pl-1">
        {[
          { icon: Share, label: "Tap the Share button in Safari's toolbar" },
          { icon: Plus,  label: 'Tap "Add to Home Screen"' },
          { icon: Bell,  label: "Open SATAT from your Home Screen, then come back here" },
        ].map(({ icon: Icon, label }, i) => (
          <div key={i} className="flex items-center gap-3">
            <div
              className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-black"
              style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
            >
              {i + 1}
            </div>
            <div className="flex items-center gap-2">
              <Icon style={{ width: 14, height: 14 }} className="text-indigo-400 shrink-0" />
              <span className="text-xs" style={{ color: "var(--text-2)" }}>{label}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type LoadState = "loading" | "error" | "ready";

// ── Main Component ────────────────────────────────────────────────────────────
export default function NotificationSettings() {
  const { toast } = useToast();
  const { data: session, status: sessionStatus } = useSession();
  const { firebaseUser, isReady } = useFirebaseAuth();
  const userId = firebaseUser?.uid ?? getUserKey(session) ?? "";
  const { isIOS, isStandalone, platform } = useIOSPWAStatus();

  const [mounted, setMounted] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [unsupportedMsg, setUnsupportedMsg] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [pendingSaves, setPendingSaves] = useState(0);
  const [saved, setSaved] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const hasDocRef = useRef(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;
    if (!("Notification" in window) || typeof Notification === "undefined") { setPermission("unsupported"); return; }
    setPermission(Notification.permission);
  }, []);

  useEffect(() => () => { if (savedTimerRef.current) clearTimeout(savedTimerRef.current); }, []);

  const loadPrefs = useCallback(async () => {
    if (!userId) return;
    setLoadState("loading");
    try {
      const p = await getNotificationPrefs(userId);
      hasDocRef.current = !!p;
      setPrefs(p ? { ...DEFAULT_NOTIFICATION_PREFS, ...p } : DEFAULT_NOTIFICATION_PREFS);
      setLoadState("ready");
    } catch (err) {
      console.error("Error loading notification prefs:", err);
      setLoadState("error");
    }
  }, [userId]);

  useEffect(() => {
    if (sessionStatus === "loading" || !isReady || !firebaseUser || !userId) return;
    loadPrefs();
  }, [userId, sessionStatus, isReady, firebaseUser, loadPrefs]);

  const requestPermission = async () => {
    if (!("Notification" in window) || typeof Notification === "undefined") return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === "granted" && "serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.register("/sw.js");
        // Create push subscription so server can send notifications when app is closed
        const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
        if (vapidKey) {
          try {
            const sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(vapidKey),
            });
            const res = await fetch("/api/push/subscribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ subscription: sub }),
            });
            if (res.status === 422) {
              setUnsupportedMsg("Notifications aren't supported in this browser");
            } else if (!res.ok) {
              const data = await res.json().catch(() => ({}));
              if (data?.error && String(data.error).includes("Notifications aren't supported")) {
                setUnsupportedMsg("Notifications aren't supported in this browser");
              }
            } else {
              setUnsupportedMsg(null);
            }
          } catch {
            setUnsupportedMsg("Notifications aren't supported in this browser");
          }
        }
      }
    } catch {
      // iOS in browser (non-standalone) throws — handled by IOSInstallGuide
    }
  };

  /** Save just the changed field(s); roll back and tell the user if it fails. */
  const update = async (patch: Partial<NotificationPrefs>) => {
    if (loadState !== "ready" || !userId) return;
    const keys = Object.keys(patch) as Array<keyof NotificationPrefs>;
    const before = prefsRef.current;
    const previous: Partial<NotificationPrefs> = {};
    for (const k of keys) (previous as any)[k] = before[k];

    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const payload = prefsPayload(patch, { ...before, ...patch }, hasDocRef.current, timezone);
    setPrefs((p) => ({ ...p, ...patch }));
    setPendingSaves((n) => n + 1);
    setSaved(false);
    try {
      await setDoc(doc(db, "notificationPrefs", userId), payload, { merge: true });
      hasDocRef.current = true;
      setSaved(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      console.error("Error saving notification prefs:", err);
      // Roll back only the fields this change touched, if nothing newer replaced them.
      setPrefs((p) => {
        const next = { ...p };
        for (const k of keys) if (next[k] === patch[k]) (next as any)[k] = previous[k];
        return next;
      });
      toast("Couldn't save your reminder setting. Check your connection and try again.", "error");
    } finally {
      setPendingSaves((n) => Math.max(0, n - 1));
    }
  };

  const isGranted = mounted && permission === "granted";
  const isDenied  = mounted && permission === "denied";
  const needsIOSInstall = mounted && isIOS && !isStandalone;
  const controlsDisabled = loadState !== "ready";

  const sendTestNotification = async () => {
    if (sendingTest) return;
    setSendingTest(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "test" }),
      });
      const data = await res.json().catch(() => ({}));
      setTestResult(describeTestPush(res, data));
    } catch {
      setTestResult(describeTestPush(null, null));
    } finally {
      setSendingTest(false);
    }
  };

  if (loadState === "loading") {
    return (
      <div className="flex items-center justify-center py-16" role="status" aria-label="Loading your reminder settings">
        <Loader2 className="w-5 h-5 animate-spin" style={{ color: "var(--text-3)" }} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ── Load failure: never show defaults as if they were the user's settings ── */}
      {loadState === "error" && (
        <div role="alert" className="rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3 text-xs text-[#B8432F] bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.06] dark:border-white/[0.08]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1 min-w-[160px] font-semibold">Couldn&apos;t load your reminder settings. Check your connection.</span>
          <button type="button" onClick={loadPrefs} className="btn-secondary text-xs min-h-11 px-4 inline-flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* ── iOS: must install as PWA first ── */}
      {needsIOSInstall && <IOSInstallGuide />}

      {/* ── Browser unsupported notification banner ── */}
      {unsupportedMsg && (
        <div
          role="alert"
          className="rounded-2xl px-4 py-3 flex items-center gap-3 text-xs text-[#B8432F]"
          style={{
            background: "rgba(239,68,68,0.08)",
            border: "1px solid rgba(239,68,68,0.2)",
          }}
        >
          <BellOff className="w-4 h-4 shrink-0" />
          <span className="font-semibold">{unsupportedMsg}</span>
        </div>
      )}

      {/* ── Non-iOS or installed PWA: permission banner ── */}
      {!needsIOSInstall && !isGranted && (
        <div
          className="rounded-2xl px-4 py-4 flex items-start gap-3"
          style={{
            background: isDenied ? "color-mix(in srgb, var(--status-danger) 8%, transparent)" : "var(--accent-soft)",
            border: `1px solid ${isDenied ? "color-mix(in srgb, var(--status-danger) 18%, transparent)" : "var(--accent-glow)"}`,
          }}
        >
          <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: isDenied ? "color-mix(in srgb, var(--status-danger) 12%, transparent)" : "var(--accent-soft)" }}>
            {isDenied
              ? <BellOff style={{ width: 18, height: 18 }} className="text-red-400" />
              : <Bell    style={{ width: 18, height: 18 }} className="text-indigo-400" />}
          </div>
          <div className="flex-1">
            <p className="text-sm font-bold" style={{ color: "var(--text-1)" }}>
              {isDenied ? "Notifications blocked" : "Enable notifications"}
            </p>
            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: "var(--text-2)" }}>
              {isDenied
                ? blockedHelp(platform)
                : "Allow SATAT to remind you to log meals, workouts, and tasks."}
            </p>
            {!isDenied && (
              <button
                type="button"
                onClick={requestPermission}
                className="mt-3 min-h-11 px-4 py-2 rounded-xl text-xs font-bold text-white transition-all active:scale-95"
                style={{ background: "var(--accent)", color: "var(--on-accent)" }}
              >
                Allow notifications
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Reminder settings (always shown so user can pre-configure) ── */}
      <SectionCard
        icon={Utensils}
        iconColor="text-emerald-400"
        iconBg="bg-emerald-500/10"
        title="Meal Reminders"
        subtitle="Reminders to log breakfast, lunch & dinner"
        enabled={prefs.mealReminders}
        onToggle={v => update({ mealReminders: v })}
        disabled={controlsDisabled}
        gridLayout={true}
      >
        <TimeRow label="Breakfast" value={prefs.breakfastTime} onCommit={v => update({ breakfastTime: v })} disabled={controlsDisabled || !prefs.mealReminders} />
        <TimeRow label="Lunch"     value={prefs.lunchTime}     onCommit={v => update({ lunchTime: v })}     disabled={controlsDisabled || !prefs.mealReminders} />
        <TimeRow label="Dinner"    value={prefs.dinnerTime}    onCommit={v => update({ dinnerTime: v })}    disabled={controlsDisabled || !prefs.mealReminders} />
      </SectionCard>

      <SectionCard
        icon={Dumbbell}
        iconColor="text-blue-400"
        iconBg="bg-blue-500/10"
        title="Workout Reminder"
        subtitle="Daily nudge to log your training session"
        enabled={prefs.workoutReminders}
        onToggle={v => update({ workoutReminders: v })}
        disabled={controlsDisabled}
      >
        <TimeRow label="Remind me at" value={prefs.workoutTime} onCommit={v => update({ workoutTime: v })} disabled={controlsDisabled || !prefs.workoutReminders} />
      </SectionCard>

      <SectionCard
        icon={CheckSquare}
        iconColor="text-violet-400"
        iconBg="bg-violet-500/10"
        title="Task Reminder"
        subtitle="End-of-day nudge for pending tasks"
        enabled={prefs.taskReminders}
        onToggle={v => update({ taskReminders: v })}
        disabled={controlsDisabled}
      >
        <TimeRow label="Remind me at" value={prefs.taskReminderTime} onCommit={v => update({ taskReminderTime: v })} disabled={controlsDisabled || !prefs.taskReminders} />
      </SectionCard>

      <div role="status" aria-live="polite" className="flex items-center justify-center gap-1.5 min-h-[2rem]">
        {pendingSaves > 0
          ? <><Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: "var(--text-3)" }} /><span className="text-xs" style={{ color: "var(--text-3)" }}>Saving…</span></>
          : saved
            ? <><Check className="w-3.5 h-3.5 text-[#2D6A4F] dark:text-[#34D399]" /><span className="text-xs text-[#2D6A4F] dark:text-[#34D399]">Saved</span></>
            : null}
      </div>

      {/* ── Test notification ── */}
      {isGranted && (
        <div
          className="rounded-2xl px-4 py-4 flex items-center justify-between gap-3"
          style={{ background: "var(--surface-1)", border: "1px solid var(--border)" }}
        >
          <div>
            <p className="text-sm font-bold" style={{ color: "var(--text-1)" }}>Test notifications</p>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-3)" }}>
              Send one now to check they&apos;re working
            </p>
            {testResult && (
              <p
                role={testResult.ok ? "status" : "alert"}
                className={cn(
                  "text-xs mt-1.5 font-semibold",
                  testResult.ok ? "text-[#2D6A4F] dark:text-[#34D399]" : "text-[#B8432F]"
                )}
              >
                {testResult.msg}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={sendTestNotification}
            disabled={sendingTest}
            className="min-h-11 shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-50"
            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
          >
            {sendingTest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send style={{ width: 13, height: 13 }} />}
            {sendingTest ? "Sending…" : "Send test"}
          </button>
        </div>
      )}
    </div>
  );
}
