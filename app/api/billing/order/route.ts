import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { checkRateLimit } from "@/lib/onboarding/rateLimit";
import { isPassId } from "@/lib/billing/passes";
import { createOrder, razorpayConfig } from "@/lib/billing/store";

export const dynamic = "force-dynamic";

/** Starts a purchase. Body: { passId: "pro" | "pro-yearly" }. The price is decided here, never by the browser. */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!session || !userId) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  const cfg = razorpayConfig();
  if (!cfg) return NextResponse.json({ error: "Payments aren't open yet.", code: "PAYMENTS_OFF" }, { status: 503 });

  const body = await req.json().catch(() => null);
  if (!isPassId(body?.passId)) return NextResponse.json({ error: "Choose a plan first." }, { status: 400 });

  const limit = checkRateLimit(`billing_order_${userId}`, 10);
  if (!limit.allowed) return NextResponse.json({ error: "Too many attempts. Please wait a minute and try again." }, { status: 429 });

  try {
    const order = await createOrder(cfg, userId, body.passId);
    return NextResponse.json({ orderId: order.orderId, amount: order.amountPaise, currency: "INR", keyId: cfg.keyId }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[billing/order] failed:", (err as Error)?.message);
    return NextResponse.json({ error: "We couldn't start the payment. You have not been charged. Please try again." }, { status: 502 });
  }
}
