import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { isIsoDate, todayIST } from "@/lib/health/steps";
import { WATER_GOAL_ML, WATER_INPUT_MESSAGE, parseWaterChange } from "@/lib/health/water";
import { changeDayWater, readDayWater } from "@/lib/health/waterStore";

export const runtime = "nodejs";

const NO_CACHE_HEADERS = { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_CACHE_HEADERS });

async function signedInUser(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  if (!session) return null;
  return getUserKey(session) || null;
}

// GET /api/health/water?date=YYYY-MM-DD — one day's water for the signed-in user.
export async function GET(req: NextRequest) {
  const userId = await signedInUser();
  if (!userId) return json({ error: "Unauthorized" }, 401);
  const raw = req.nextUrl.searchParams.get("date");
  if (raw !== null && !isIsoDate(raw)) return json({ error: "Invalid date" }, 400);
  const date = raw ?? todayIST();
  try {
    return json({ date, ml: await readDayWater(userId, date), goal: WATER_GOAL_ML });
  } catch (err) {
    console.error("[health/water] read failed:", (err as Error)?.message);
    return json({ error: "Couldn't load water." }, 500);
  }
}

// POST /api/health/water { date, changeMl } — add water, or remove it with a negative number.
export async function POST(req: NextRequest) {
  const userId = await signedInUser();
  if (!userId) return json({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => null);
  const date = body?.date;
  if (!isIsoDate(date) || date > todayIST()) return json({ error: "Invalid date" }, 400);
  const changeMl = parseWaterChange(body?.changeMl);
  if (changeMl === null) return json({ error: WATER_INPUT_MESSAGE }, 400);
  try {
    return json({ date, ml: await changeDayWater(userId, date, changeMl), goal: WATER_GOAL_ML });
  } catch (err) {
    console.error("[health/water] save failed:", (err as Error)?.message);
    return json({ error: "Couldn't save your water. Try again." }, 500);
  }
}
