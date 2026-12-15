import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import admin, { adminDb } from "@/lib/firebaseAdmin";
import { deleteUserData } from "@/lib/account/userData";

export const dynamic = "force-dynamic";

/** Permanently deletes the signed-in user's data and Firebase sign-in record. Body: { confirm: "DELETE" }. */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);
  if (!session || !userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (body?.confirm !== "DELETE") return NextResponse.json({ error: "Type DELETE to confirm." }, { status: 400 });

  try {
    const deleted = await deleteUserData(adminDb, userId);
    try {
      await admin.auth().deleteUser(userId);
    } catch (err) {
      if ((err as { code?: string })?.code !== "auth/user-not-found") throw err;
    }
    return NextResponse.json({ ok: true, deleted }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[account/delete] failed:", (err as Error)?.message);
    return NextResponse.json({ error: "We couldn't finish deleting your account. Please try again; anything already removed stays removed." }, { status: 500 });
  }
}
