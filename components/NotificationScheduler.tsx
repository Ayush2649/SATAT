"use client";

import { useNotifications } from "@/hooks/useNotifications";

/**
 * Registers the service worker and handles taps on a notification.
 * Reminders are sent by the server, so this loads no user data.
 */
export default function NotificationScheduler() {
  useNotifications();
  return null;
}
