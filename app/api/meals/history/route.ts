import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { adminDb } from "@/lib/firebaseAdmin";
import { isIsoDate } from "@/lib/health/steps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Everything the charts, streak and totals need. Scanned meals also hold their photo
// (up to 200 KB each) and scan details; those made a year of history several megabytes.
const FIELDS = ["userId", "date", "name", "mealType", "macros", "createdAt", "nutritionStatus", "hasIncompleteNutrition"];

// GET /api/meals/history?since=YYYY-MM-DD — the signed-in user's meals, without photos.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = session ? getUserKey(session) : null;
  if (!userId) return json({ error: "Unauthorized" }, 401);
  const since = req.nextUrl.searchParams.get("since");
  if (since !== null && !isIsoDate(since)) return json({ error: "Invalid date" }, 400);

  const mine = adminDb.collection("meals").where("userId", "==", userId);
  try {
    let docs;
    try {
      docs = (await (since ? mine.where("date", ">=", since) : mine).select(...FIELDS).get()).docs;
    } catch (err) {
      // 9 = the date index is missing; read all of them and filter here instead.
      if (!since || (err as { code?: number })?.code !== 9) throw err;
      docs = (await mine.select(...FIELDS).get()).docs;
    }
    const meals = docs
      .map((d) => ({ ...d.data(), id: d.id } as { id: string; date?: unknown }))
      .filter((m) => !since || (typeof m.date === "string" && m.date >= since));
    return json({ userId, meals });
  } catch (err) {
    console.error("[meals/history] read failed:", (err as Error)?.message);
    return json({ error: "Couldn't load your meals." }, 500);
  }
}
