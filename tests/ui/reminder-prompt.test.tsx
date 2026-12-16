import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/ui/Sheet", () => ({
  default: ({ title, children, footer }: any) => <div role="dialog"><h2>{title}</h2>{children}{footer}</div>,
}));

import { shouldOfferReminders, enableReminders, cleanTimezone } from "@/lib/push/enable";
import { ReminderPromptView } from "@/components/ReminderPrompt";

const ok = { supported: true, permission: "default" as const, isIOS: false, isStandalone: false, alreadyAsked: false, tourSeen: true };

describe("shouldOfferReminders", () => {
  it("offers once, when permission is undecided and the tour is over", () => {
    expect(shouldOfferReminders(ok)).toBe(true);
  });
  it("does not offer when already asked, already decided, unsupported, or the tour is still up", () => {
    expect(shouldOfferReminders({ ...ok, alreadyAsked: true })).toBe(false);
    expect(shouldOfferReminders({ ...ok, permission: "granted" })).toBe(false);
    expect(shouldOfferReminders({ ...ok, permission: "denied" })).toBe(false);
    expect(shouldOfferReminders({ ...ok, supported: false })).toBe(false);
    expect(shouldOfferReminders({ ...ok, tourSeen: false })).toBe(false);
  });
  it("on iPhone offers only inside the Home Screen app", () => {
    expect(shouldOfferReminders({ ...ok, isIOS: true, isStandalone: false })).toBe(false);
    expect(shouldOfferReminders({ ...ok, isIOS: true, isStandalone: true })).toBe(true);
  });
});

describe("cleanTimezone", () => {
  it("keeps a real timezone and drops anything else", () => {
    expect(cleanTimezone("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(cleanTimezone("Mars/Olympus")).toBeNull();
    expect(cleanTimezone(42)).toBeNull();
    expect(cleanTimezone("x".repeat(80))).toBeNull();
  });
});

describe("enableReminders", () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/x" };
  const env = (permission: string, fetchImpl: any) => ({
    requestPermission: vi.fn().mockResolvedValue(permission),
    registerWorker: vi.fn().mockResolvedValue({ pushManager: { subscribe: vi.fn().mockResolvedValue(sub) } }),
    vapidKey: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
    timezone: "Asia/Kolkata",
    fetchImpl,
  });
  it("after Allow, subscribes the device and sends the timezone", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const e = env("granted", fetchImpl);
    expect(await enableReminders(e)).toEqual({ permission: "granted", subscribed: true });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/push/subscribe");
    expect(JSON.parse(init.body)).toEqual({ subscription: sub, timezone: "Asia/Kolkata" });
  });
  it("after Don't Allow, registers nothing", async () => {
    const fetchImpl = vi.fn();
    const e = env("denied", fetchImpl);
    expect(await enableReminders(e)).toEqual({ permission: "denied", subscribed: false });
    expect(e.registerWorker).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("reports not subscribed when the server refuses or the request fails", async () => {
    expect(await enableReminders(env("granted", vi.fn().mockResolvedValue({ ok: false, status: 422 })))).toEqual({ permission: "granted", subscribed: false });
    expect(await enableReminders(env("granted", vi.fn().mockRejectedValue(new Error("offline"))))).toEqual({ permission: "granted", subscribed: false });
  });
  it("treats a throwing permission request as undecided", async () => {
    const e = { ...env("granted", vi.fn()), requestPermission: vi.fn().mockRejectedValue(new Error("no")) };
    expect(await enableReminders(e)).toEqual({ permission: "default", subscribed: false });
  });
});

describe("ReminderPromptView", () => {
  it("shows the title, what reminders do, and both buttons at 44px", () => {
    const html = renderToStaticMarkup(<ReminderPromptView busy={false} onAllow={() => {}} onLater={() => {}} />);
    expect(html).toContain("Turn on reminders");
    expect(html).toContain("only for things you haven&#x27;t logged yet");
    expect(html).toContain("Allow reminders");
    expect(html).toContain("Not now");
    expect(html.match(/min-h-11/g)?.length).toBe(2);
  });
  it("while working, only Allow is disabled so the user can still leave", () => {
    const html = renderToStaticMarkup(<ReminderPromptView busy onAllow={() => {}} onLater={() => {}} />);
    expect(html.match(/disabled=""/g)?.length).toBe(1);
    expect(html).toContain('aria-busy="true"');
  });
});

describe("wiring", () => {
  it("the dashboard layout mounts the prompt", () => {
    expect(fs.readFileSync("app/dashboard/layout.tsx", "utf8")).toContain("<ReminderPrompt />");
  });
  it("the bell and Settings also send the timezone when subscribing", () => {
    for (const p of ["components/ui/NotificationBell.tsx", "components/settings/NotificationSettings.tsx"]) {
      expect(fs.readFileSync(p, "utf8")).toContain("body: JSON.stringify({ subscription: sub, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })");
    }
  });
});

describe("enableReminders never hangs", () => {
  it("gives up when the device registration does not finish in time", async () => {
    const env = {
      requestPermission: vi.fn().mockResolvedValue("granted"),
      registerWorker: () => new Promise<never>(() => {}),
      vapidKey: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
      timezone: "Asia/Kolkata",
      fetchImpl: vi.fn(),
      timeoutMs: 20,
    };
    expect(await enableReminders(env as any)).toEqual({ permission: "granted", subscribed: false });
  });
});

describe("ReminderPrompt behaviour (source)", () => {
  const src = fs.readFileSync("components/ReminderPrompt.tsx", "utf8");
  it("Not now and close work even while Allow is in progress", () => {
    expect(src).not.toContain("if (!busy) onLater()");
    expect(src).not.toMatch(/onClick=\{onLater\} disabled/);
  });
  it("only remembers a real answer, so a dismissed system box asks again next time", () => {
    expect(src).toContain('if (result.permission !== "default") remember();');
  });
  it("stops checking once nothing can change the answer", () => {
    expect(src).toContain("if (offer || tourSeen || !supported || checks >= 40)");
  });
});
