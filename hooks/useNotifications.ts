"use client";
import { useEffect, useCallback } from "react";
import { safeAppPath } from "@/lib/notifications/display";

export type NotificationPermission = "default" | "granted" | "denied";

// ── Hook ──────────────────────────────────────────────────────────────────────
export function useNotifications() {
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

  // Reminders themselves are sent by the server (/api/push/cron), which skips
  // anything already logged. The app schedules none of its own.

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
        body: JSON.stringify({ subscription: sub, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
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
