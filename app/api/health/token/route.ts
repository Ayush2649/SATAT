import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { adminDb } from "@/lib/firebaseAdmin";
import crypto from "crypto";

export const runtime = "nodejs";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
};

// GET  /api/health/token — returns the user's health sync token (creates one if none exists)
// POST /api/health/token — deletes the old token and creates a new one
// (GET ?regenerate=1 is ignored: a GET must never revoke the user's link.)
export async function GET(_req: NextRequest) {
  return issueToken(false);
}

export async function POST(_req: NextRequest) {
  return issueToken(true);
}

async function issueToken(regenerate: boolean) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_CACHE_HEADERS });

  const userId = getUserKey(session);
  if (!userId) return NextResponse.json({ error: "No user ID" }, { status: 400, headers: NO_CACHE_HEADERS });

  const tokensCol = adminDb.collection("healthTokens");

  const existing = await tokensCol.where("userId", "==", userId).limit(1).get();
  if (!regenerate && !existing.empty) {
    return NextResponse.json({ token: existing.docs[0].id }, { headers: NO_CACHE_HEADERS });
  }

  // Create the new token first, so a failure leaves the old link working.
  const token = crypto.randomBytes(32).toString("hex");
  await tokensCol.doc(token).set({
    userId,
    createdAt: Date.now(),
  });

  // Then revoke the old one(s).
  if (regenerate) {
    await Promise.all(existing.docs.map((d) => d.ref.delete()));
  }

  return NextResponse.json({ token }, { headers: NO_CACHE_HEADERS });
}

