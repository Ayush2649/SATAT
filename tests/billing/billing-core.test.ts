import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import {
  isProAt, trialAvailable, proStatus, extendedUntil, startTrial, grantPass,
  verifyPaymentSignature, verifyWebhookSignature, paidOrderFromWebhook, refundPass, refundedPaymentFromWebhook, paymentState, type PaymentRecord,
} from "@/lib/billing/core";
import { PASSES, TRIAL_DAYS, isPassId, formatUntil } from "@/lib/billing/passes";
import { PRO_MONTHLY_INR, PRO_YEARLY_INR } from "@/lib/pricing";
import { razorpayConfig } from "@/lib/billing/store";
import { vi } from "vitest";
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: {} }));

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 16, 4, 30);
const read = (p: string) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const order = (over: Partial<PaymentRecord> = {}): PaymentRecord =>
  ({ userId: "u1", passId: "pro", amountPaise: 5900, days: 30, status: "created", createdAt: NOW, ...over });

describe("passes", () => {
  it("cost exactly what the pricing page says, in paise", () => {
    expect(PASSES.pro).toMatchObject({ days: 30, amountPaise: PRO_MONTHLY_INR * 100 });
    expect(PASSES["pro-yearly"]).toMatchObject({ days: 365, amountPaise: PRO_YEARLY_INR * 100 });
    expect(TRIAL_DAYS).toBe(7);
  });
  it("only the two passes can be bought", () => {
    expect(isPassId("pro")).toBe(true);
    expect(isPassId("pro-yearly")).toBe(true);
    for (const v of ["free", "", "toString", "__proto__", null, undefined, 5, {}]) expect(isPassId(v), String(v)).toBe(false);
  });
  it("shows dates in India time", () => {
    // 15 Jan 2027, 20:00 UTC is already the 16th in India
    expect(formatUntil(Date.UTC(2027, 0, 15, 20, 0))).toBe("16 January 2027");
  });
});

describe("who is Pro", () => {
  it("a new account is Free with a trial available", () => {
    expect(proStatus(undefined, NOW)).toEqual({ plan: "free", proUntil: null, onTrial: false, trialAvailable: true });
  });
  it("Pro lasts until the moment it ends, not after", () => {
    expect(isProAt({ proUntil: NOW + 1 }, NOW)).toBe(true);
    expect(isProAt({ proUntil: NOW }, NOW)).toBe(false);
    expect(isProAt({ proUntil: NOW - DAY }, NOW)).toBe(false);
  });
  it("ignores a damaged record", () => {
    for (const proUntil of [Number.NaN, Infinity, "2099" as unknown as number, null as unknown as number]) expect(isProAt({ proUntil }, NOW)).toBe(false);
  });
});

describe("free trial", () => {
  it("gives 7 days once", () => {
    const t = startTrial(undefined, NOW)!;
    expect(t).toMatchObject({ proUntil: NOW + 7 * DAY, trialUsed: true });
    expect(proStatus(t, NOW + DAY)).toMatchObject({ plan: "pro", onTrial: true, trialAvailable: false });
    expect(startTrial(t, NOW + DAY)).toBeNull();
    expect(startTrial(t, NOW + 30 * DAY)).toBeNull();
  });
  it("is not offered after a purchase", () => {
    expect(trialAvailable({ paidOnce: true })).toBe(false);
    expect(startTrial({ paidOnce: true, proUntil: NOW - DAY }, NOW)).toBeNull();
  });
  it("back to Free when it ends", () => {
    expect(proStatus(startTrial(undefined, NOW), NOW + 7 * DAY)).toMatchObject({ plan: "free", proUntil: null, trialAvailable: false });
  });
});

describe("buying a pass", () => {
  it("gives 30 days from now for a Free account", () => {
    const g = grantPass(undefined, order(), "pay_1", "checkout", NOW)!;
    expect(g.billing).toMatchObject({ proUntil: NOW + 30 * DAY, paidOnce: true, trialUsed: true });
    expect(g.payment).toMatchObject({ status: "paid", paymentId: "pay_1", via: "checkout", paidAt: NOW });
    expect(proStatus(g.billing, NOW)).toMatchObject({ plan: "pro", onTrial: false });
  });
  it("adds to time that is left, including an unfinished trial", () => {
    const trial = startTrial(undefined, NOW)!;
    const g = grantPass(trial, order({ passId: "pro-yearly", days: 365, amountPaise: 59000 }), "pay_2", "checkout", NOW + DAY)!;
    expect(g.billing.proUntil).toBe(NOW + 7 * DAY + 365 * DAY);
  });
  it("starts from now when the old pass has already ended", () => {
    expect(extendedUntil({ proUntil: NOW - 90 * DAY }, 30, NOW)).toBe(NOW + 30 * DAY);
  });
  it("is applied once, however many times it is reported", () => {
    const first = grantPass(undefined, order(), "pay_1", "checkout", NOW)!;
    expect(grantPass(first.billing, first.payment, "pay_1", "webhook", NOW + 5000)).toBeNull();
  });
  it("uses the pass's own length, not a number stored on the order", () => {
    const g = grantPass(undefined, order({ days: 9999 }), "pay_1", "checkout", NOW)!;
    expect(g.billing.proUntil).toBe(NOW + 30 * DAY);
  });
});

