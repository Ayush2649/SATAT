import React from "react";
import fs from "fs";
import path from "path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { id: "sweep-user", name: "Priya", email: "p@example.com" } }, status: "authenticated" }),
  signOut: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/Logo", () => ({ default: () => <span>SATAT symbol</span> }));
vi.mock("@/components/ui/NotificationBell", () => ({ default: () => <button aria-label="Notifications" /> }));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/firestore", () => ({ getNotificationPrefs: vi.fn() }));
vi.mock("@/components/FirebaseAuthProvider", () => ({ useFirebaseAuth: () => ({ firebaseUser: null, isReady: false }) }));
vi.mock("firebase/firestore", () => ({ doc: vi.fn(), setDoc: vi.fn() }));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: { collection: vi.fn() } }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));

import { MarkdownText, safeHref } from "@/components/ui/MarkdownText";
import { orbitErrorMessage, OrbitHttpError } from "@/components/orbit/orbitErrors";
import OrbitView from "@/components/orbit/OrbitView";
import { testSyncLink } from "@/components/settings/HealthSyncSettings";
import {
  prefsPayload,
  isSavableTime,
  blockedHelp,
  detectNotifPlatform,
  describeTestPush,
} from "@/components/settings/NotificationSettings";
import { POST as ingestHealth } from "@/app/api/health/ingest/route";
import { GET as getToken } from "@/app/api/health/token/route";
import { adminDb } from "@/lib/firebaseAdmin";
import { DEFAULT_NOTIFICATION_PREFS } from "@/types";

const read = (p: string) => fs.readFileSync(path.resolve(__dirname, "../..", p), "utf8");

describe("S8 — Orbit markdown links only allow safe schemes", () => {
  it("accepts http, https, mailto and relative URLs", () => {
    expect(safeHref("https://satat.app")).toBe("https://satat.app");
    expect(safeHref("http://example.com/x")).toBe("http://example.com/x");
    expect(safeHref("mailto:hi@example.com")).toBe("mailto:hi@example.com");
    expect(safeHref("/dashboard/diet")).toBe("/dashboard/diet");
    expect(safeHref("#top")).toBe("#top");
  });

  it("rejects javascript:, data:, vbscript: and obfuscated schemes", () => {
    for (const bad of ["javascript:alert(1)", "JavaScript:alert(1)", " java\tscript:alert(1)", "data:text/html,<b>x</b>", "vbscript:msgbox(1)"]) {
      expect(safeHref(bad)).toBeNull();
    }
  });

  it("renders an unsafe link as plain text with no anchor", () => {
    const html = renderToStaticMarkup(<MarkdownText text="Click [here](javascript:alert(1)) now" />);
    expect(html).toContain("here");
    expect(html).not.toContain("<a");
    expect(html).not.toContain("javascript:");
  });

  it("keeps safe links working; relative links open in the same tab", () => {
    const ext = renderToStaticMarkup(<MarkdownText text="See [docs](https://satat.app)." />);
    expect(ext).toContain('href="https://satat.app"');
    expect(ext).toContain('target="_blank"');
    const rel = renderToStaticMarkup(<MarkdownText text="Open [Fuel](/dashboard/diet)." />);
    expect(rel).toContain('href="/dashboard/diet"');
    expect(rel).not.toContain('target="_blank"');
  });
});

