import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { MARK_CORE, MARK_RIBBON } from "@/lib/brand/mark";
import { OPENING_DONE_EVENT, OPENING_SEEN_KEY, afterOpening } from "@/lib/opening";
import { OPENING_SCRIPT } from "@/lib/openingScript";

(globalThis as any).React = React;

function storage(initial: Record<string, string> = {}, blocked = false) {
  const m = new Map(Object.entries(initial));
  const guard = () => { if (blocked) throw new Error("blocked"); };
  return { getItem: (k: string) => { guard(); return m.get(k) ?? null; }, setItem: (k: string, v: string) => { guard(); m.set(k, v); } };
}
const rect = (left: number, top: number, width: number) => ({ getBoundingClientRect: () => ({ left, top, width }) });
type Open = { path?: string; tab?: ReturnType<typeof storage>; saved?: ReturnType<typeof storage>; logos?: ReturnType<typeof rect>[]; animations?: any[] };

/** Runs the real script in a pretend page. */
function open({ path = "/dashboard", tab = storage(), saved = storage(), logos = [rect(0, 0, 0), rect(12, 13.5, 40)], animations = [] }: Open = {}) {
  let mark: string | null = null;
  const on: Record<string, (e?: any) => void> = {}, keys: Record<string, any> = {}, style: Record<string, string> = {}, sent: string[] = [];
  const overlay = {
    querySelector: () => rect(97, 318, 196),
    style: { setProperty: (k: string, v: string) => { style[k] = String(v); } },
    addEventListener: (n: string, f: any) => { on[n] = f; },
  };
  const document = {
    documentElement: { setAttribute: (_: string, v: string) => { mark = v; }, removeAttribute: () => { mark = null; } },
    getElementById: () => overlay, querySelectorAll: () => logos, getAnimations: () => animations,
  };
  const window = { addEventListener: (n: string, f: any) => { keys[n] = f; }, removeEventListener: (n: string) => { delete keys[n]; }, dispatchEvent: (e: Event) => sent.push(e.type) };
  const timers: [number, () => void][] = [];
  let now = 0, frame: (t: number) => void = () => {};
  new Function("location", "document", "window", "sessionStorage", "localStorage", "setTimeout", "requestAnimationFrame", OPENING_SCRIPT)(
    { pathname: path }, document, window, tab, saved, (f: () => void, ms: number) => timers.push([ms, f]), (f: (t: number) => void) => { frame = f; });
  return { playing: () => mark, on, keys, style, sent, late: () => timers.sort((a, b) => b[0] - a[0])[0][1](), frame: (gap: number) => { now += gap; const f = frame; frame = () => {}; f(now); } };
}

afterEach(() => vi.unstubAllGlobals());

describe("when the logo opening plays", () => {
  it("is long the first time and short on later fresh opens", () => {
    const saved = storage();
    expect(open({ saved }).playing()).toBe("first");
    expect(open({ saved }).playing()).toBe("again");
    expect(open({ saved }).playing()).toBe("again");
  });
  it("does not replay on a refresh or after moving around", () => {
    const tab = storage();
    expect(open({ tab }).playing()).toBe("first");
    expect(open({ tab }).playing()).toBe(null);
  });
  it("stays out of the way when a reminder opens another page, and afterwards on Today", () => {
    const tab = storage(), saved = storage();
    expect(open({ tab, saved, path: "/dashboard/diet" }).playing()).toBe(null);
    expect(open({ tab, saved }).playing()).toBe(null);
    expect(saved.getItem(OPENING_SEEN_KEY)).toBe(null);
  });
  it("skips itself when the phone blocks storage, instead of playing every time", () => {
    expect(open({ tab: storage({}, true) }).playing()).toBe(null);
    expect(open({ saved: storage({}, true) }).playing()).toBe("again");
  });
});

