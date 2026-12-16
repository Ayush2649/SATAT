import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildOrbitContext } from "@/lib/orbit/contextEngine";
import * as serverContext from "@/lib/orbit/serverContext";
import * as domainUser from "@/lib/domain/user";
import * as nextAuth from "next-auth";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/orbit/serverContext", () => ({
  getAllTasks: vi.fn(), getAllMeals: vi.fn(), getWorkoutSessions: vi.fn(), getAllHabits: vi.fn(),
  getBodyWeightEntries: vi.fn(), getHealthActivity: vi.fn(),
}));
vi.mock("@/lib/domain/user", () => ({ getUserProfile: vi.fn(), getUserMacroGoals: vi.fn(), getUserPreferences: vi.fn() }));

describe("Orbit loads its data without waiting for preferences first", () => {
  let releasePrefs!: (v: unknown) => void;
  beforeEach(() => {
    vi.clearAllMocks();
    (nextAuth.getServerSession as any).mockResolvedValue({ user: { id: "u1", email: "u1@example.com" } });
    (domainUser.getUserProfile as any).mockResolvedValue({ id: "u1" });
    (domainUser.getUserMacroGoals as any).mockResolvedValue(null);
    (domainUser.getUserPreferences as any).mockImplementation(() => new Promise((r) => { releasePrefs = r; }));
    for (const fn of ["getAllTasks", "getAllMeals", "getWorkoutSessions", "getAllHabits", "getBodyWeightEntries", "getHealthActivity"]) {
      (serverContext as any)[fn].mockResolvedValue([]);
    }
  });
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

  it("starts every needed list while preferences are still loading", async () => {
    const pending = buildOrbitContext({ domains: ["meals", "workouts", "tasks", "habits", "profile"] as any, temporalScope: "today" as any });
    await settle();
    expect(serverContext.getAllMeals).toHaveBeenCalledTimes(1);
    expect(serverContext.getWorkoutSessions).toHaveBeenCalledTimes(1);
    expect(serverContext.getAllTasks).toHaveBeenCalledTimes(1);
    expect(serverContext.getAllHabits).toHaveBeenCalledTimes(1);
    releasePrefs({ timezone: "Asia/Kolkata" });
    const ctx = await pending;
    expect(ctx?.preferences).toEqual({ timezone: "Asia/Kolkata" });
  });

  it("does not load lists the message does not need, and reads preferences once", async () => {
    const pending = buildOrbitContext({ domains: ["tasks", "preferences"] as any, temporalScope: "today" as any });
    await settle();
    releasePrefs({ timezone: "Europe/London" });
    const ctx = await pending;
    expect(serverContext.getAllMeals).not.toHaveBeenCalled();
    expect(serverContext.getWorkoutSessions).not.toHaveBeenCalled();
    expect(domainUser.getUserPreferences).toHaveBeenCalledTimes(1);
    expect(ctx?.preferences).toEqual({ timezone: "Europe/London" });
  });

  it("a list that fails while preferences load does not crash the request", async () => {
    (serverContext.getAllMeals as any).mockRejectedValue(new Error("firestore down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pending = buildOrbitContext({ domains: ["meals", "tasks"] as any, temporalScope: "today" as any });
    await settle();
    releasePrefs(null);
    const ctx = await pending;
    expect((ctx as any).meals).toEqual({ all: [], today: [], recent: [] });
    expect((ctx as any).tasks).toBeDefined();
    warn.mockRestore();
  });
});
