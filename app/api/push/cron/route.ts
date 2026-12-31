import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import webpush from "web-push";
import { adminDb } from "@/lib/firebaseAdmin";
import { getUserKey } from "@/lib/auth/userKey";
import { validatePushEndpoint } from "@/lib/push/allowlist";
import type { NotificationPrefs } from "@/types";
import { takeFollowUps } from "@/lib/push/followUps";
import { dateInTz, decideReminder, effectivePrefs, praiseReminder, type DayData, type ReminderKey } from "@/lib/push/reminderRules";

function initVapid() {
  const pubKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privKey = process.env.VAPID_PRIVATE_KEY;
  if (!pubKey || !privKey || pubKey.includes("your_vapid")) return false;
  try {
    webpush.setVapidDetails(
      "mailto:" + (process.env.VAPID_EMAIL ?? "admin@satat.app"),
      pubKey,
      privKey
    );
    return true;
  } catch {
    return false;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns current HH:MM in a given IANA timezone */
function nowHHMM(tz: string, now: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
}

/**
 * A reminder is still sent if the scheduler calls up to this many minutes late or skips
 * calls, as long as it has not already gone out for that day's time.
 */
const CATCH_UP_MINUTES = 15;

/** Minutes since the reminder's most recent "HH:MM" in the user's timezone (0–1439), or null for a bad time. */
function minutesSince(time: string, tz: string, now: Date): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time ?? "");
  if (!m) return null;
  const [h, min] = nowHHMM(tz, now).split(":").map(Number);
  const nowMin = (h % 24) * 60 + min; // some engines format midnight as "24:00"
  return (((nowMin - (Number(m[1]) * 60 + Number(m[2]))) % 1440) + 1440) % 1440;
}

interface StoredSubscriptionDoc {
  id: string;
  userId: string;
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  lastSent?: Record<string, string>;
}

interface PushAction {
  action: string;
  title: string;
}

interface PushPayload {
  title: string;
  body: string;
  url: string;
  actions?: PushAction[];
}

// ── Notification copy ───────────────────────────────────────────────────────────
// Multiple variants per reminder, rotated daily so they never feel robotic.
const MESSAGES: Record<string, { title: string; body: string }[]> = {
  breakfast: [
    { title: "☀️ Morning fuel",     body: "You've fasted all night — break it right. Log breakfast 🍳" },
    { title: "🍳 Rise & dine",       body: "What's powering your morning? Tap to log it." },
    { title: "⚡ Kickstart the day",  body: "Protein now = focus later. Log your first meal." },
    { title: "🥑 Good morning!",      body: "First meal sets the tone. Don't skip the log." },
  ],
  lunch: [
    { title: "🥗 Midday refuel",     body: "Halfway there — keep the momentum. Log lunch." },
    { title: "🍱 Lunch o'clock",     body: "Fuel the afternoon grind. What did you eat?" },
    { title: "🌮 Hungry yet?",        body: "Log lunch and stay on top of your macros." },
    { title: "⏱️ Lunch check-in",    body: "Quick log now — future-you will thank you." },
  ],
  dinner: [
    { title: "🍽️ Dinner time",       body: "Last meal of the day — log it and close the loop." },
    { title: "🌙 Evening fuel",       body: "Wind down right. Log dinner to hit today's goals." },
    { title: "🥘 What's cooking?",    body: "Don't let dinner slip by un-logged." },
    { title: "✨ Finish strong",      body: "One log away from a perfect nutrition day." },
  ],
  workout: [
    { title: "💪 Time to move",       body: "Your session is calling. Show up for yourself today." },
    { title: "🔥 Let's get it",       body: "Sweat now, shine later. Log your workout." },
    { title: "🏋️ Training time",      body: "Consistency beats intensity. Don't skip today." },
    { title: "⚡ Body check",         body: "Even 20 minutes counts. Log your session." },
  ],
  tasks: [
    { title: "📋 Day's almost done",  body: "Got pending tasks? Knock them out before bed." },
    { title: "✅ Quick check-in",     body: "Review what's left and end the day on a win." },
    { title: "🌟 Finish the list",    body: "Close out your tasks — momentum into tomorrow." },
    { title: "⏳ Evening review",      body: "A clear list = a clear mind. Tap to check in." },
  ],
};

