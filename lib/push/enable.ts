// lib/push/enable.ts
// Turning reminders on for this device. Client-safe; the pieces that touch the
// browser are passed in so the logic can be tested.

export interface OfferInput {
  supported: boolean;
  permission: "default" | "granted" | "denied";
  isIOS: boolean;
  isStandalone: boolean;
  alreadyAsked: boolean;
  tourSeen: boolean;
}

/** Show the first-start prompt? Once per device, only while the choice is still open. */
export function shouldOfferReminders(i: OfferInput): boolean {
  if (!i.supported || i.alreadyAsked || !i.tourSeen) return false;
  if (i.permission !== "default") return false;
  // iPhone allows notifications only inside the app added to the Home Screen.
  if (i.isIOS && !i.isStandalone) return false;
  return true;
}

/** A real IANA timezone name, or null. */
export function cleanTimezone(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

export function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const arr = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) arr[i] = rawData.charCodeAt(i);
  return arr.buffer;
}

export interface EnableEnv {
  requestPermission: () => Promise<string>;
  registerWorker: () => Promise<{ pushManager: { subscribe: (o: any) => Promise<unknown> } }>;
  vapidKey: string | undefined;
  timezone: string;
  fetchImpl: typeof fetch;
  /** Give up registering the device after this long. Default 10 seconds. */
  timeoutMs?: number;
}

export interface EnableResult {
  permission: "default" | "granted" | "denied";
  /** True only when this device is registered with the server for reminders. */
  subscribed: boolean;
}

/** Ask the system for permission, then register this device for reminders. */
export async function enableReminders(env: EnableEnv): Promise<EnableResult> {
  let permission: EnableResult["permission"];
  try {
    const p = await env.requestPermission();
    permission = p === "granted" || p === "denied" ? p : "default";
  } catch {
    return { permission: "default", subscribed: false };
  }
  if (permission !== "granted" || !env.vapidKey) return { permission, subscribed: false };
  const vapidKey = env.vapidKey;
  const register = async (): Promise<boolean> => {
    const reg = await env.registerWorker();
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
    const res = await env.fetchImpl("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub, timezone: env.timezone }),
    });
    return res.ok;
  };
  // A service worker that never becomes ready, or a dead connection, must not hang the caller.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), env.timeoutMs ?? 10_000); });
  try {
    return { permission, subscribed: await Promise.race([register(), timeout]) };
  } catch {
    return { permission, subscribed: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The real browser pieces, for use in components. */
export function browserEnableEnv(): EnableEnv {
  return {
    requestPermission: () => Notification.requestPermission(),
    registerWorker: async () => {
      await navigator.serviceWorker.register("/sw.js");
      return navigator.serviceWorker.ready;
    },
    vapidKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    fetchImpl: (...a) => fetch(...a),
  };
}
