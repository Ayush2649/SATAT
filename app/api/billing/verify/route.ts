import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { verifyPaymentSignature } from "@/lib/billing/core";
import { askPaymentState, getPayment, getProStatus, markPaid, razorpayConfig } from "@/lib/billing/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Collecting usually takes a moment, so ask a few times before handing over to the webhook. */
const CHECKS = 3;
const GAP_MS = 1_000;

const str = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length < 200 ? v : "");

/**
 * Confirms a finished checkout and turns Pro on. Trusts only Razorpay's signature,
 * our own order record, and Razorpay's word that the money was collected: a
 * signature alone is also given for payments that are only authorised.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!session || !userId) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  const cfg = razorpayConfig();
  if (!cfg) return NextResponse.json({ error: "Payments aren't open yet.", code: "PAYMENTS_OFF" }, { status: 503 });

  const body = await req.json().catch(() => null);
  const orderId = str(body?.razorpay_order_id), paymentId = str(body?.razorpay_payment_id), signature = str(body?.razorpay_signature);
  if (!verifyPaymentSignature(orderId, paymentId, signature, cfg.keySecret)) {
    return NextResponse.json({ error: "We couldn't confirm this payment. If money left your account, Pro will switch on within a few minutes." }, { status: 400 });
  }

  try {
    const payment = await getPayment(orderId);
    if (!payment || payment.userId !== userId) return NextResponse.json({ error: "This payment belongs to a different account." }, { status: 403 });

    let state: "captured" | "pending" | "refused" = "pending";
    for (let i = 0; i < CHECKS && state === "pending"; i++) {
      if (i > 0) await new Promise(r => setTimeout(r, GAP_MS));
      state = await askPaymentState(cfg, { orderId, paymentId, amountPaise: payment.amountPaise });
    }
    if (state === "refused") {
      return NextResponse.json({ error: "This payment didn't go through, so Pro wasn't switched on. If money left your account, your bank returns it." }, { status: 400 });
    }
    if (state === "pending") {
      // The webhook may have confirmed it while we were asking; otherwise it will, once the money is collected.
      const latest = await getPayment(orderId);
      if (latest?.status !== "paid") return NextResponse.json({ pending: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
      return NextResponse.json({ ok: true, ...(await getProStatus(userId)) }, { headers: { "Cache-Control": "no-store" } });
    }
    const done = await markPaid(orderId, paymentId, "checkout");
    if (done.result === "unknown") return NextResponse.json({ error: "We couldn't find this payment." }, { status: 404 });
    return NextResponse.json({ ok: true, ...done.status }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[billing/verify] failed:", (err as Error)?.message);
    return NextResponse.json({ error: "Your payment went through, but we couldn't switch Pro on yet. It will switch on within a few minutes." }, { status: 500 });
  }
}