describe("while the app is busy loading", () => {
  const at = (animationName: string, currentTime: number) => ({ animationName, currentTime, effect: { getTiming: () => ({ delay: 1180 }) } });
  it("carries on from the same spot after a stall instead of jumping", () => {
    const line = at("opening-right", 0), other = at("spin", 0);
    const page = open({ animations: [line, other] });
    const frame = (gap: number) => { line.currentTime += gap; other.currentTime += gap; page.frame(gap); };
    frame(16); frame(17); frame(17);
    expect(line.currentTime).toBe(50);
    frame(317);
    expect(line.currentTime).toBe(67);
    expect(other.currentTime).toBe(367);
  });
  it("gives up pausing on a very slow phone, and after the window was hidden", () => {
    const line = at("opening-right", 0);
    const page = open({ animations: [line] });
    const frame = (gap: number) => { line.currentTime += gap; page.frame(gap); };
    frame(16);
    frame(5000);
    expect(line.currentTime).toBe(5016);
    for (let i = 0; i < 8; i++) frame(417);
    // 1.2 seconds held back in all, then it keeps going.
    expect(line.currentTime).toBe(5016 + 8 * 417 - 1200);
  });
  it("leaves the flight to the header alone", () => {
    const home = at("opening-home", 0);
    const page = open({ animations: [home] });
    page.frame(16);
    page.on.animationstart({ animationName: "opening-home" });
    home.currentTime = 1500;
    page.frame(300);
    expect(home.currentTime).toBe(1500);
  });
});

describe("how the opening ends", () => {
  it("flies to the logo that is on screen, exactly", () => {
    const page = open();
    page.on.animationstart({ animationName: "opening-word-in" });
    expect(page.style).toEqual({ "--opening-x": "-85px", "--opening-y": "-304.5px", "--opening-scale": String(40 / 196), "--opening-end": "1" });
  });
  it("fades instead when no logo is on screen", () => {
    const page = open({ logos: [rect(0, 0, 0)] });
    page.on.animationstart({ animationName: "opening-word-in" });
    expect(page.style).toEqual({});
  });
  it("finishes once, after the logo has landed", () => {
    const page = open();
    page.on.animationend({ animationName: "opening-dot" });
    expect(page.playing()).toBe("first");
    page.on.animationend({ animationName: "opening-home" });
    page.late();
    expect(page.playing()).toBe(null);
    expect(page.sent).toEqual([OPENING_DONE_EVENT]);
    expect(page.keys.keydown).toBeUndefined();
  });
  it("finishes even if the browser never reports the end", () => {
    const page = open();
    page.late();
    expect(page.playing()).toBe(null);
  });
  it("a tap or key jumps to the logo leaving, and leaves other animations alone", () => {
    const at = (animationName: string, currentTime: number) => ({ animationName, currentTime, effect: { getTiming: () => ({ delay: 2760 }) } });
    for (const how of ["tap", "key"]) {
      const animations = [at("opening-dot", 300), at("opening-home", 300), at("spin", 300)];
      const page = open({ animations });
      if (how === "tap") page.on.pointerdown(); else page.keys.keydown();
      expect(animations.map((a) => a.currentTime)).toEqual([2760, 2760, 300]);
      expect(page.playing()).toBe("first");
    }
  });
  it("a tap ends it at once when there is nothing to jump to", () => {
    const page = open();
    page.on.pointerdown();
    expect(page.playing()).toBe(null);
  });
});

describe("the welcome reel", () => {
  it("waits for the opening, and starts straight away without one", () => {
    const listeners = new Map<string, () => void>();
    vi.stubGlobal("window", { addEventListener: (n: string, f: () => void) => listeners.set(n, f), removeEventListener: (n: string) => listeners.delete(n) });
    let playing = true;
    vi.stubGlobal("document", { documentElement: { hasAttribute: () => playing } });
    const run = vi.fn();
    const cancel = afterOpening(run);
    expect(run).not.toHaveBeenCalled();
    listeners.get(OPENING_DONE_EVENT)!();
    expect(run).toHaveBeenCalledTimes(1);
    cancel();
    expect(listeners.size).toBe(0);
    playing = false;
    afterOpening(run);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("the opening's drawing", () => {
  it("is the real logo, hidden from screen readers and off until asked for", async () => {
    const { default: Opening } = await import("@/components/Opening");
    const html = renderToStaticMarkup(React.createElement(Opening));
    for (const half of MARK_RIBBON.split("Z").filter(Boolean)) expect(html).toContain(`d="${half}Z"`);
    expect(html).toContain(MARK_CORE);
    expect(html).not.toContain('d="Z"');
    expect(html).toContain('aria-hidden="true"');
    // The script must follow the markup it looks for.
    expect(html.indexOf("<script>")).toBeGreaterThan(html.indexOf('id="satat-opening"'));
    expect(readFileSync("styles/opening.css", "utf8")).toContain(".opening { display: none; }");
  });
  it("lasts 3.5 seconds the first time and 1.6 after that", () => {
    const css = readFileSync("styles/opening.css", "utf8");
    const ends = Array.from(css.matchAll(/--opening-leave: (\d+)ms; --opening-out: (\d+)ms/g), (m) => +m[1] + +m[2]);
    expect(ends).toEqual([1640, 3500]);
  });
});
