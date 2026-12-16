import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import { resolveIdentity, setServerUid, getServerUid, subscribeServerUid } from "@/lib/auth/serverIdentity";

describe("resolveIdentity", () => {
  it("while the session check is still running, uses the user the server already verified", () => {
    expect(resolveIdentity({ sessionStatus: "loading", sessionUid: null, serverUid: "A" })).toEqual({ expectedUid: "A", phase: "authenticated" });
  });
  it("with no server-verified user, keeps waiting for the session check", () => {
    expect(resolveIdentity({ sessionStatus: "loading", sessionUid: null, serverUid: null })).toEqual({ expectedUid: null, phase: "loading" });
  });
  it("once the session check answers, it always wins over the server hint", () => {
    expect(resolveIdentity({ sessionStatus: "authenticated", sessionUid: "B", serverUid: "A" })).toEqual({ expectedUid: "B", phase: "authenticated" });
    expect(resolveIdentity({ sessionStatus: "unauthenticated", sessionUid: null, serverUid: "A" })).toEqual({ expectedUid: null, phase: "unauthenticated" });
  });
  it("a signed-in session with no identity stays an error case (no uid)", () => {
    expect(resolveIdentity({ sessionStatus: "authenticated", sessionUid: null, serverUid: "A" })).toEqual({ expectedUid: null, phase: "authenticated" });
  });
  it("the same user before and after the session check gives an identical result, so nothing reloads", () => {
    const before = resolveIdentity({ sessionStatus: "loading", sessionUid: null, serverUid: "A" });
    const after = resolveIdentity({ sessionStatus: "authenticated", sessionUid: "A", serverUid: "A" });
    expect(after).toEqual(before);
  });
});

describe("server identity store", () => {
  beforeEach(() => setServerUid(null));
  it("tells subscribers only when the value changes, and stops after unsubscribe", () => {
    const fn = vi.fn();
    const off = subscribeServerUid(fn);
    setServerUid("A"); setServerUid("A");
    expect(getServerUid()).toBe("A");
    expect(fn).toHaveBeenCalledTimes(1);
    off(); setServerUid(null);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("ignores anything that is not a non-empty string", () => {
    setServerUid("" as any); expect(getServerUid()).toBeNull();
    setServerUid(42 as any); expect(getServerUid()).toBeNull();
  });
});

describe("wiring", () => {
  const provider = fs.readFileSync("components/FirebaseAuthProvider.tsx", "utf8");
  it("the dashboard layout passes the verified user id to the page", () => {
    expect(fs.readFileSync("app/dashboard/layout.tsx", "utf8")).toContain("<ServerIdentity uid={userId} />");
  });
  it("the provider syncs on the resolved identity, not the raw session status", () => {
    expect(provider).toContain("resolveIdentity({ sessionStatus, sessionUid, serverUid })");
    expect(provider).toContain("}, [expectedUid, phase]);");
  });
  it("the hint is retired once the session check has answered", () => {
    expect(provider).toContain('if (sessionStatus !== "loading") setServerUid(null);');
  });
  it("the hint is cleared when the dashboard is left", () => {
    expect(fs.readFileSync("components/ServerIdentity.tsx", "utf8")).toContain("return () => setServerUid(null);");
  });
});
