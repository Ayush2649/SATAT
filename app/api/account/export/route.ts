import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { adminDb } from "@/lib/firebaseAdmin";
import { exportUserData } from "@/lib/account/userData";
import { checkRateLimit } from "@/lib/onboarding/rateLimit";

export const dynamic = "force-dynamic";

/** Downloads everything SATAT stores about the signed-in user as one JSON file. */
export async function GET(_req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!session || !userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limit = checkRateLimit(`account_export_${userId}`, 5);
  if (!limit.allowed) return NextResponse.json({ error: "Too many downloads. Try again in a minute." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });

  try {
    const data = await exportUserData(adminDb, userId);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="satat-data-${data.exportedAt.slice(0, 10)}.json"`,
        "Cache-Control": "no-store, private",
      },
    });
  } catch (err) {
    console.error("[account/export] failed:", (err as Error)?.message);
    return NextResponse.json({ error: "Couldn't prepare your data. Please try again." }, { status: 500 });
  }
}
