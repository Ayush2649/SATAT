"use client";

import { useEffect, useState } from "react";
import { REEL_SEEN_KEY } from "@/lib/onboarding/demoReel";
import { Bell, Loader2 } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { browserEnableEnv, enableReminders, shouldOfferReminders } from "@/lib/push/enable";

const ASKED_KEY = "satat_reminder_prompt_v1";
const TOUR_KEYS = [REEL_SEEN_KEY];

function flag(key: string): boolean {
  try { return Boolean(localStorage.getItem(key)); } catch { return false; }
}

export function ReminderPromptView({ busy, onAllow, onLater }: { busy: boolean; onAllow: () => void; onLater: () => void }) {
  return (
    <Sheet
      variant="dialog"
      size="sm"
      title="Turn on reminders"
      onClose={onLater}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onLater} className="btn-secondary text-xs min-h-11 px-4">
            Not now
          </button>
          <button type="button" onClick={onAllow} disabled={busy} aria-busy={busy} data-autofocus className="btn-primary text-xs min-h-11 px-4 inline-flex items-center gap-1.5">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Bell className="w-3.5 h-3.5" aria-hidden />}
            Allow reminders
          </button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed" style={{ color: "var(--text-2)" }}>
        SATAT reminds you to log meals, your workout and pending tasks, only for things you haven&apos;t logged yet.
        You can change the times in Settings.
      </p>
    </Sheet>
  );
}

/** Once per device, after the welcome tour, offer to turn reminders on. */
export default function ReminderPrompt() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let checks = 0;
    const check = () => {
      checks++;
      const supported = typeof Notification !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
      const ua = navigator.userAgent;
      const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
      const isStandalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
      const tourSeen = TOUR_KEYS.some(flag);
      const offer = shouldOfferReminders({
        supported,
        permission: supported ? (Notification.permission as "default" | "granted" | "denied") : "denied",
        isIOS, isStandalone, alreadyAsked: flag(ASKED_KEY), tourSeen,
      });
      if (offer) setOpen(true);
      // Keep waiting only while the welcome tour is the one thing in the way, and for a minute at most.
      if (offer || tourSeen || !supported || checks >= 40) { if (timer) clearInterval(timer); timer = undefined; }
    };
    timer = setInterval(check, 1500);
    check();
    return () => { if (timer) clearInterval(timer); };
  }, []);

  const remember = () => { try { localStorage.setItem(ASKED_KEY, "1"); } catch { /* ignore */ } };

  const later = () => { remember(); setOpen(false); };

  const allow = async () => {
    setBusy(true);
    const result = await enableReminders(browserEnableEnv());
    setBusy(false);
    // A system box the user swiped away is not an answer; ask again next time.
    if (result.permission !== "default") remember();
    setOpen(false);
    if (result.permission === "granted" && result.subscribed) toast("Reminders are on", "success");
    else if (result.permission === "granted") toast("Reminders are allowed, but this device couldn't register. Try again from Settings.", "error");
  };

  if (!open) return null;
  return <ReminderPromptView busy={busy} onAllow={allow} onLater={later} />;
}