describe("proof that a payment is real", () => {
  const secret = "test_secret";
  const sign = (s: string, k = secret) => createHmac("sha256", k).update(s).digest("hex");
  it("accepts Razorpay's signature for this order and payment", () => {
    expect(verifyPaymentSignature("order_A", "pay_B", sign("order_A|pay_B"), secret)).toBe(true);
  });
  it("rejects a forged, swapped or malformed signature", () => {
    expect(verifyPaymentSignature("order_A", "pay_B", sign("order_A|pay_B", "other"), secret)).toBe(false);
    expect(verifyPaymentSignature("order_X", "pay_B", sign("order_A|pay_B"), secret)).toBe(false);
    expect(verifyPaymentSignature("order_A", "pay_B", "", secret)).toBe(false);
    expect(verifyPaymentSignature("order_A", "pay_B", "zz".repeat(32), secret)).toBe(false);
    expect(verifyPaymentSignature("order_A", "pay_B", "abc", secret)).toBe(false);
    expect(verifyPaymentSignature("order_A", "pay_B", sign("order_A|pay_B"), "")).toBe(false);
  });
  it("checks the webhook against the raw body", () => {
    const raw = '{"event":"payment.captured"}';
    expect(verifyWebhookSignature(raw, sign(raw), secret)).toBe(true);
    expect(verifyWebhookSignature(raw + " ", sign(raw), secret)).toBe(false);
    expect(verifyWebhookSignature(raw, null, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, sign(raw), "")).toBe(false);
  });
});

describe("webhook events", () => {
  const captured = { event: "payment.captured", payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 5900 } } } };
  it("reads a captured payment", () => {
    expect(paidOrderFromWebhook(captured)).toEqual({ orderId: "order_1", paymentId: "pay_1", amountPaise: 5900 });
  });
  it("reads order.paid", () => {
    const e = { event: "order.paid", payload: { order: { entity: { id: "order_2" } }, payment: { entity: { id: "pay_2", order_id: "order_2", amount: 59000 } } } };
    expect(paidOrderFromWebhook(e)).toEqual({ orderId: "order_2", paymentId: "pay_2", amountPaise: 59000 });
  });
  it("grants nothing for failures, authorisations or junk", () => {
    for (const e of [null, {}, "x", { event: "payment.failed", payload: captured.payload }, { event: "payment.authorized", payload: captured.payload },
      { event: "payment.captured" }, { event: "payment.captured", payload: { payment: { entity: { id: "pay_1" } } } }]) {
      expect(paidOrderFromWebhook(e), JSON.stringify(e)).toBeNull();
    }
  });
});

