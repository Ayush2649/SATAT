import { afterEach, describe, expect, it, vi } from "vitest";
import { PLAY_APP_SCRIPT, PLAY_KEY, PLAY_PACKAGE, PLAY_START_PATH, clearBrowserStorage, inPlayApp } from "@/lib/playApp";

function storage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), clear: () => m.clear() };
}
type Phone = { search?: string; referrer?: string; mode?: string; tab?: ReturnType<typeof storage>; saved?: ReturnType<typeof storage> };
/** Runs the real script from <head> in a pretend window and says whether it marked the page. */
function open({ search = "", referrer = "", mode = "browser", tab = storage(), saved = storage() }: Phone = {}) {
  let mark: string | null = null;
  const document = { referrer, documentElement: { setAttribute: (_: string, v: string) => { mark = v; } } };
  new Function("location", "document", "sessionStorage", "localStorage", "matchMedia", PLAY_APP_SCRIPT)(
    { search }, document, tab, saved, (q: string) => ({ matches: q === `(display-mode: ${mode})` }));
  return mark === "play";
}

afterEach(() => vi.unstubAllGlobals());

describe("knowing we're in the Google Play app", () => {
  it("knows when the app opens SATAT", () => {
    expect(open({ search: new URL(PLAY_START_PATH, "https://x.test").search, mode: "standalone" })).toBe(true);
    expect(open({ referrer: `android-app://${PLAY_PACKAGE}/`, mode: "standalone" })).toBe(true);
  });
  it("still knows after a signed-out visit is sent to the home page", () => {
    expect(open({ search: `?callbackUrl=${encodeURIComponent(PLAY_START_PATH)}` })).toBe(true);
  });
  it("remembers across pages, and in a window opened by a reminder", () => {
    const tab = storage(), saved = storage();
    open({ search: "?app=play", tab, saved });
    expect(open({ tab, saved })).toBe(true);
    expect(open({ saved, mode: "standalone" })).toBe(true);
  });
  it("leaves buying on in normal Chrome on the same phone", () => {
    const saved = storage({ [PLAY_KEY]: "1" });
    expect(open({ saved })).toBe(false);
  });
  it("leaves the website, the installed web app and links from other apps alone", () => {
    expect(open()).toBe(false);
    expect(open({ mode: "standalone" })).toBe(false);
    expect(open({ referrer: "android-app://com.google.android.gm/" })).toBe(false);
    expect(open({ search: "?app=player" })).toBe(false);
    expect(open({ search: "?q=%E0%A4%A" })).toBe(false);
  });
  it("works when the browser blocks storage", () => {
    const blocked = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); }, clear() {} } as never;
    expect(open({ search: "?app=play", tab: blocked, saved: blocked })).toBe(true);
    expect(open({ tab: blocked, saved: blocked, mode: "standalone" })).toBe(false);
  });
});

describe("clearing the browser after deleting an account", () => {
  const stub = (app: string | null) => {
    const w = { localStorage: storage({ a: "1", [PLAY_KEY]: "1" }), sessionStorage: storage({ b: "1" }) };
    vi.stubGlobal("window", w);
    vi.stubGlobal("document", { documentElement: { getAttribute: () => app } });
    return w;
  };
  it("removes everything but still knows it's the Play app", () => {
    const w = stub("play");
    clearBrowserStorage();
    expect(w.localStorage.getItem("a")).toBeNull();
    expect(w.sessionStorage.getItem("b")).toBeNull();
    expect(w.localStorage.getItem(PLAY_KEY)).toBe("1");
    expect(w.sessionStorage.getItem(PLAY_KEY)).toBe("1");
  });
  it("removes everything on the website", () => {
    const w = stub(null);
    clearBrowserStorage();
    expect(w.localStorage.getItem(PLAY_KEY)).toBeNull();
  });
  it("is off while rendering on the server", () => expect(inPlayApp()).toBe(false));
});
