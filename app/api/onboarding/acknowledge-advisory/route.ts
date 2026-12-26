import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { adminDb } from "@/lib/firebaseAdmin";
import { checkRateLimit } from "@/lib/onboarding/rateLimit";
import { isHealthSensitive } from "@/lib/health/sensitivity";

export const maxDuration = 30;

const Body = z.object({ acknowledged: z.literal(true) }).strict();

/**
 * Saves when the user tapped "I understand" on the health advisory. The time is the
 * server's, the profile is the caller's own, and the first acknowledgement is kept.
 */
export async function POST(req: NextRequest) {
  const userId = getUserKey(await getServerSession(authOptions));
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rateLimit = checkRateLimit(`advisory_${userId}`, 10);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
    );
  }

  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    const ref = adminDb.collection("userProfiles").doc(userId);
    return await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const profile = snap.exists ? snap.data() : undefined;
      if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });
      const earlier = profile.safety?.advisoryAcknowledgedAt;
      if (typeof earlier === "number") return NextResponse.json({ ok: true, advisoryAcknowledgedAt: earlier });
      if (!isHealthSensitive(profile)) return NextResponse.json({ error: "Nothing to acknowledge" }, { status: 409 });
      const now = Date.now();
      tx.set(ref, { safety: { advisoryAcknowledgedAt: now }, updatedAt: now }, { merge: true });
      return NextResponse.json({ ok: true, advisoryAcknowledgedAt: now });
    });
  } catch (error: any) {
    console.error("[onboarding/acknowledge-advisory] Save failed:", error?.code ?? "unknown");
    return NextResponse.json({ error: "Failed to save. Please try again." }, { status: 500 });
  }
}
