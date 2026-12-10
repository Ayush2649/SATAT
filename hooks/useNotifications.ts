"use client";
import { useEffect, useCallback } from "react";
import type { NotificationPrefs } from "@/types";
import { DEFAULT_NOTIFICATION_PREFS } from "@/types";
import { displayNotification, safeAppPath } from "@/lib/notifications/display";

export type NotificationPermission = "default" | "granted" | "denied";

// ── Helpers ───────────────────────────────────────────────────────────────────
function parseTimeToday(hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

function msUntil(target: Date): number {
  return Math.max(0, target.getTime() - Date.now());
}

// Each effect owns its own timers. A shared array let one effect's cleanup
// cancel every other reminder type.
type Timers = ReturnType<typeof setTimeout>[];
function scheduleIn(timers: Timers, delayMs: number, fn: () => void) {
  if (delayMs > 0) timers.push(setTimeout(fn, delayMs));
}
function clearTimers(timers: Timers) {
  return () => timers.forEach(clearTimeout);
}

// ── Hook ──────────────────────────────────────────────────────────────────────
interface UseNotificationsOptions {
  userId: string;
  prefs?: NotificationPrefs | null;
  lastWorkoutAt?: number | null;
  pendingTasksCount?: number;
}

export function useNotifications({
  userId,
  prefs,
  lastWorkoutAt,
  pendingTasksCount,
}: UseNotificationsOptions) {
  // ── Register service worker ───────────────────────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});

    // sw.js posts NAVIGATE when a notification is tapped while the app is open.
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "NAVIGATE") return;
      const path = safeAppPath(event.data.url);
      if (path && path !== window.location.pathname) window.location.assign(path);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  // ── Meal reminders ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!userId || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const timers: Timers = [];
    const p = prefs ?? DEFAULT_NOTIFICATION_PREFS;
    if (!p.mealReminders) return;

    const meals = [
      { time: p.breakfastTime, title: "🍳 Breakfast reminder", body: "Time to log your breakfast and start the day right!", tag: "meal-breakfast" },
      { time: p.lunchTime,     title: "🥗 Lunch reminder",     body: "Don't forget to log your lunch meal!",              tag: "meal-lunch"    },
      { time: p.dinnerTime,    title: "🍽 Dinner reminder",    body: "Log your dinner to hit your daily macro goals.",    tag: "meal-dinner"   },
    ];

    meals.forEach(({ time, title, body, tag }) => {
      const target = parseTimeToday(time);
      const delay  = msUntil(target);
      if (delay > 0) {
        scheduleIn(timers, delay, () => void displayNotification({ title, body, url: "/dashboard/diet", tag }));
      }
    });

    return clearTimers(timers);
  }, [userId, prefs]);

  // ── Workout reminders ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!userId || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const timers: Timers = [];
    const p = prefs ?? DEFAULT_NOTIFICATION_PREFS;
    if (!p.workoutReminders) return;

    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    const workoutLogged = lastWorkoutAt ? lastWorkoutAt >= todayStart.getTime() : false;
    if (workoutLogged) return;

    const target = parseTimeToday(p.workoutTime);
    const delay  = msUntil(target);
    if (delay > 0) {
      scheduleIn(timers, delay, () => {
        const start = new Date(); start.setHours(0, 0, 0, 0);
        const logged = lastWorkoutAt ? lastWorkoutAt >= start.getTime() : false;
        if (!logged) {
          void displayNotification({
            title: "💪 Workout reminder",
            body: "Time to crush your session! Log it to track your progress.",
            url: "/dashboard/workout",
            tag: "workout-reminder",
          });
        }
      });
    }

    return clearTimers(timers);
  }, [userId, prefs, lastWorkoutAt]);

  // ── Task reminders ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!userId || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const timers: Timers = [];
    const p = prefs ?? DEFAULT_NOTIFICATION_PREFS;
    if (!p.taskReminders) return;
    if (!pendingTasksCount || pendingTasksCount === 0) return;

    const target = parseTimeToday(p.taskReminderTime);
    const delay  = msUntil(target);
    if (delay > 0) {
      scheduleIn(timers, delay, () => {
        if (pendingTasksCount > 0) {
          void displayNotification({
            title: "✅ Tasks pending",
            body: `You have ${pendingTasksCount} task${pendingTasksCount > 1 ? "s" : ""} pending. Check them off!`,
            url: "/dashboard/tasks",
            tag: "task-reminder",
          });
        }
      });
    }

    return clearTimers(timers);
  }, [userId, prefs, pendingTasksCount]);

  // ── Subscribe / Unsubscribe ───────────────────────────────────────────────
  const requestPermission = useCallback(async (): Promise<NotificationPermission> => {
    if (typeof window === "undefined" || !("Notification" in window)) return "denied";
    const result = await Notification.requestPermission();
    return result as NotificationPermission;
  }, []);

  const subscribePush = useCallback(async (): Promise<boolean> => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) return false;

    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub }),
      });
      return true;
    } catch (err) {
      console.warn("Push subscribe failed:", err);
      return false;
    }
  }, []);

  return { requestPermission, subscribePush };
}

// ── Utility ───────────────────────────────────────────────────────────────────
function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const arr = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) arr[i] = rawData.charCodeAt(i);
  return arr.buffer;
}
