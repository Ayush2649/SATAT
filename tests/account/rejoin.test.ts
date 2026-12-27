import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "./fakeFirestore";

const state = vi.hoisted(() => ({ store: {} as any }));
vi.mock("@/lib/firebaseAdmin", async () => {
  const { fakeDb } = await import("./fakeFirestore");
  return { adminDb: new Proxy({}, { get: (_t, k) => (fakeDb(state.store) as any)[k] }) };
});

import { adminDb } from "@/lib/firebaseAdmin";
import { deleteUserData } from "@/lib/account/userData";
import { deletedAccountId } from "@/lib/account/deletedAccount";
import { checkAiUsage, MONTHLY_LIMITS } from "@/lib/ai/usageLimit";
import { getPlanSummary } from "@/lib/ai/planSummaryServer";
import { getProStatus, startTrialFor } from "@/lib/billing/store";
import { PRIVACY_SECTIONS } from "@/lib/legal";

const U = "108234567890123456789";
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 6);
const JAN = Date.UTC(2027, 0, 2, 6);
const remove = (now = NOW) => deleteUserData(adminDb, U, now);
const kept = () => (state.store as Store).deletedAccounts?.[deletedAccountId(U)];
const useScans = async (n: number, now = NOW) => { for (let i = 0; i < n; i++) await checkAiUsage(U, "scan", now + i * 61_000); };
const scansUsed = async (now = NOW) => (await getPlanSummary({ user: { id: U } }, now)).features.find(f => f.feature === "scan")!.used;

beforeEach(() => { state.store = {}; vi.stubEnv("NEXTAUTH_SECRET", "test-secret"); vi.stubEnv("AI_PRO_USERS", ""); });

describe("deleting an account and signing in again", () => {
  it("gives no second free trial, however many times it is repeated", async () => {
    expect(await startTrialFor(U, NOW)).toMatchObject({ plan: "pro", onTrial: true });
    for (let round = 0; round < 3; round++) {
      await remove();
      expect(state.store.billing[U]).toBeUndefined();
      expect(await getProStatus(U, NOW)).toMatchObject({ plan: "free", trialAvailable: false });
      expect(await startTrialFor(U, NOW)).toBeNull();
    }
  });

  it("after a finished trial with no AI use that month, keeps only that the trial was used", async () => {
    await startTrialFor(U, NOW);
    await remove(NOW + 8 * DAY);
    expect(kept()).toEqual({ trialUsed: true });
  });

  it("gives no trial to someone who had already bought Pro", async () => {
    state.store.billing = { [U]: { proUntil: 1, paidOnce: true } };
    await remove();
    expect(await startTrialFor(U, NOW)).toBeNull();
  });

  it("carries on this month's AI count, on the limit and in Settings", async () => {
    const limit = MONTHLY_LIMITS.free.scan;
    await useScans(limit - 1);
    await remove();
    expect(state.store.aiUsage[U]).toBeUndefined();
    expect(await scansUsed()).toBe(limit - 1);
    const later = NOW + 3_600_000;
    expect((await checkAiUsage(U, "scan", later)).allowed).toBe(true);
    await remove(later);
    await remove(later); // a second delete with nothing used in between
    expect(await checkAiUsage(U, "scan", later + 61_000)).toMatchObject({ allowed: false, reason: "month" });
    expect((await checkAiUsage(U, "scan", JAN)).allowed).toBe(true);
  });

  it("still offers the trial to someone who never used it", async () => {
    await useScans(2);
    await remove();
    expect(await getProStatus(U, NOW)).toMatchObject({ trialAvailable: true });
    expect(await startTrialFor(U, NOW)).toMatchObject({ onTrial: true });
  });

  it("loses nothing if deletion fails part way and is tried again", async () => {
    await startTrialFor(U, NOW);
    await useScans(3);
    vi.stubEnv("NEXTAUTH_SECRET", "");
    await expect(remove()).rejects.toThrow("NEXTAUTH_SECRET");
    expect(state.store.billing[U].trialUsed).toBe(true);
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
    await remove();
    expect(kept()).toEqual({ trialUsed: true, month: "2026-12", monthCounts: { scan: 3 } });
  });
});

describe("the record that is kept", () => {
  it("holds only what the Privacy Policy says, under an id that needs the server's secret", async () => {
    state.store.userProfiles = { [U]: { name: "Asha", email: "asha@example.com" } };
    await startTrialFor(U, NOW);
    await useScans(1);
    await remove();
    expect(Object.keys(kept()!).sort()).toEqual(["month", "monthCounts", "trialUsed"]);
    expect(JSON.stringify(state.store)).not.toMatch(new RegExp(`${U}|Asha|example\\.com`));
    expect(deletedAccountId(U)).toMatch(/^[0-9a-f]{64}$/);
    expect(deletedAccountId(U, "another-secret")).not.toBe(deletedAccountId(U));
    const policy = PRIVACY_SECTIONS.find(s => s.heading === "What we keep after you delete your account")!.body.join(" ");
    for (const part of [/scrambled ID/, /free trial/, /AI request/, /that month/]) expect(policy).toMatch(part);
  });

  it("is not written, or is removed, when there is nothing to remember", async () => {
    await remove();
    expect(kept()).toBeUndefined();
    await useScans(1);
    await remove();
    expect(kept()).toBeDefined();
    await remove(JAN); // last month's count no longer matters
    expect(kept()).toBeUndefined();
  });

  it("doesn't touch other people's limits", async () => {
    await startTrialFor(U, NOW);
    await remove();
    expect(await startTrialFor("someone-else", NOW)).toMatchObject({ onTrial: true });
  });
});
