import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/orbit/serverContext", () => ({
  getAllTasks: vi.fn(async () => []), getAllMeals: vi.fn(async () => []), getWorkoutSessions: vi.fn(async () => []),
  getAllHabits: vi.fn(async () => []), getBodyWeightEntries: vi.fn(async () => [{ date: "2026-12-01", weightKg: 61 }]), getHealthActivity: vi.fn(async () => []),
}));
vi.mock("@/lib/domain/user", () => ({ getUserProfile: vi.fn(), getUserMacroGoals: vi.fn(async () => null), getUserPreferences: vi.fn(async () => null) }));

import { buildOrbitContext } from "@/lib/orbit/contextEngine";
import { serializeOrbitContext } from "@/lib/orbit/contextSerializer";
import { getUserProfile } from "@/lib/domain/user";
import { getBodyWeightEntries } from "@/lib/orbit/serverContext";

const profile = (safety: unknown) => vi.mocked(getUserProfile).mockResolvedValue(safety === undefined ? null : ({ userId: "u1", safety } as any));
const load = async (domains: string[]) => serializeOrbitContext(await buildOrbitContext({ domains: domains as any, temporalScope: "today" }));

beforeEach(() => vi.clearAllMocks());

describe("the health-sensitive flag reaches Orbit", () => {
  it("with the profile requested: flag and weight, one profile read", async () => {
    profile({ healthSensitivityMode: true, advisoryAcknowledgedAt: 1 });
    expect((await load(["profile"]))?.profile).toEqual({ healthSensitive: true, weightKg: 61 });
    expect(getUserProfile).toHaveBeenCalledTimes(1);
  });
  it("without the profile requested: the flag only, no weight read", async () => {
    profile({ healthSensitivityMode: true });
    expect((await load(["tasks"]))?.profile).toEqual({ healthSensitive: true });
    expect(getBodyWeightEntries).not.toHaveBeenCalled();
  });
  it.each([undefined, null, {}, { healthSensitivityMode: null }, { healthSensitivityMode: "true" }, { healthSensitivityMode: false }])(
    "a missing or malformed flag means not sensitive: %j", async (safety) => {
      profile(safety);
      expect((await load(["tasks"]))?.profile?.healthSensitive ?? false).toBe(false);
    });
  it("a failed profile read is treated as sensitive for that reply", async () => {
    vi.mocked(getUserProfile).mockRejectedValue(new Error("down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await load(["tasks"]))?.profile).toEqual({ healthSensitive: true });
    warn.mockRestore();
  });
  it("never passes on a condition name, even if one were in the document", async () => {
    vi.mocked(getUserProfile).mockResolvedValue({ safety: { healthSensitivityMode: true, condition: "diabetes" }, healthConditions: ["diabetes"] } as any);
    expect(JSON.stringify(await load(["profile", "tasks"]))).not.toContain("diabetes");
  });
});
