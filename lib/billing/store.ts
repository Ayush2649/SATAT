/** Billing in Firestore and at Razorpay. Server only. */
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { deletedAccountRef, type DeletedAccountRecord } from "@/lib/account/deletedAccount";
import {
  grantPass, isProAt, paymentState, proStatus, refundPass, startTrial,
  type BillingRecord, type PaymentRecord,
} from "@/lib/billing/core";
import { PASSES, type PassId, type ProStatus } from "@/lib/billing/passes";

export interface RazorpayConfig { keyId: string; keySecret: string; webhookSecret: string | null }

/** Null until the owner sets the keys: payments and the trial stay off, and nothing else changes. */
export function razorpayConfig(env: Record<string, string | undefined> = process.env): RazorpayConfig | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim();
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret, webhookSecret: env.RAZORPAY_WEBHOOK_SECRET?.trim() || null };
}

const basicAuth = (cfg: RazorpayConfig) => `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`;

const billingRef = (userId: string) => adminDb.collection("billing").doc(userId);
const paymentRef = (orderId: string) => adminDb.collection("payments").doc(orderId);

export async function getBilling(userId: string): Promise<BillingRecord | undefined> {
  const snap = await billingRef(userId).get();
  return snap.exists ? (snap.data() as BillingRecord) : undefined;
}

/** "pro" only when a paid pass or trial is running. Any read problem counts as Free. */
export async function billingPlan(userId: string | null | undefined, now = Date.now()): Promise<"free" | "pro"> {
  if (!userId) return "free";
  try {
    return isProAt(await getBilling(userId), now) ? "pro" : "free";
  } catch {
    return "free";
  }
}

/** What billing starts from when an account has no record: the trial stays used if it was deleted and came back. */
function billingBeforeDeletion(snap: DocumentSnapshot): BillingRecord | undefined {
  return snap.exists && (snap.data() as DeletedAccountRecord).trialUsed ? { trialUsed: true } : undefined;
}

export async function getProStatus(userId: string, now = Date.now()): Promise<ProStatus> {
  const billing = await getBilling(userId) ?? billingBeforeDeletion(await deletedAccountRef(adminDb, userId).get());
  return proStatus(billing, now);
}

/** Creates the order at Razorpay and remembers who it is for. Nothing about the person is sent to Razorpay. */
export async function createOrder(cfg: RazorpayConfig, userId: string, passId: PassId, now = Date.now()): Promise<{ orderId: string; amountPaise: number }> {
  const pass = PASSES[passId];
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: basicAuth(cfg) },
    body: JSON.stringify({ amount: pass.amountPaise, currency: "INR", receipt: `satat_${now.toString(36)}`, notes: { pass: passId } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`razorpay order ${res.status}`);
  const order = (await res.json()) as { id?: unknown; amount?: unknown };
  if (typeof order.id !== "string" || !order.id || order.amount !== pass.amountPaise) throw new Error("razorpay order: unexpected reply");
  const record: PaymentRecord = { userId, passId, amountPaise: pass.amountPaise, days: pass.days, status: "created", createdAt: now };
  await paymentRef(order.id).set(record);
  return { orderId: order.id, amountPaise: pass.amountPaise };
}

export async function getPayment(orderId: string): Promise<PaymentRecord | undefined> {
  const snap = await paymentRef(orderId).get();
  return snap.exists ? (snap.data() as PaymentRecord) : undefined;
}

/** Asks Razorpay whether the money was really collected. Any trouble reaching them counts as "pending". */
export async function askPaymentState(cfg: RazorpayConfig, expected: { orderId: string; paymentId: string; amountPaise: number }): Promise<"captured" | "pending" | "refused"> {
  try {
    const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(expected.paymentId)}`, {
      headers: { Authorization: basicAuth(cfg) }, cache: "no-store", signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) throw new Error(`razorpay payment ${res.status}`);
    return paymentState(await res.json(), expected);
  } catch (err) {
    console.error("[billing] couldn't check a payment:", (err as Error)?.message);
    return "pending";
  }
}

export type MarkPaidResult = { result: "granted" | "already"; status: ProStatus } | { result: "unknown" };

/** Applies a verified payment exactly once, however many times checkout and the webhook report it. */
export async function markPaid(orderId: string, paymentId: string, via: "checkout" | "webhook", now = Date.now()): Promise<MarkPaidResult> {
  return adminDb.runTransaction(async tx => {
    const pRef = paymentRef(orderId);
    const pSnap = await tx.get(pRef);
    if (!pSnap.exists) return { result: "unknown" as const };
    const payment = pSnap.data() as PaymentRecord;
    const bRef = billingRef(payment.userId);
    const bSnap = await tx.get(bRef);
    const billing = bSnap.exists ? (bSnap.data() as BillingRecord) : undefined;
    const granted = grantPass(billing, payment, paymentId, via, now);
    if (!granted) return { result: "already" as const, status: proStatus(billing, now) };
    tx.set(pRef, granted.payment);
    tx.set(bRef, granted.billing);
    return { result: "granted" as const, status: proStatus(granted.billing, now) };
  });
}

/** Takes Pro back after a full refund, exactly once, however many times Razorpay reports it. */
export async function markRefunded(orderId: string, paymentId: string, now = Date.now()): Promise<"removed" | "noted" | "already" | "unknown"> {
  return adminDb.runTransaction(async tx => {
    const pRef = paymentRef(orderId);
    const pSnap = await tx.get(pRef);
    if (!pSnap.exists) return "unknown" as const;
    const payment = pSnap.data() as PaymentRecord;
    const bRef = billingRef(payment.userId);
    const bSnap = await tx.get(bRef);
    const next = refundPass(bSnap.exists ? (bSnap.data() as BillingRecord) : undefined, payment, paymentId, now);
    if (!next) return "already" as const;
    tx.set(pRef, next.payment);
    if (!next.billing || !bSnap.exists) return "noted" as const;
    tx.set(bRef, next.billing);
    return "removed" as const;
  });
}

/** Null when this account has already had its trial or has bought a pass, even if it was deleted since. */
export async function startTrialFor(userId: string, now = Date.now()): Promise<ProStatus | null> {
  return adminDb.runTransaction(async tx => {
    const ref = billingRef(userId);
    const snap = await tx.get(ref);
    const billing = snap.exists ? (snap.data() as BillingRecord) : billingBeforeDeletion(await tx.get(deletedAccountRef(adminDb, userId)));
    const next = startTrial(billing, now);
    if (!next) return null;
    tx.set(ref, next);
    return proStatus(next, now);
  });
}
