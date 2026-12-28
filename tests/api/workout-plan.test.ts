import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({ profile: null as any, templates: [] as any[], sets: [] as any[], deletes: [] as string[], commit: vi.fn(), where: vi.fn() }));
vi.mock("@/lib/firebaseAdmin", () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => ({ path: `${name}/${id}`, get: async () => ({ exists: !!db.profile, data: () => db.profile }) }),
      where: (...args: any[]) => {
        db.where(...args);
        return { get: async () => ({ docs: db.templates.map((t) => ({ id: t.id, ref: { path: `workoutTemplates/${t.id}` }, data: () => t })) }) };
      },
    }),
    batch: () => ({
      set: (ref: any, data: any, opts?: any) => db.sets.push({ path: ref.path, data, opts }),
      delete: (ref: any) => db.deletes.push(ref.path),
      commit: db.commit,
    }),
  },
}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

import { getServerSession } from "next-auth";
import { POST } from "@/app/api/workouts/plan/route";
import { getUserKey } from "@/lib/auth/userKey";
import { resetRateLimit } from "@/lib/onboarding/rateLimit";

const session = { user: { id: "u1", email: "a@example.com" } } as any;
const uid = getUserKey(session)!;
const good = { workoutFocus: "lower", workoutDaysPerWeek: 4, availableTrainingTimeMinutes: "45-60", equipmentAccess: "commercial_gym", trainingExperience: "beginner" };
const send = (body: unknown) => POST(new NextRequest("http://localhost/api/workouts/plan", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  resetRateLimit?.();
  vi.mocked(getServerSession).mockResolvedValue(session);
  db.sets = []; db.deletes = []; db.where.mockClear(); db.commit.mockReset().mockResolvedValue(undefined);
  db.profile = {
    baseline: { focusGoal: "fat_loss", biologicalSex: "female", age: 30, weightKg: 60, heightCm: 165 },
    safety: { healthSensitivityMode: false },
    workoutPlanAssignment: { planName: "3-Day Calisthenics Essentials", templateIds: [`tpl_onboarding_${uid}_bw_a`], daysPerWeek: 3 },
  };
  db.templates = [
    { id: `tpl_onboarding_${uid}_bw_a`, userId: uid, name: "Calisthenics Essentials A", source: "onboarding", exercises: [] },
    { id: "mine", userId: uid, name: "My leg day", isPreset: false, exercises: [] },
  ];
});

describe("changing the workout plan", () => {
  it("saves the choices, writes the new plan and removes only the old plan's workouts", async () => {
    const res = await send(good);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(db.where).toHaveBeenCalledWith("userId", "==", uid);
    expect(db.deletes).toEqual([`workoutTemplates/tpl_onboarding_${uid}_bw_a`]);
    const profile = db.sets.find((s) => s.path === `userProfiles/${uid}`)!;
    expect(profile.opts).toEqual({ merge: true });
    expect(profile.data.baseline).toEqual(good);
    expect(profile.data.workoutPlanAssignment.daysPerWeek).toBe(4);
    const written = db.sets.filter((s) => s.path.startsWith("workoutTemplates/"));
    expect(written.map((s) => s.data.id).sort()).toEqual(Array.from(new Set(profile.data.workoutPlanAssignment.templateIds)).sort());
    expect(written.every((s) => s.data.userId === uid && s.data.planVersion === 2)).toBe(true);
    expect(json.templates).toHaveLength(written.length);
    expect(JSON.stringify(db.sets)).not.toContain("undefined");
  });

  it("needs a sign-in and valid choices, and takes no user id from the caller", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    expect((await send(good)).status).toBe(401);
    for (const bad of [{ ...good, workoutDaysPerWeek: 7 }, { ...good, workoutFocus: "arms" }, { ...good, userId: "other" }, null]) {
      expect((await send(bad)).status).toBe(400);
    }
    expect(db.commit).not.toHaveBeenCalled();
  });

  it("never brings a plan back for someone whose setup left it out", async () => {
    db.profile.workoutPlanAssignment = null;
    expect((await send(good)).status).toBe(409);
    db.profile.workoutPlanAssignment = { planName: "x", templateIds: [], daysPerWeek: 3 };
    db.profile.safety.healthSensitivityMode = true;
    expect((await send(good)).status).toBe(409);
    expect(db.commit).not.toHaveBeenCalled();
  });

  it("says so when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.commit.mockRejectedValue(new Error("down"));
    expect((await send(good)).status).toBe(500);
  });
});
