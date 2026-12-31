import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
(globalThis as any).React = React;

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { StepsCardView, saveSteps, type StepsState } from "@/components/dashboard/StepsCard";

const noop = () => {};
const render = (state: StepsState, isToday = true) =>
  renderToStaticMarkup(<StepsCardView state={state} isToday={isToday} onAdd={noop} onRetry={noop} />);
const ready = (steps: number, source: "watch" | "manual" | null): StepsState =>
  ({ status: "ready", steps, source, updatedAt: source ? Date.UTC(2026, 11, 16, 10, 40) : null, goal: 8000 });

describe("StepsCardView", () => {
  it("loading shows a status role and no number", () => {
    const html = render({ status: "loading" });
    expect(html).toContain('role="status"');
    expect(html).not.toContain("8,000");
  });

  it("error shows Couldn't load steps and Retry, and no zero", () => {
    const html = render({ status: "error" });
    expect(html).toContain("Couldn&#x27;t load steps");
    expect(html).toContain("Retry");
    expect(html).not.toMatch(/>0</);
    expect(html).not.toContain("No steps yet");
  });

  it("empty shows No steps yet, Add steps and Connect a watch", () => {
    const html = render(ready(0, null));
    expect(html).toContain("No steps yet");
    expect(html).toContain("Add steps");
    expect(html).toContain("Connect a watch");
    expect(html).toContain('href="/dashboard/settings#health-sync"');
  });

  it("watch day shows the count, the source, 78% and no Edit button", () => {
    const html = render(ready(6240, "watch"));
    expect(html).toContain("6,240");
    expect(html).toContain("/ 8,000");
    expect(html).toContain("From your watch");
    expect(html).toContain("78%");
    expect(html).toContain('aria-valuenow="78"');
    expect(html).not.toContain("Edit");
    expect(html).not.toContain("Add steps");
  });

  it("manual day shows Entered by you and an Edit button", () => {
    const html = render(ready(3000, "manual"));
    expect(html).toContain("Entered by you");
    expect(html).toContain("Edit");
  });

  it("a manual day of zero steps is still a manual day", () => {
    const html = render(ready(0, "manual"));
    expect(html).toContain("Entered by you");
    expect(html).not.toContain("No steps yet");
  });

  it("goal reached shows Goal reached and a full bar", () => {
    const html = render(ready(15000, "watch"));
    expect(html).toContain("Goal reached");
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain("15,000");
  });

  it("every button is at least 44px tall", () => {
    for (const state of [ready(0, null), ready(10, "manual"), { status: "error" } as StepsState]) {
      const html = render(state);
      const buttons = html.match(/<(button|a)[^>]*>/g) ?? [];
      expect(buttons.length).toBeGreaterThan(0);
      for (const b of buttons) expect(b).toContain("min-h-11");
    }
  });
});

describe("saveSteps", () => {
  const okFetch = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as any;

  it("rejects bad input without calling fetch", async () => {
    for (const raw of ["12.7", "abc", "", "-5", "200001", "1e9"]) {
      const f = okFetch(200, {});
      expect(await saveSteps("2026-12-16", raw, f)).toEqual({ ok: false, msg: "Enter a whole number of steps from 0 to 200,000." });
      expect(f).not.toHaveBeenCalled();
    }
  });

  it("sends a PUT with the date and the number", async () => {
    const f = okFetch(200, { steps: 6240 });
    expect(await saveSteps("2026-12-16", " 6240 ", f)).toEqual({ ok: true, steps: 6240 });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/health/activity");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ date: "2026-12-16", steps: 6240 });
  });

  it("maps 409 to the watch message", async () => {
    expect(await saveSteps("2026-12-16", "10", okFetch(409, { code: "WATCH_SOURCE" })))
      .toEqual({ ok: false, msg: "Today's steps come from your watch." });
  });

  it("maps other failures and a thrown fetch to the retry message", async () => {
    const msg = "Couldn't save your steps. Try again.";
    expect(await saveSteps("2026-12-16", "10", okFetch(500, {}))).toEqual({ ok: false, msg });
    expect(await saveSteps("2026-12-16", "10", okFetch(401, {}))).toEqual({ ok: false, msg });
    const boom = vi.fn(async () => { throw new Error("offline"); }) as any;
    expect(await saveSteps("2026-12-16", "10", boom)).toEqual({ ok: false, msg });
  });
});

describe("Home wiring", () => {
  it("HomeView renders StepsCard in both layouts", () => {
    const src = fs.readFileSync("components/dashboard/HomeView.tsx", "utf8");
    const phone = fs.readFileSync("components/dashboard/today/PhoneToday.tsx", "utf8");
    expect(src.split("<StepsCard").length - 1).toBe(1);
    expect(phone.split("<StepsCard").length - 1).toBe(1);
    expect(src).toContain("date={selectedDate}");
  });
  it("Settings has the health-sync anchor", () => {
    expect(fs.readFileSync("app/dashboard/settings/page.tsx", "utf8")).toContain('id="health-sync"');
  });
});
