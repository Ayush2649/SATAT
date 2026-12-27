/**
 * Attacks on payments and on other people's data, run through the real routes
 * against a real (local) Firestore. Needs the emulator on 127.0.0.1:8088, otherwise skipped.
 * The demo- project, emulator host and made-up keys are set before anything loads, so this can
 * never reach real data or Razorpay.
 */
import { createHmac } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const who = vi.hoisted(() => {
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8088";
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-satat-attacks";
  process.env.GCLOUD_PROJECT = "demo-satat-attacks";
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
  process.env.NEXTAUTH_SECRET = "made-up-auth-secret";
  process.env.RAZORPAY_KEY_ID = "rzp_fake_for_tests";
  process.env.RAZORPAY_KEY_SECRET = "made-up-key-secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "made-up-webhook-secret";
  return { id: null as string | null };
});
vi.mock("next-auth", () => ({ getServerSession: async () => (who.id ? { user: { id: who.id } } : null) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

import admin, { adminDb } from "@/lib/firebaseAdmin";
import { POST as webhook } from "@/app/api/billing/webhook/route";
import { POST as verify } from "@/app/api/billing/verify/route";
import { POST as startOrder } from "@/app/api/billing/order/route";
import { POST as trial } from "@/app/api/billing/trial/route";
import { GET as exportData } from "@/app/api/account/export/route";
import { POST as deleteAccount } from "@/app/api/account/delete/route";
import { GET as mealHistory } from "@/app/api/meals/history/route";
import { POST as ingest } from "@/app/api/health/ingest/route";
import { complete_task_entry, delete_diet_entry, delete_task_entry, modify_diet_entry } from "@/lib/orbit/mutationEngine";

const hmac = (text: string, secret: string) => createHmac("sha256", secret).update(text).digest("hex");
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

let up = false, n = 0;
let alice = "", mallory = "", order = "", pay = "";

const event = (over: Record<string, unknown> = {}, name = "payment.captured") =>
  JSON.stringify({ event: name, payload: { payment: { entity: { id: pay, order_id: order, amount: 5900, ...over } } } });
const sendWebhook = (raw: string, signature?: string) =>
  webhook(post("/api/billing/webhook", raw, signature === undefined ? {} : { "x-razorpay-signature": signature }));
const proUntil = async (user: string) => (await adminDb.collection("billing").doc(user).get()).data()?.proUntil as number | undefined;

describe("attacks", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    up = await fetch("http://127.0.0.1:8088/", { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
    if (!up && process.env.REQUIRE_FIRESTORE_EMULATOR === "1") throw new Error("Firestore emulator is not running on 127.0.0.1:8088");
  });
  beforeEach(async (ctx) => {
    if (!up) return ctx.skip();
    const tag = `${Date.now()}${++n}`;
    alice = `alice-${tag}`; mallory = `mallory-${tag}`; order = `order_${tag}`; pay = `pay_${tag}`;
    who.id = null;
    await adminDb.collection("payments").doc(order).set({ userId: alice, passId: "pro", amountPaise: 5900, days: 30, status: "created", createdAt: 1 });
  });

  describe("faking a Razorpay webhook", () => {
    it("is refused with no, empty, junk or guessed signatures", async () => {
      const raw = event();
      const bad = [undefined, "", "0".repeat(64), "not-hex", hmac(raw, "a-guess"), hmac(raw, "rzp_fake_for_tests"), hmac(raw, "made-up-key-secret"), hmac(raw, "")];
      for (const signature of bad) expect((await sendWebhook(raw, signature)).status).toBe(400);
      expect(await proUntil(alice)).toBeUndefined();
    });
    it("is refused when a genuine message is edited, even by one space", async () => {
      const genuine = hmac(event(), "made-up-webhook-secret");
      expect((await sendWebhook(event({ order_id: "order_other" }), genuine)).status).toBe(400);
      expect((await sendWebhook(event() + " ", genuine)).status).toBe(400);
      expect(await proUntil(alice)).toBeUndefined();
    });
    it("grants nothing for an unknown order, a wrong amount or an unpaid event, even when signed", async () => {
      for (const raw of [event({ order_id: "order_made_up" }), event({ amount: 100 }), event({}, "payment.authorized"), event({}, "payment.failed")]) {
        expect(await (await sendWebhook(raw, hmac(raw, "made-up-webhook-secret"))).json()).toMatchObject({ ignored: true });
      }
      expect(await proUntil(alice)).toBeUndefined();
    });
    it("a real one works once: replaying it many times at once adds no extra days", async () => {
      const raw = event(), signature = hmac(raw, "made-up-webhook-secret");
      expect(await (await sendWebhook(raw, signature)).json()).toMatchObject({ result: "granted" });
      const first = await proUntil(alice);
      expect(first).toBeGreaterThan(Date.now());
      await Promise.all(Array.from({ length: 6 }, () => sendWebhook(raw, signature)));
      expect(await proUntil(alice)).toBe(first);
    });
  });

  describe("faking a finished checkout", () => {
    const body = (signature: string) => ({ razorpay_order_id: order, razorpay_payment_id: pay, razorpay_signature: signature });
    it("needs sign-in and Razorpay's own signature", async () => {
      expect((await verify(post("/api/billing/verify", body(hmac(`${order}|${pay}`, "made-up-key-secret"))))).status).toBe(401);
      who.id = alice;
      for (const s of ["", "0".repeat(64), hmac(`${order}|${pay}`, "a-guess"), hmac(`${order}|${pay}`, "made-up-webhook-secret")]) {
        expect((await verify(post("/api/billing/verify", body(s)))).status).toBe(400);
      }
      expect(await proUntil(alice)).toBeUndefined();
    });
    it("someone else's genuine payment can't be claimed", async () => {
      who.id = mallory;
      expect((await verify(post("/api/billing/verify", body(hmac(`${order}|${pay}`, "made-up-key-secret"))))).status).toBe(403);
      expect(await proUntil(mallory)).toBeUndefined();
    });
    it("the browser can't choose the price", async () => {
      who.id = mallory;
      const sent: any[] = [];
      const real = globalThis.fetch;
      globalThis.fetch = (async (_url: any, init: any) => { sent.push(JSON.parse(init.body)); return Response.json({ id: `order_x${n}`, amount: JSON.parse(init.body).amount }); }) as any;
      try {
        await startOrder(post("/api/billing/order", { passId: "pro-yearly", amount: 1, amountPaise: 1, days: 9999, userId: alice }));
      } finally { globalThis.fetch = real; }
      expect(sent[0].amount).toBe(59000);
      expect((await adminDb.collection("payments").doc(`order_x${n}`).get()).data()).toMatchObject({ userId: mallory, days: 365, status: "created" });
    });
    it("the free trial can't be started twice, even with many taps at once", async () => {
      who.id = mallory;
      const results = await Promise.all(Array.from({ length: 5 }, () => trial()));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    });
    it("deleting the account and coming back gives no second trial", async () => {
      // The emulator has no sign-in records, so only that last step is stood in for.
      vi.spyOn(admin.auth(), "deleteUser").mockResolvedValue(undefined);
      who.id = mallory;
      expect((await trial()).status).toBe(200);
      for (let round = 0; round < 2; round++) {
        expect((await deleteAccount(post("/api/account/delete", { confirm: "DELETE" }))).status).toBe(200);
        expect(await proUntil(mallory)).toBeUndefined();
        expect((await trial()).status).toBe(409);
      }
    });
  });

  describe("refunds", () => {
    const paidPass = async () => { const raw = event(); await sendWebhook(raw, hmac(raw, "made-up-webhook-secret")); };
    const refund = (payment: Record<string, unknown> = {}, amount = 5900, name = "refund.processed") => {
      const raw = JSON.stringify({ event: name, payload: {
        refund: { entity: { id: `rfnd_${n}`, payment_id: pay, amount, status: "processed" } },
        payment: { entity: { id: pay, order_id: order, amount: 5900, amount_refunded: amount, refund_status: amount >= 5900 ? "full" : "partial", captured: true, status: "captured", ...payment } },
      } });
      return sendWebhook(raw, hmac(raw, "made-up-webhook-secret"));
    };
    const isPro = async () => ((await proUntil(alice)) ?? 0) > Date.now();

    it("a full refund takes Pro away, once", async () => {
      await paidPass();
      expect(await isPro()).toBe(true);
      expect(await (await refund()).json()).toMatchObject({ result: "removed" });
      expect(await isPro()).toBe(false);
      const after = await proUntil(alice);
      await refund();
      expect(await proUntil(alice)).toBe(after);
      expect((await adminDb.collection("payments").doc(order).get()).data()).toMatchObject({ status: "refunded" });
    });
    it("keeps other time the person paid for", async () => {
      const until = Date.now() + 10 * 86_400_000;
      await adminDb.collection("billing").doc(alice).set({ proUntil: until, paidOnce: true });
      await paidPass();
      await refund();
      expect(Math.abs((await proUntil(alice))! - until)).toBeLessThan(5_000);
    });
    it("a part refund, a refund that failed, or another payment's refund changes nothing", async () => {
      await paidPass();
      await refund({}, 1000);
      await refund({}, 5900, "refund.failed");
      await refund({ id: "pay_first_try" });
      expect(await isPro()).toBe(true);
    });
    it("a late copy of the payment message can't bring Pro back", async () => {
      await refund(); // arrives before the payment message
      await paidPass();
      expect(await isPro()).toBe(false);
      pay = `${pay}_retry`; // a second, successful try on the same order still counts
      await paidPass();
      expect(await isPro()).toBe(true);
    });
    it("a forged refund can't cancel someone's Pro", async () => {
      await paidPass();
      const raw = JSON.stringify({ event: "refund.processed", payload: { payment: { entity: { id: pay, order_id: order, amount: 5900, refund_status: "full" } } } });
      expect((await sendWebhook(raw, "0".repeat(64))).status).toBe(400);
      expect(await isPro()).toBe(true);
    });
  });

  describe("Pro starts only when the money is collected", () => {
    const confirm = async (answers: (Record<string, unknown> | Error)[]) => {
      who.id = alice;
      let calls = 0;
      const real = globalThis.fetch;
      globalThis.fetch = (async () => {
        const a = answers[Math.min(calls++, answers.length - 1)];
        if (a instanceof Error) throw a;
        return Response.json({ id: pay, order_id: order, amount: 5900, ...a });
      }) as any;
      try {
        const res = await verify(post("/api/billing/verify", { razorpay_order_id: order, razorpay_payment_id: pay, razorpay_signature: hmac(`${order}|${pay}`, "made-up-key-secret") }));
        return { status: res.status, body: await res.json(), calls };
      } finally { globalThis.fetch = real; }
    };
    it("collected: Pro is on at once", async () => {
      expect(await confirm([{ status: "captured" }])).toMatchObject({ status: 200, body: { ok: true, plan: "pro" } });
    });
    it("collected a moment later: waits, then turns on", async () => {
      expect(await confirm([{ status: "authorized" }, { status: "captured" }])).toMatchObject({ status: 200, calls: 2 });
    });
    it("only authorised, or Razorpay can't be reached: says it's pending and gives nothing yet", async () => {
      for (const a of [{ status: "authorized" }, new Error("network")]) {
        expect(await confirm([a])).toMatchObject({ status: 202, body: { pending: true } });
      }
      expect(await proUntil(alice)).toBeUndefined();
      const raw = event(); // Razorpay's own message then switches it on
      await sendWebhook(raw, hmac(raw, "made-up-webhook-secret"));
      expect(await proUntil(alice)).toBeGreaterThan(Date.now());
    });
    it("failed, refunded, or for another order or amount: refused", async () => {
      for (const a of [{ status: "failed" }, { status: "refunded" }, { status: "captured", order_id: "order_other" }, { status: "captured", amount: 100 }]) {
        expect((await confirm([a])).status).toBe(400);
      }
      expect(await proUntil(alice)).toBeUndefined();
    });
  });

  describe("reaching another person's data", () => {
    const add = async (name: string, data: Record<string, unknown>) => (await adminDb.collection(name).add({ userId: alice, ...data })).id;
    it("signed out, every data route says no", async () => {
      const get = new NextRequest(`http://localhost/api/meals/history?userId=${alice}`);
      expect((await mealHistory(get)).status).toBe(401);
      expect((await exportData(get)).status).toBe(401);
      expect((await deleteAccount(post("/api/account/delete", { confirm: "DELETE", userId: alice }))).status).toBe(401);
    });
    it("asking for someone else's id returns only your own data", async () => {
      await add("meals", { name: "Alice's private lunch", date: "2026-12-24" });
      who.id = mallory;
      const get = new NextRequest(`http://localhost/api/meals/history?userId=${alice}`);
      expect((await (await mealHistory(get)).json()).meals).toEqual([]);
      const saved = await (await exportData(get)).text();
      expect(saved).not.toContain("Alice's private lunch");
      expect(saved).not.toContain(alice);
    });
    it("Orbit can't edit, finish or delete someone else's records by id", async () => {
      const meal = await add("meals", { name: "Lunch", date: "2026-12-24", macros: { calories: 500 } });
      const task = await add("tasks", { title: "Private", status: "pending" });
      for (const attack of [
        () => modify_diet_entry({ userId: mallory, entryId: meal, updates: { name: "Hacked" } } as any),
        () => delete_diet_entry({ userId: mallory, entryId: meal } as any),
        () => complete_task_entry({ userId: mallory, taskId: task } as any),
        () => delete_task_entry({ userId: mallory, taskId: task } as any),
      ]) await expect(attack()).rejects.toThrow();
      expect((await adminDb.collection("meals").doc(meal).get()).data()).toMatchObject({ name: "Lunch" });
      expect((await adminDb.collection("tasks").doc(task).get()).data()).toMatchObject({ status: "pending" });
    });
    it("a guessed watch link saves nothing, and a real one can't write to another account", async () => {
      expect((await ingest(post("/api/health/ingest?token=guess", { steps: 5000 }))).status).toBe(401);
      await adminDb.collection("healthTokens").doc(`tok${n}`).set({ userId: mallory, createdAt: 1 });
      await ingest(post(`/api/health/ingest?token=tok${n}`, { userId: alice, steps: 5000, workouts: [{ userId: alice, type: "run", durationMin: 5 }] }));
      expect((await adminDb.collection("workouts").where("userId", "==", alice).get()).size).toBe(0);
      expect((await adminDb.collection("workouts").where("userId", "==", mallory).get()).size).toBe(1);
    });
  });
});