describe("S7 — Orbit errors say what happened", () => {
  it("maps offline, 429, 401 and server errors", () => {
    expect(orbitErrorMessage(new TypeError("Failed to fetch"), false)).toMatch(/offline/i);
    expect(orbitErrorMessage(new OrbitHttpError(429), true)).toBe("Too many requests — try again in a minute.");
    expect(orbitErrorMessage(new OrbitHttpError(429, "You've used today's 150 Orbit messages. They reset at midnight."), true)).toBe("You've used today's 150 Orbit messages. They reset at midnight.");
    expect(orbitErrorMessage(new OrbitHttpError(401), true)).toBe("Please sign in again.");
    expect(orbitErrorMessage(new OrbitHttpError(503), true)).toMatch(/trouble/i);
    expect(orbitErrorMessage(new TypeError("Failed to fetch"), true)).toMatch(/couldn't connect/i);
  });
});

describe("Orbit view — G10, S7, S9, S16", () => {
  const html = renderToStaticMarkup(<OrbitView />);
  const src = read("components/orbit/OrbitView.tsx");

  it("G10: the avatar is a link to Settings named 'Settings and account'", () => {
    expect(html).toMatch(/<a[^>]*href="\/dashboard\/settings"[^>]*aria-label="Settings and account"|<a[^>]*aria-label="Settings and account"[^>]*href="\/dashboard\/settings"/);
    expect(read("styles/orbit-chat.css")).toMatch(/\.orbit-chat-avatar-link \{[^}]*width: 44px; height: 44px/);
  });

  it("S7/S16: composer has maxLength and enterKeyHint=send; Stop uses the AbortController", () => {
    expect(html).toContain('maxLength="4000"');
    expect(html).toContain('enterKeyHint="send"');
    expect(src).toContain('aria-label="Stop reply"');
    expect(src).toMatch(/const handleStop = \(\) => \{[\s\S]*?controller\.abort\(\)/);
    expect(src).toContain('Connecting…');
  });

  it("S9: Reset chat asks first and header buttons are 44px", () => {
    expect(src).toContain("Start a new chat?");
    expect(read("styles/orbit-chat.css")).toMatch(/\.orbit-chat-icon-button, \.orbit-chat-send \{[^}]*width: 44px; height: 44px/);
  });

  it("S16: no full-page reloads; tools menu closes on outside tap", () => {
    expect(src).not.toContain("window.location.href");
    expect(src).toMatch(/addEventListener\("pointerdown"/);
  });
});

describe("S1 — Health Sync test is a dry run", () => {
  let add: any, set: any, docGet: any;
  beforeEach(() => {
    add = vi.fn(); set = vi.fn();
    docGet = vi.fn().mockResolvedValue({ exists: true, data: () => ({ userId: "u1" }) });
    (adminDb.collection as any) = vi.fn().mockReturnValue({
      doc: vi.fn().mockReturnValue({ get: docGet, set }),
      add,
      where: vi.fn(),
    });
  });

  it("?dryRun=1 validates the token and writes nothing, even with a full payload", async () => {
    const req = new NextRequest("http://localhost:3000/api/health/ingest?dryRun=1", {
      method: "POST",
      headers: { Authorization: "Bearer good", "Content-Type": "application/json" },
      body: JSON.stringify({ workouts: [{ type: "running", durationMin: 28 }], bodyWeightKg: 78.2, steps: 8200 }),
    });
    const res = await ingestHealth(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, dryRun: true, workouts: 0, bodyWeight: 0, steps: 0 });
    expect(add).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("dry run still rejects a bad token", async () => {
    docGet.mockResolvedValueOnce({ exists: false });
    const req = new NextRequest("http://localhost:3000/api/health/ingest?dryRun=1", {
      method: "POST", headers: { Authorization: "Bearer bad" }, body: "{}",
    });
    expect((await ingestHealth(req)).status).toBe(401);
  });

  it("the Settings button sends a dry run with no health data", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true, dryRun: true }) });
    const result = await testSyncLink("tok", fetchImpl as any);
    expect(result.ok).toBe(true);
    expect(result.msg).toMatch(/Nothing was saved/);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/health/ingest?dryRun=1");
    expect(init.body).toBe("{}");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(read("components/settings/HealthSyncSettings.tsx")).not.toMatch(/78\.2|8200|"bodyWeightKg":75/);
  });

  it("reports an expired link and a network failure distinctly", async () => {
    const r401 = await testSyncLink("tok", vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: "Invalid token" }) }) as any);
    expect(r401).toMatchObject({ ok: false });
    expect(r401.msg).toMatch(/Regenerate/);
    const offline = await testSyncLink("tok", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as any);
    expect(offline.msg).toMatch(/connection/);
  });
});

describe("S3 — token: GET never regenerates", () => {
  it("GET ?regenerate=1 returns the existing token and deletes nothing", async () => {
    const del = vi.fn();
    const get = vi.fn().mockResolvedValue({ empty: false, docs: [{ id: "existing", ref: { delete: del } }] });
    (adminDb.collection as any) = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({ limit: vi.fn().mockReturnValue({ get }) }),
      doc: vi.fn().mockReturnValue({ set: vi.fn() }),
    });
    const nextAuth: any = await import("next-auth");
    nextAuth.getServerSession.mockResolvedValue({ user: { id: "u1", email: "u@example.com" } });
    const res = await getToken(new NextRequest("http://localhost:3000/api/health/token?regenerate=1"));
    expect((await res.json()).token).toBe("existing");
    expect(del).not.toHaveBeenCalled();
  });

  it("the client checks r.ok and offers Retry on failure", () => {
    const src = read("components/settings/HealthSyncSettings.tsx");
    expect(src).toContain('fetch("/api/health/token", { method: "POST" })');
    expect(src).toMatch(/Couldn&apos;t load your sync link/);
    expect(src).toMatch(/onClick=\{loadToken\}/);
  });
});

