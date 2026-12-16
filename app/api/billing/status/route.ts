import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { proStatus } from "@/lib/billing/core";
import { getProStatus, razorpayConfig } from "@/lib/billing/store";

export const dynamic = "force-dynamic";

/** What the pricing page needs to label its buttons. */
export async function GET() {
  const paymentsReady = razorpayConfig() !== null;
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!session || !userId) return NextResponse.json({ signedIn: false, paymentsReady }, { headers: { "Cache-Control": "no-store" } });
  try {
    return NextResponse.json({ signedIn: true, paymentsReady, ...(await getProStatus(userId)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[billing/status] failed:", (err as Error)?.message);
    return NextResponse.json({ signedIn: true, paymentsReady, ...proStatus(undefined, Date.now()) }, { headers: { "Cache-Control": "no-store" } });
  }
}