const ACTIONS: Record<string, PushAction[]> = {
  meal:    [{ action: "log", title: "🍽️ Log meal" },   { action: "dismiss", title: "Later" }],
  workout: [{ action: "log", title: "💪 Log workout" }, { action: "dismiss", title: "Later" }],
  tasks:   [{ action: "log", title: "📋 View tasks" },  { action: "dismiss", title: "Later" }],
};

/** Day-of-year, used to rotate message variants so they feel fresh each day */
function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 0);
  return Math.floor((d.getTime() - start.getTime()) / 86_400_000);
}

/** Pick today's variant for a given reminder category */
function pick(key: string): { title: string; body: string } {
  const variants = MESSAGES[key];
  return variants[dayOfYear(new Date()) % variants.length];
}

/** Constant-time string comparison to prevent timing attacks */
function timingSafeEqualStr(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export const maxDuration = 60;

// ── Cron handler ──────────────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  // Initialize VAPID details for webpush signing
  initVapid();

  // Verify Vercel cron secret (fail closed: missing or empty secret returns 500)
  const secret = process.env.CRON_SECRET;
  if (!secret || !secret.trim()) {
    console.error("CRON_SECRET is not configured or empty.");
    return NextResponse.json(
      { error: "Server misconfiguration: CRON_SECRET is missing or empty" },
      { status: 500 }
    );
  }

  const auth = req.headers.get("authorization") || "";
  if (!timingSafeEqualStr(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let due = 0;
  let sent = 0;
  let failed = 0;
  let removed = 0;
  let skipped = 0;
  let cheered = 0;
  let asked = 0;

  const now = new Date();
  const currentMinute = now.toISOString().slice(0, 16); // e.g. "2026-10-05T10:45"
  const sentInRun = new Set<string>();

  try {
    // Load all push subscriptions + notification prefs in parallel
    const [subsSnap, prefsSnap] = await Promise.all([
      adminDb.collection("push_subscriptions").get(),
      adminDb.collection("notificationPrefs").get(),
    ]);

    // Build a map: userId → prefs
    const prefsMap = new Map<string, NotificationPrefs>();
    prefsSnap.docs.forEach(d => prefsMap.set(d.id, d.data() as NotificationPrefs));

    // Group subscriptions by userId, preserving doc id and lastSent tracking
    const subsByUser = new Map<string, StoredSubscriptionDoc[]>();
    subsSnap.docs.forEach(d => {
      const data = d.data() as any;
      const rawUserId = data?.userId;
      const userId = getUserKey({ id: rawUserId }) || rawUserId;
      if (!userId || !data?.subscription) return;
      if (!subsByUser.has(userId)) subsByUser.set(userId, []);
      subsByUser.get(userId)!.push({
        id: d.id,
        userId,
        subscription: data.subscription,
        lastSent: data.lastSent,
      });
    });

    // One notification to one device. A device that is gone is removed; any other failure is counted, never thrown.
    const push = async ({ id: docId, subscription: sub }: StoredSubscriptionDoc, message: PushPayload & { tag: string }, kind: string): Promise<boolean> => {
      // Endpoint allowlist validation
      const check = validatePushEndpoint(sub?.endpoint);
      if (!check.valid) {
        console.warn(
          `[push/cron] Skipped invalid endpoint: host=${check.hostname ?? "unknown"}, reason=${check.reason}`
        );
        skipped++;
        return false;
      }
      try {
        await webpush.sendNotification(sub, JSON.stringify(message));
        sent++;
        return true;
      } catch (err: any) {
        const statusCode = typeof err?.statusCode === "number" ? err.statusCode : "unknown";
        const host = check.hostname ?? "unknown";
        const shortDocId = typeof docId === "string" ? docId.slice(-6) : "unknown";

        // Log ONLY route, error.statusCode, host, last 6 chars of docId, and reminderType
        console.error(
          `[push/cron] Push error: route=/api/push/cron, statusCode=${statusCode}, host=${host}, docId=${shortDocId}, reminderType=${kind}`
        );

        // 404 or 410 -> delete subscription document and count as removed
        if (statusCode === 404 || statusCode === 410) {
          try {
            if (typeof adminDb?.collection === "function") {
              const col = adminDb.collection("push_subscriptions");
              if (typeof col?.doc === "function") {
                const docRef = col.doc(docId);
                if (typeof docRef?.delete === "function") {
                  await docRef.delete();
                }
              }
            }
          } catch (delErr) {
            console.error(
              `[push/cron] Failed to delete push_subscription docId=${shortDocId}`
            );
          }
          removed++;
        } else {
          // 400, 401, 403 or other errors: keep document and count as failed
          failed++;
        }
      }
      return false;
    };

    // For each user, check which reminders are due right now
    const handleUser = async (userId: string, subs: StoredSubscriptionDoc[]) => {
      // Every kind of reminder is always on; a user with no saved settings gets the defaults.
      const prefs = effectivePrefs(prefsMap.get(userId));
      const tz = prefs.timezone;

      // Today's data for this user, read once per kind and only when a reminder is due.
      const today = dateInTz(now, tz);
      const dayCache = new Map<string, Promise<any[] | null>>();
      const readDay = (col: "meals" | "workouts" | "tasks") => {
        if (!dayCache.has(col)) {
          const base = adminDb.collection(col).where("userId", "==", userId);
          const q = col === "tasks" ? base.where("status", "==", "pending") : base.where("date", "==", today);
          dayCache.set(col, q.get().then((snap) => snap.docs.map((d) => d.data()), () => null));
        }
        return dayCache.get(col)!;
      };
      const dayDataFor = async (key: ReminderKey): Promise<DayData | null> => {
        const col = key === "workout" ? "workouts" : key === "tasks" ? "tasks" : "meals";
        let rows: any[] | null = null;
        try { rows = await readDay(col); } catch { rows = null; }
        if (!rows) return null; // could not read: the reminder is sent
        return { meals: col === "meals" ? rows : [], workouts: col === "workouts" ? rows : [], tasks: col === "tasks" ? rows : [], today, tz };
      };
      // The whole day, for a well-done note's "still left today". An unreadable part counts as empty.
      const fullDay = async (): Promise<DayData> => {
        const safe = (col: "meals" | "workouts" | "tasks") => readDay(col).catch(() => null).then((rows) => rows ?? []);
        const [meals, workouts, tasks] = await Promise.all([safe("meals"), safe("workouts"), safe("tasks")]);
        return { meals, workouts, tasks, today, tz };
      };

      const reminders: Array<{
        enabled: boolean;
        time: string;
        key: ReminderKey;
        url: string;
        actions: PushAction[];
      }> = [
        { enabled: !!prefs.mealReminders,    time: prefs.breakfastTime,    key: "breakfast", url: "/dashboard/diet",    actions: ACTIONS.meal },
        { enabled: !!prefs.mealReminders,    time: prefs.lunchTime,        key: "lunch",     url: "/dashboard/diet",    actions: ACTIONS.meal },
        { enabled: !!prefs.mealReminders,    time: prefs.dinnerTime,       key: "dinner",    url: "/dashboard/diet",    actions: ACTIONS.meal },
        { enabled: !!prefs.workoutReminders, time: prefs.workoutTime,      key: "workout",   url: "/dashboard/workout", actions: ACTIONS.workout },
        { enabled: !!prefs.taskReminders,    time: prefs.taskReminderTime, key: "tasks",     url: "/dashboard/tasks",   actions: ACTIONS.tasks },
      ];

      for (const r of reminders) {
        if (!r.enabled) continue;
        const since = minutesSince(r.time, tz, now);
        if (since === null || since >= CATCH_UP_MINUTES) continue;
        // The UTC minute this occurrence was due: anything sent at or after it already covered it.
        const dueMinute = new Date(Math.floor(now.getTime() / 60_000) * 60_000 - since * 60_000).toISOString().slice(0, 16);
        const alreadySent = (subDoc: StoredSubscriptionDoc) => (subDoc.lastSent?.[r.key] ?? "") >= dueMinute;
        if (subs.every(alreadySent)) { skipped += subs.length; due += subs.length; continue; }
        // Skip a reminder for something already done today.
        const decision = decideReminder(r.key, await dayDataFor(r.key));
        // Already done: send a well-done note with what is still left today instead of a nudge.
        let title: string, body: string, url = r.url, actions = r.actions;
        const cheer = !decision.send;
        if (cheer) {
          const praise = praiseReminder(r.key, await fullDay(), nowHHMM(tz, now).replace(/^24/, "00"), {
            breakfast: prefs.breakfastTime, lunch: prefs.lunchTime, dinner: prefs.dinnerTime,
          });
          ({ title, body } = praise);
          url = "/dashboard";
          actions = [];
        } else {
          const picked = pick(r.key);
          title = picked.title;
          body = decision.body ?? picked.body;
        }

        // Send to EVERY subscription of the user whose reminder is due, one by one;
        // one failure must not stop the others.
        for (const subDoc of subs) {
          due++;
          const sub = subDoc.subscription;
          const docId = subDoc.id;
          const inMemoryDocKey = `${docId}_${r.key}_${dueMinute}`;
          const inMemoryEndpointKey = `${sub?.endpoint}_${r.key}_${dueMinute}`;

          // Deduplication: do not send same reminder to same subscription twice in same minute
          if (
            alreadySent(subDoc) ||
            sentInRun.has(inMemoryDocKey) ||
            sentInRun.has(inMemoryEndpointKey)
          ) {
            skipped++;
            continue;
          }

          const delivered = await push(subDoc, { title, body, url, actions, tag: `${r.url}-${Date.now()}` }, r.key);
          if (delivered) {
            if (cheer) cheered++;
            sentInRun.add(inMemoryDocKey);
            if (sub?.endpoint) sentInRun.add(inMemoryEndpointKey);

            // Record that this reminder was sent to this subscription at this minute
            try {
              if (typeof adminDb?.collection === "function") {
                const col = adminDb.collection("push_subscriptions");
                if (typeof col?.doc === "function") {
                  const docRef = col.doc(docId);
                  if (typeof docRef?.set === "function") {
                    await docRef.set(
                      {
                        lastSent: {
                          ...(subDoc.lastSent || {}),
                          [r.key]: currentMinute,
                        },
                        updatedAt: Date.now(),
                      },
                      { merge: true }
                    );
                  }
                }
              }
            } catch {
              // Non-fatal error updating lastSent in Firestore
            }
          }
        }
      }
    };

    // Users are handled a few at a time: the whole run has to fit in one minute, and
    // one user's bad data must not stop the others.
    const users = Array.from(subsByUser.entries());
    const BATCH = 20;
    for (let i = 0; i < users.length; i += BATCH) {
      const results = await Promise.allSettled(users.slice(i, i + BATCH).map(([userId, subs]) => handleUser(userId, subs)));
      for (const r of results) if (r.status === "rejected") { failed++; console.error("[push/cron] A user's reminders failed"); }
    }

    // "I'll train at 7": ask how it went. A failure here must not undo the reminders above.
    try {
      await Promise.allSettled((await takeFollowUps(now.getTime())).map(async ({ userId, title, body, url }) => {
        const devices = new Map((subsByUser.get(userId) ?? []).map((d) => [d.subscription.endpoint, d]));
        for (const subDoc of Array.from(devices.values())) {
          due++;
          if (await push(subDoc, { title, body, url, actions: [], tag: `orbit-follow-up-${Date.now()}` }, "follow-up")) asked++;
        }
      }));
    } catch (err: any) {
      console.error("[push/cron] Follow-ups failed:", err?.message);
    }
  } catch (err) {
    console.error("Cron error:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    due,
    sent,
    failed,
    removed,
    skipped,
    cheered,
    asked,
    time: now.toISOString(),
  });
}
