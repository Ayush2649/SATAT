/** Billing in Firestore and at Razorpay. Server only. */
import { adminDb } from "@/lib/firebaseAdmin";
import {
  grantPass, isProAt, proStatus, startTrial,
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

export async function getProStatus(userId: string, now = Date.now()): Promise<ProStatus> {
  return proStatus(await getBilling(userId), now);
}

/** Creates the order at Razorpay and remembers who it is for. Nothing about the person is sent to Razorpay. */
export async function createOrder(cfg: RazorpayConfig, userId: string, passId: PassId, now = Date.now()): Promise<{ orderId: string; amountPaise: number }> {
  const pass = PASSES[passId];
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`,
    },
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

/** Null when this account has already had its trial or has bought a pass. */
export async function startTrialFor(userId: string, now = Date.now()): Promise<ProStatus | null> {
  return adminDb.runTransaction(async tx => {
    const ref = billingRef(userId);
    const snap = await tx.get(ref);
    const next = startTrial(snap.exists ? (snap.data() as BillingRecord) : undefined, now);
    if (!next) return null;
    tx.set(ref, next);
    return proStatus(next, now);
  });
}