describe("S2/S4/S5/S14 — notification settings", () => {
  it("S2: with an existing doc only the changed field (plus timezone) is written", () => {
    const current = { ...DEFAULT_NOTIFICATION_PREFS, lunchTime: "12:30" };
    expect(prefsPayload({ mealReminders: false }, current, true, "Asia/Kolkata")).toEqual({ mealReminders: false, timezone: "Asia/Kolkata" });
  });

  it("S2: with no doc yet the full set is written once", () => {
    const out = prefsPayload({ workoutTime: "06:00" }, DEFAULT_NOTIFICATION_PREFS, false, "UTC");
    expect(out).toMatchObject({ ...DEFAULT_NOTIFICATION_PREFS, workoutTime: "06:00", timezone: "UTC" });
  });

  it("S2: load failure shows Retry and disables controls; failed save rolls back and toasts", () => {
    const src = read("components/settings/NotificationSettings.tsx");
    expect(src).toContain("Couldn&apos;t load your reminder settings");
    expect(src).toContain("controlsDisabled");
    expect(src).toMatch(/setPrefs\(\(p\) => \{[\s\S]*?previous\[k\]/);
    expect(src).toMatch(/toast\("Couldn't save your reminder setting/);
    expect(src).not.toContain("saveNotificationPrefs(userId, next)");
  });

  it("S4: blank or partial times are never saved", () => {
    expect(isSavableTime("")).toBe(false);
    expect(isSavableTime("7:5")).toBe(false);
    expect(isSavableTime("07:05")).toBe(true);
    expect(isSavableTime("23:59")).toBe(true);
    expect(isSavableTime("24:00")).toBe(false);
  });

  it("S5: blocked-notification help depends on the platform; no debug row", () => {
    expect(detectNotifPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("ios");
    expect(detectNotifPlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120")).toBe("android");
    expect(detectNotifPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120")).toBe("desktop");
    expect(blockedHelp("ios")).toMatch(/Settings app/);
    expect(blockedHelp("android")).toMatch(/Permissions|App info/);
    expect(blockedHelp("desktop")).toMatch(/Site settings/);
    expect(blockedHelp("android")).not.toMatch(/Safari/);
    expect(read("components/settings/NotificationSettings.tsx")).not.toContain("Browser permission:");
  });

  it("S14: a network error is not reported as 'no subscription'", () => {
    expect(describeTestPush(null, null).msg).toMatch(/connection/);
    expect(describeTestPush({ ok: true, status: 200 }, { sent: 1 }).ok).toBe(true);
    expect(describeTestPush({ ok: true, status: 200 }, { sent: 0, reason: "no_subscriptions" }).msg).toMatch(/isn't set up/);
    expect(describeTestPush({ ok: false, status: 500 }, { error: "Push notifications not configured" }).msg).toMatch(/aren't set up on the server/);
  });
});

describe("S10/S11/S12 — settings actions", () => {
  it("S10: sign out asks first and resets if signOut throws", () => {
    const src = read("components/settings/AccountPrivacySettings.tsx");
    expect(src).toContain("Sign out of SATAT?");
    expect(src).toMatch(/catch \{\s*busyRef\.current = false;\s*setSigningOut\(false\)/);
  });

  it("S11: reset-onboarding uses the shared Sheet and the router", () => {
    const src = read("components/settings/OnboardingSetupSettings.tsx");
    expect(src).toContain("<Sheet");
    expect(src).toContain('router.replace("/onboarding")');
    expect(src).not.toContain("window.location");
  });

  it("S12: appearance uses next-themes only, with aria-pressed", () => {
    const src = read("components/settings/AppearanceSettings.tsx");
    expect(src).not.toContain("classList");
    expect(src).toContain("aria-pressed={isSelected}");
  });
});
