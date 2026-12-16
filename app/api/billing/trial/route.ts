import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { razorpayConfig, startTrialFor } from "@/lib/billing/store";

export const dynamic = "force-dynamic";

/** Starts the 7-day trial: once per account, no payment details. Off until payments are open. */
export async function POST() {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!session || !userId) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  if (!razorpayConfig()) return NextResponse.json({ error: "Pro isn't open yet.", code: "PAYMENTS_OFF" }, { status: 503 });

  try {
    const status = await startTrialFor(userId);
    if (!status) return NextResponse.json({ error: "This account has already had its free trial.", code: "TRIAL_USED" }, { status: 409 });
    return NextResponse.json({ ok: true, ...status }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[billing/trial] failed:", (err as Error)?.message);
    return NextResponse.json({ error: "We couldn't start your trial. Please try again." }, { status: 500 });
  }
}
