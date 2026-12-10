import { describe, it, expect, vi, beforeEach } from "vitest";

const { docs, fail } = vi.hoisted(() => ({ docs: new Map<string, any>(), fail: { on: false } }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: {
    collection: () => ({
      doc: (id: string) => ({
        get: async () => {
          if (fail.on) throw new Error("unavailable");
          return { exists: docs.has(id), data: () => docs.get(id) };
        },
      }),
    }),
  },
}));

import { readOnboardingComplete } from "@/lib/onboarding/serverStatus";

beforeEach(() => {
  docs.clear();
  fail.on = false;
});

describe("readOnboardingComplete", () => {
  it("is true only when completedAt is a number", async () => {
    docs.set("done", { completedAt: 123 });
    docs.set("draft", { draft: {} });
    expect(await readOnboardingComplete("done")).toBe(true);
    expect(await readOnboardingComplete("draft")).toBe(false);
    expect(await readOnboardingComplete("missing")).toBe(false);
    expect(await readOnboardingComplete(undefined)).toBe(false);
  });

  it("returns null on read failure so callers can fail closed", async () => {
    fail.on = true;
    expect(await readOnboardingComplete("done")).toBeNull();
  });

  it("treats pre-launch exempt accounts as complete", async () => {
    expect(await readOnboardingComplete("test_user_uid_1")).toBe(true);
  });
});
