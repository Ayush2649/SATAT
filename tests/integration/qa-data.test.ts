/**
 * The data findings from the 2026-12-22 QA report, against a real (local) Firestore.
 * Needs the emulator on 127.0.0.1:8088, otherwise skipped, like tests/security.
 * The demo- project name and emulator host are set before Firebase loads, so this can never reach real data.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const who = vi.hoisted(() => {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8088";
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-satat-qa";
  process.env.GCLOUD_PROJECT = "demo-satat-qa";
  process.env.NEXTAUTH_SECRET = "made-up-auth-secret";
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
  return { id: "user-a" };
});
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: who.id } }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/auth/userKey", () => ({ getUserKey: () => who.id }));

import { adminDb } from "@/lib/firebaseAdmin";
import { GET as getWater, POST as postWater } from "@/app/api/health/water/route";
import { POST as ingest } from "@/app/api/health/ingest/route";
import { deleteUserData, exportUserData } from "@/lib/account/userData";
import { log_ritual_entry, update_sprint_entry } from "@/lib/orbit/mutationEngine";

const DAY = "2024-02-29";
let up = false;
let n = 0;

const change = (changeMl: number) =>
  postWater(new NextRequest("http://localhost/api/health/water", { method: "POST", body: JSON.stringify({ date: DAY, changeMl }) }));
const water = async () => (await (await getWater(new NextRequest(`http://localhost/api/health/water?date=${DAY}`))).json()).ml;
const sync = (body: unknown, token = who.id) =>
  ingest(new NextRequest(`http://localhost/api/health/ingest?token=token-${token}`, { method: "POST", body: JSON.stringify(body) }));
const rows = async (name: string, userId = who.id) =>
  (await adminDb.collection(name).where("userId", "==", userId).get()).docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

describe("QA findings on a local Firestore", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    up = await fetch("http://127.0.0.1:8088/", { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
    if (!up && process.env.REQUIRE_FIRESTORE_EMULATOR === "1") throw new Error("Firestore emulator is not running on 127.0.0.1:8088");
  });
  beforeEach(async (ctx) => {
    if (!up) return ctx.skip();
    who.id = `user-${Date.now()}-${++n}`;
    await adminDb.collection("healthTokens").doc(`token-${who.id}`).set({ userId: who.id, createdAt: 1 });
  });

  describe("water", () => {
    it("keeps every glass when several are added at once, on an empty and a filled day", async () => {
      expect((await Promise.all([change(250), change(250)])).map((r) => r.status)).toEqual([200, 200]);
      expect(await water()).toBe(500);
      await Promise.all([change(250), change(250), change(-250), change(250)]);
      expect(await water()).toBe(1000);
      expect(await rows("habits")).toHaveLength(1);
    });
    it("Orbit and the Today card can write the same day at the same time", async () => {
      await Promise.all([
        change(250),
        log_ritual_entry({ userId: who.id, ritualType: "hydration", amountMl: 500, date: DAY }),
        log_ritual_entry({ userId: who.id, ritualType: "journal", reflection: "Good day", date: DAY }),
      ]);
      expect(await water()).toBe(750);
      const saved = await rows("habits");
      expect(saved).toHaveLength(1);
      expect(saved[0].reflection).toBe("Good day");
    });
    it("joins the duplicate records the old code could leave, keeping water and notes", async () => {
      await adminDb.collection("habits").add({ userId: who.id, date: DAY, waterMl: 250, reflection: "", updatedAt: 1 });
      await adminDb.collection("habits").add({ userId: who.id, date: DAY, waterMl: 500, reflection: "Slept well", updatedAt: 2 });
      expect(await water()).toBe(750);
      await change(250);
      const saved = await rows("habits");
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ waterMl: 1000, reflection: "Slept well", date: DAY });
    });
  });

  describe("account", () => {
    it("exports and deletes water, notes and Orbit practice logs, and nobody else's", async () => {
      const me = who.id, other = `${me}-other`;
      for (const id of [me, other]) {
        who.id = id;
        await change(250);
        await update_sprint_entry({ userId: id, problems: ["Two Sum"], date: DAY } as any);
      }
      const { collections } = await exportUserData(adminDb, me);
      expect(collections.habits).toEqual([expect.objectContaining({ waterMl: 250, date: DAY })]);
      expect(collections.sprints).toEqual([expect.objectContaining({ problems: ["Two Sum"] })]);
      await deleteUserData(adminDb, me);
      who.id = me;
      expect(await water()).toBe(0);
      expect(await rows("sprints", me)).toEqual([]);
      expect(await rows("habits", other)).toHaveLength(1);
      expect(await rows("sprints", other)).toHaveLength(1);
    });
  });

  describe("watch sync", () => {
    const walk = { type: "walking", durationMin: 15, externalId: "same-event", date: DAY };
    it("the same workout and weight delivered twice at once is saved once", async () => {
      const body = { date: DAY, bodyWeightKg: 70, workouts: [walk] };
      const res = await Promise.all([sync(body), sync(body), sync(body)]);
      expect(res.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(await rows("workouts")).toHaveLength(1);
      expect(await rows("bodyweight")).toHaveLength(1);
      const counts = await Promise.all(res.map((r) => r.json()));
      expect(counts.map((c) => c.workouts).sort()).toEqual([0, 0, 1]);
      expect(counts.map((c) => c.skipped).sort()).toEqual([0, 1, 1]);
    });
    it("still recognises a workout saved before this change", async () => {
      await adminDb.collection("workouts").add({ userId: who.id, externalId: "same-event", date: DAY });
      expect(await (await sync({ workouts: [walk] })).json()).toMatchObject({ workouts: 0, skipped: 1 });
      expect(await rows("workouts")).toHaveLength(1);
    });
    it("two people can sync workouts that share an id", async () => {
      const a = who.id, b = `${a}-b`;
      await adminDb.collection("healthTokens").doc(`token-${b}`).set({ userId: b });
      await Promise.all([sync({ workouts: [walk] }, a), sync({ workouts: [walk] }, b)]);
      expect(await rows("workouts", a)).toHaveLength(1);
      expect(await rows("workouts", b)).toHaveLength(1);
    });
    it.each([
      null, 5, "text", [], { data: "x" }, { data: { metrics: {} } }, { data: { metrics: [null] } }, { data: { metrics: [{ name: "step_count", data: [null] }] } },
      { data: { workouts: {} } }, { data: { workouts: [null] } }, { workouts: {} }, { workouts: [null] },
      { workouts: [walk, null] }, { workouts: [walk, { type: "running", durationMin: "abc" }] },
    ])("answers 400 and saves nothing for %j", async (body) => {
      const mixed = body && typeof body === "object" && !Array.isArray(body) ? { bodyWeightKg: 70, steps: 4000, ...body } : body;
      const res = await sync(mixed);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toEqual(expect.any(String));
      for (const name of ["workouts", "bodyweight", "healthActivity"]) expect(await rows(name), name).toEqual([]);
    });
    it("a locked phone's empty values are still accepted", async () => {
      expect((await sync({ steps: "", date: "" })).status).toBe(200);
      expect((await sync({ data: { metrics: null, workouts: null } })).status).toBe(200);
      expect((await sync({ data: { metrics: [{ name: "step_count", data: [] }] } })).status).toBe(200);
    });
  });
});
