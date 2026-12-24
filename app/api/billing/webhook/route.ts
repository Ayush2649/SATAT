import { NextRequest, NextResponse } from "next/server";
import { paidOrderFromWebhook, refundedPaymentFromWebhook, verifyWebhookSignature } from "@/lib/billing/core";
import { getPayment, markPaid, markRefunded, razorpayConfig } from "@/lib/billing/store";

export const dynamic = "force-dynamic";

/**
 * Razorpay calls this when a payment is captured or refunded. It is the safety
 * net for a buyer whose browser closed before checkout could report back, and
 * the only way a refund takes Pro away again. No sign-in:
 * the signature on the raw body is the proof.
 */
export async function POST(req: NextRequest) {
  const cfg = razorpayConfig();
  if (!cfg?.webhookSecret) return NextResponse.json({ error: "Webhook is not set up." }, { status: 503 });

  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), cfg.webhookSecret)) {
    return NextResponse.json({ error: "Bad signature." }, { status: 400 });
  }

  let event: unknown;
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ error: "Bad body." }, { status: 400 }); }

  const refund = refundedPaymentFromWebhook(event);
  if (refund) {
    try {
      return NextResponse.json({ ok: true, result: await markRefunded(refund.orderId, refund.paymentId) });
    } catch (err) {
      console.error("[billing/webhook] refund failed:", (err as Error)?.message);
      return NextResponse.json({ error: "Try again." }, { status: 500 });
    }
  }

  const paid = paidOrderFromWebhook(event);
  // Other events, and orders this app did not create, are acknowledged so Razorpay stops retrying.
  if (!paid) return NextResponse.json({ ok: true, ignored: true });

  try {
    const payment = await getPayment(paid.orderId);
    if (!payment) return NextResponse.json({ ok: true, ignored: true });
    if (paid.amountPaise !== null && paid.amountPaise !== payment.amountPaise) {
      console.error("[billing/webhook] amount mismatch for an order");
      return NextResponse.json({ ok: true, ignored: true });
    }
    const done = await markPaid(paid.orderId, paid.paymentId, "webhook");
    return NextResponse.json({ ok: true, result: done.result });
  } catch (err) {
    console.error("[billing/webhook] failed:", (err as Error)?.message);
    // A 500 makes Razorpay try again later.
    return NextResponse.json({ error: "Try again." }, { status: 500 });
  }
}