describe("refunds", () => {
  const buy = (billing: Parameters<typeof grantPass>[0], id: string, at: number) => grantPass(billing, order({ createdAt: at }), id, "webhook", at)!;
  it("gives back only what is left of the refunded pass", () => {
    const a = buy(undefined, "pay_a", NOW);
    const r = refundPass(a.billing, a.payment, "pay_a", NOW + 10 * DAY)!;
    expect(r.billing!.proUntil).toBe(NOW + 10 * DAY);
    expect(isProAt(r.billing, NOW + 10 * DAY)).toBe(false);
    expect(r.payment.status).toBe("refunded");
    expect(refundPass(r.billing, r.payment, "pay_a", NOW + 11 * DAY)).toBeNull();
  });
  it("never touches a newer pass when an old, used-up one is refunded", () => {
    const a = buy(undefined, "pay_a", NOW);
    const b = buy(a.billing, "pay_b", NOW + 60 * DAY);
    const r = refundPass(b.billing, a.payment, "pay_a", NOW + 61 * DAY)!;
    expect(r.billing).toBeNull();
    expect(r.payment.status).toBe("refunded");
  });
  it("with two passes in a row, refunding the first leaves the second its full 30 days", () => {
    const a = buy(undefined, "pay_a", NOW);
    const b = buy(a.billing, "pay_b", NOW + DAY);
    expect(refundPass(b.billing, a.payment, "pay_a", NOW + 5 * DAY)!.billing!.proUntil).toBe(NOW + 35 * DAY);
  });
  it("works for payments made before the dates were stored", () => {
    const { coversFrom: _f, coversUntil: _u, ...old } = buy(undefined, "pay_a", NOW).payment;
    expect(refundPass({ proUntil: NOW + 30 * DAY, paidOnce: true }, old, "pay_a", NOW + 3 * DAY)!.billing!.proUntil).toBe(NOW + 3 * DAY);
  });
  it("only a finished, full refund counts", () => {
    const e = (event: string, p: object) => ({ event, payload: { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 5900, ...p } } } });
    expect(refundedPaymentFromWebhook(e("refund.processed", { refund_status: "full" }))).toEqual({ orderId: "order_1", paymentId: "pay_1" });
    expect(refundedPaymentFromWebhook(e("refund.processed", { amount_refunded: 5900 }))).not.toBeNull();
    for (const bad of [e("refund.processed", { refund_status: "partial", amount_refunded: 100 }), e("refund.created", { refund_status: "full" }), e("refund.processed", { refund_status: "full", order_id: null }), e("refund.processed", {}), null, {}]) {
      expect(refundedPaymentFromWebhook(bad), JSON.stringify(bad)).toBeNull();
    }
  });
  it("money counts as collected only when Razorpay says so for this exact payment", () => {
    const want = { orderId: "order_1", paymentId: "pay_1", amountPaise: 5900 };
    const p = { id: "pay_1", order_id: "order_1", amount: 5900 };
    expect(paymentState({ ...p, status: "captured" }, want)).toBe("captured");
    expect(paymentState({ ...p, status: "authorized" }, want)).toBe("pending");
    for (const bad of [{ ...p, status: "failed" }, { ...p, status: "refunded" }, { ...p, status: "captured", id: "pay_2" }, { ...p, status: "captured", amount: 1 }, p, null]) {
      expect(paymentState(bad, want), JSON.stringify(bad)).toBe("refused");
    }
  });
});

describe("set-up and safety", () => {
  it("payments stay off until both keys are set", () => {
    expect(razorpayConfig({})).toBeNull();
    expect(razorpayConfig({ RAZORPAY_KEY_ID: "rzp_test_x" })).toBeNull();
    expect(razorpayConfig({ RAZORPAY_KEY_ID: " ", RAZORPAY_KEY_SECRET: "s" })).toBeNull();
    expect(razorpayConfig({ RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "s" })).toEqual({ keyId: "rzp_test_x", keySecret: "s", webhookSecret: null });
  });
  it("the secret key never reaches the browser", () => {
    for (const f of ["lib/billing/checkout.ts", "components/pricing/PlanActions.tsx", "lib/billing/passes.ts"]) {
      const src = read(f);
      expect(src, f).not.toContain("KEY_SECRET");
      expect(src, f).not.toContain("billing/core");
      expect(src, f).not.toContain("billing/store");
    }
    expect(read("app/api/billing/order/route.ts")).not.toContain("keySecret");
  });
  it("the price is set by the server and nothing about the person goes to Razorpay", () => {
    const store = read("lib/billing/store.ts");
    expect(store).toContain("amount: pass.amountPaise");
    expect(store).toContain("notes: { pass: passId }");
    expect(store).not.toMatch(/email|prefill/i);
    expect(read("lib/billing/checkout.ts")).not.toMatch(/prefill|email/i);
    expect(read("app/api/billing/order/route.ts")).not.toContain("body.amount");
  });
  it("a payment can only be confirmed by the account that started it", () => {
    const verify = read("app/api/billing/verify/route.ts");
    expect(verify).toContain("payment.userId !== userId");
    expect(verify.indexOf("verifyPaymentSignature(")).toBeLessThan(verify.indexOf("markPaid("));
  });
  it("the webhook checks the signature before reading the body", () => {
    const hook = read("app/api/billing/webhook/route.ts");
    expect(hook.indexOf("verifyWebhookSignature(raw")).toBeLessThan(hook.indexOf("JSON.parse(raw)"));
    expect(hook).toContain("paid.amountPaise !== payment.amountPaise");
  });
  it("the browser can never read or write plan or payment records", () => {
    const rules = read("firestore.rules");
    expect(rules).toMatch(/match \/billing\/\{userId\} \{\n\s+allow read, write: if false;/);
    expect(rules).toMatch(/match \/payments\/\{orderId\} \{\n\s+allow read, write: if false;/);
  });
  it("AI limits use the stored plan, and the trial stays off until payments are open", () => {
    expect(read("lib/ai/usageLimit.ts")).toContain("const plan = await resolvePlan(session, now);");
    expect(read("app/api/billing/trial/route.ts")).toContain("if (!razorpayConfig())");
  });
});
