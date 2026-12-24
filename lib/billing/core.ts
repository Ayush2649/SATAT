/**
 * Billing rules, with no database or network: who is Pro, what a payment or a
 * trial grants, and whether a message really came from Razorpay.
 * Server only (uses node:crypto).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { PASSES, TRIAL_DAYS, type PassId, type ProStatus } from "@/lib/billing/passes";

const DAY_MS = 24 * 60 * 60 * 1000;

/** `billing/{userId}`. Written only by the server. */
export interface BillingRecord {
  proUntil?: number;
  trialUsed?: boolean;
  /** True once any pass has been paid for. */
  paidOnce?: boolean;
  updatedAt?: number;
}

/** `payments/{razorpay order id}`. Written only by the server. */
export interface PaymentRecord {
  userId: string;
  passId: PassId;
  amountPaise: number;
  days: number;
  status: "created" | "paid" | "refunded";
  createdAt: number;
  paymentId?: string;
  paidAt?: number;
  via?: "checkout" | "webhook";
  /** The stretch of Pro this payment added, so a refund takes back only that. */
  coversFrom?: number;
  coversUntil?: number;
  refundedAt?: number;
  /** Refunded payments on this order: a late "paid" message for one of these must not grant again. */
  refundedPaymentIds?: string[];
}

const validUntil = (b: BillingRecord | undefined | null): number =>
  typeof b?.proUntil === "number" && Number.isFinite(b.proUntil) ? b.proUntil : 0;

export function isProAt(billing: BillingRecord | undefined | null, now: number): boolean {
  return validUntil(billing) > now;
}

export function trialAvailable(billing: BillingRecord | undefined | null): boolean {
  return !billing?.trialUsed && !billing?.paidOnce;
}

export function proStatus(billing: BillingRecord | undefined | null, now: number): ProStatus {
  const pro = isProAt(billing, now);
  return {
    plan: pro ? "pro" : "free",
    proUntil: pro ? validUntil(billing) : null,
    onTrial: pro && !billing?.paidOnce,
    trialAvailable: trialAvailable(billing),
  };
}

/** Time bought is added to whatever is left, so paying early never loses days. */
export function extendedUntil(billing: BillingRecord | undefined | null, days: number, now: number): number {
  return Math.max(validUntil(billing), now) + days * DAY_MS;
}

/** One trial per account, and never after a purchase. Null when it is not available. */
export function startTrial(billing: BillingRecord | undefined | null, now: number): BillingRecord | null {
  if (!trialAvailable(billing)) return null;
  return { ...billing, proUntil: extendedUntil(billing, TRIAL_DAYS, now), trialUsed: true, updatedAt: now };
}

/** Applies a payment once. Null when it was already applied, or has been refunded. */
export function grantPass(
  billing: BillingRecord | undefined | null, payment: PaymentRecord, paymentId: string, via: "checkout" | "webhook", now: number,
): { billing: BillingRecord; payment: PaymentRecord } | null {
  if (payment.status === "paid" || payment.refundedPaymentIds?.includes(paymentId)) return null;
  const days = PASSES[payment.passId]?.days ?? payment.days;
  const coversUntil = extendedUntil(billing, days, now);
  return {
    billing: { ...billing, proUntil: coversUntil, paidOnce: true, trialUsed: true, updatedAt: now },
    payment: { ...payment, status: "paid", paymentId, paidAt: now, via, coversFrom: coversUntil - days * DAY_MS, coversUntil },
  };
}

/**
 * Takes back what is left of a fully refunded payment, once. Time from other
 * passes or the trial stays. `billing` is null when no Pro time has to change;
 * the whole result is null when this refund was already handled.
 */
export function refundPass(
  billing: BillingRecord | undefined | null, payment: PaymentRecord, paymentId: string, now: number,
): { billing: BillingRecord | null; payment: PaymentRecord } | null {
  const seen = payment.refundedPaymentIds ?? [];
  if (seen.includes(paymentId)) return null;
  const refundedPaymentIds = [...seen, paymentId];
  // Another try on the same order (a failed or duplicate one): remember it, change nothing.
  if (payment.status !== "paid" || payment.paymentId !== paymentId) return { billing: null, payment: { ...payment, refundedPaymentIds } };
  // Payments made before the dates were stored count from the day they were paid.
  const from = payment.coversFrom ?? payment.paidAt ?? payment.createdAt;
  const until = payment.coversUntil ?? from + payment.days * DAY_MS;
  const unused = Math.max(0, until - Math.max(from, now));
  return {
    billing: unused > 0 ? { ...billing, proUntil: Math.max(0, validUntil(billing) - unused), updatedAt: now } : null,
    payment: { ...payment, status: "refunded", refundedAt: now, refundedPaymentIds },
  };
}

/**
 * What Razorpay's own record says about a payment. "captured" means the money is
 * collected; "pending" means not yet; "refused" means it never will be, or it is
 * not the payment we expect.
 */
export function paymentState(entity: unknown, expected: { orderId: string; paymentId: string; amountPaise: number }): "captured" | "pending" | "refused" {
  const p = entity as { id?: unknown; order_id?: unknown; amount?: unknown; status?: unknown } | null;
  if (!p || p.id !== expected.paymentId || p.order_id !== expected.orderId || p.amount !== expected.amountPaise) return "refused";
  if (p.status === "captured") return "captured";
  return p.status === "authorized" || p.status === "created" ? "pending" : "refused";
}

function sameHex(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !/^[0-9a-f]+$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** Razorpay signs "order_id|payment_id" with the key secret when a checkout succeeds. */
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  return sameHex(createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex"), signature);
}

/** Razorpay signs the raw webhook body with the webhook secret. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, webhookSecret: string): boolean {
  if (!signature || !webhookSecret) return false;
  return sameHex(createHmac("sha256", webhookSecret).update(rawBody).digest("hex"), signature);
}

/** The payment in a finished full refund, or null for anything else. Part refunds leave Pro alone. */
export function refundedPaymentFromWebhook(event: unknown): { orderId: string; paymentId: string } | null {
  const e = event as { event?: unknown; payload?: { payment?: { entity?: Record<string, unknown> } } } | null;
  if (!e || e.event !== "refund.processed") return null;
  const p = e.payload?.payment?.entity;
  if (typeof p?.order_id !== "string" || !p.order_id || typeof p.id !== "string" || !p.id) return null;
  const full = p.refund_status === "full"
    || (typeof p.amount_refunded === "number" && typeof p.amount === "number" && p.amount > 0 && p.amount_refunded >= p.amount);
  return full ? { orderId: p.order_id, paymentId: p.id } : null;
}

export interface WebhookPayment { orderId: string; paymentId: string; amountPaise: number | null }

/** The paid order in a webhook event, or null for events that don't grant anything. */
export function paidOrderFromWebhook(event: unknown): WebhookPayment | null {
  const e = event as { event?: unknown; payload?: { payment?: { entity?: Record<string, unknown> }; order?: { entity?: Record<string, unknown> } } } | null;
  if (!e || (e.event !== "payment.captured" && e.event !== "order.paid")) return null;
  const payment = e.payload?.payment?.entity;
  const orderId = payment?.order_id ?? e.payload?.order?.entity?.id;
  const paymentId = payment?.id;
  if (typeof orderId !== "string" || !orderId || typeof paymentId !== "string" || !paymentId) return null;
  return { orderId, paymentId, amountPaise: typeof payment?.amount === "number" ? payment.amount : null };
}
