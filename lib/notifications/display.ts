/**
 * Local (in-page) reminder notifications.
 *
 * `new Notification()` throws "Illegal constructor" on Android Chrome and is not
 * available to installed iOS PWAs, so reminders must go through the service
 * worker registration. The constructor is only a last resort on desktop
 * browsers without a registered worker.
 */
export interface LocalNotification {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export interface NotificationEnv {
  permission: () => NotificationPermission | "unsupported";
  getRegistration: () => Promise<Pick<ServiceWorkerRegistration, "showNotification"> | undefined>;
  construct?: (title: string, options: NotificationOptions) => { onclick: unknown; close: () => void };
  navigate?: (url: string) => void;
}

const ICON = "/satat-icon-192.png?v=4";
// Android draws only the outline of a badge, so it needs a see-through image.
const BADGE = "/satat-badge-96.png?v=4";

export function browserNotificationEnv(): NotificationEnv {
  return {
    permission: () =>
      typeof window === "undefined" || typeof Notification === "undefined"
        ? "unsupported"
        : Notification.permission,
    getRegistration: async () => {
      if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return undefined;
      try {
        return (await navigator.serviceWorker.getRegistration()) ?? undefined;
      } catch {
        return undefined;
      }
    },
    construct: (title, options) => new Notification(title, options),
    navigate: (url) => {
      window.focus();
      window.location.href = url;
    },
  };
}

/** Returns how the notification was shown, or null if it could not be. */
export async function displayNotification(
  n: LocalNotification,
  env: NotificationEnv = browserNotificationEnv()
): Promise<"service-worker" | "constructor" | null> {
  if (env.permission() !== "granted") return null;
  const url = safeAppPath(n.url) ?? "/dashboard";
  const options: NotificationOptions & { vibrate?: number[] } = {
    body: n.body,
    icon: ICON,
    badge: BADGE,
    tag: n.tag ?? `satat-${Date.now()}`,
    data: { url },
    vibrate: [100, 50, 100],
  };

  const reg = await env.getRegistration();
  if (reg) {
    try {
      await reg.showNotification(n.title, options);
      return "service-worker";
    } catch {
      // fall through to constructor
    }
  }

  if (!env.construct) return null;
  try {
    const notif = env.construct(n.title, options);
    notif.onclick = () => {
      env.navigate?.(url);
      notif.close();
    };
    return "constructor";
  } catch {
    return null;
  }
}

/** Only same-origin absolute paths, e.g. "/dashboard/diet". */
export function safeAppPath(url: unknown): string | null {
  if (typeof url !== "string") return null;
  if (!url.startsWith("/") || url.startsWith("//") || url.includes("\\")) return null;
  return url;
}
