import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockRead } = vi.hoisted(() => ({ mockRead: vi.fn() }));
vi.mock("@/lib/onboarding/serverStatus", () => ({ readOnboardingComplete: mockRead }));
vi.mock("next-auth/providers/google", () => ({ default: () => ({ id: "google" }) }));

import { authOptions } from "@/lib/auth";

const jwt = authOptions.callbacks!.jwt! as (args: any) => Promise<any>;

beforeEach(() => mockRead.mockReset());

describe("jwt callback: onboarded claim is server-derived", () => {
  it("ignores a client-supplied onboarded=true on update and asks Firestore", async () => {
    mockRead.mockResolvedValue(false);
    const token = await jwt({ token: { sub: "u1", onboarded: false }, trigger: "update", session: { onboarded: true } });
    expect(mockRead).toHaveBeenCalledWith("u1");
    expect(token.onboarded).toBe(false);
  });

  it("sets onboarded from Firestore on sign-in", async () => {
    mockRead.mockResolvedValue(true);
    const token = await jwt({ token: { sub: "u1" }, account: { provider: "google" } });
    expect(token.onboarded).toBe(true);
  });

  it("keeps the previous value if Firestore cannot be read", async () => {
    mockRead.mockResolvedValue(null);
    const token = await jwt({ token: { sub: "u1", onboarded: true }, trigger: "update", session: {} });
    expect(token.onboarded).toBe(true);
  });

  it("does not hit Firestore on ordinary requests", async () => {
    await jwt({ token: { sub: "u1", onboarded: false } });
    expect(mockRead).not.toHaveBeenCalled();
  });
});
