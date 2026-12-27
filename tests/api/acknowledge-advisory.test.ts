import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), doc: vi.fn(), collection: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: { collection: m.collection, runTransaction: (fn: any) => fn({ get: m.get, set: m.set }) },
}));

import { getServerSession } from "next-auth";
import { POST } from "@/app/api/onboarding/acknowledge-advisory/route";
import { resetRateLimit } from "@/lib/onboarding/rateLimit";

const post = (body: unknown = { acknowledged: true }) =>
  POST(new NextRequest("http://localhost/api/onboarding/acknowledge-advisory", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const stored = (safety: unknown) => m.get.mockResolvedValue({ exists: true, data: () => ({ safety }) });

beforeEach(() => {
  vi.resetAllMocks();
  resetRateLimit();
  m.collection.mockReturnValue({ doc: m.doc });
  m.doc.mockImplementation((id: string) => ({ id }));
  vi.mocked(getServerSession).mockResolvedValue({ user: { id: "me" } } as any);
  stored({ healthSensitivityMode: true, advisoryAcknowledgedAt: null });
});
afterEach(() => { vi.useRealTimers(); });

describe("POST /api/onboarding/acknowledge-advisory", () => {
  it("401 when signed out", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect((await post()).status).toBe(401);
    expect(m.get).not.toHaveBeenCalled();
  });
  it.each(["{", {}, { acknowledged: false }, { acknowledged: true, userId: "someone-else" }, { acknowledged: true, advisoryAcknowledgedAt: 1 }])(
    "400 for bad input %j", async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(m.set).not.toHaveBeenCalled();
    });
  it("429 after too many requests", async () => {
    for (let i = 0; i < 10; i++) expect((await post()).status).toBe(200);
    const res = await post();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
  });
  it("writes the server's time to the caller's own profile and nothing else about health", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const res = await post();
    expect(res.status).toBe(200);
    expect(m.collection).toHaveBeenCalledWith("userProfiles");
    expect(m.doc.mock.calls).toEqual([["me"]]);
    expect(m.set).toHaveBeenCalledTimes(1);
    expect(m.set).toHaveBeenCalledWith({ id: "me" }, { safety: { advisoryAcknowledgedAt: 1_800_000_000_000 }, updatedAt: 1_800_000_000_000 }, { merge: true });
  });
  it("a second tap keeps the first time", async () => {
    stored({ healthSensitivityMode: true, advisoryAcknowledgedAt: 123 });
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).advisoryAcknowledgedAt).toBe(123);
    expect(m.set).not.toHaveBeenCalled();
  });
  it("404 with no profile, 409 when the profile is not health-sensitive; neither writes", async () => {
    m.get.mockResolvedValue({ exists: false, data: () => undefined });
    expect((await post()).status).toBe(404);
    for (const safety of [undefined, { healthSensitivityMode: false }]) {
      stored(safety);
      expect((await post()).status).toBe(409);
    }
    expect(m.set).not.toHaveBeenCalled();
  });
  it("500 without internal details when the database fails", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    m.get.mockRejectedValue(new Error("secret detail"));
    const res = await post();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
    err.mockRestore();
  });
});
