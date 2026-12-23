import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import {
  STEP_GOAL, STEPS_INPUT_MESSAGE, WATCH_DAY_MESSAGE, isIsoDate, parseSteps, todayIST,
} from "@/lib/health/steps";
import { lastWatchSync, readDaySteps, saveManualSteps } from "@/lib/health/stepsStore";

export const runtime = "nodejs";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
};
const DAY_MS = 86_400_000;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_CACHE_HEADERS });

async function signedInUser(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  if (!session) return null;
  return getUserKey(session) || null;
}

// GET /api/health/activity?date=YYYY-MM-DD — one day's steps for the signed-in user.
export async function GET(req: NextRequest) {
  const userId = await signedInUser();
  if (!userId) return json({ error: "Unauthorized" }, 401);

  const raw = req.nextUrl.searchParams.get("date");
  if (raw !== null && !isIsoDate(raw)) return json({ error: "Invalid date" }, 400);
  const date = raw ?? todayIST();

  // Settings asks for the last watch sync; Home does not, so Home reads a single document.
  const wantsSync = req.nextUrl.searchParams.get("lastSync") === "1";
  const [day, last] = await Promise.all([readDaySteps(userId, date), wantsSync ? lastWatchSync(userId) : null]);
  const body: Record<string, unknown> = {
    date: day.date,
    steps: day.steps,
    source: day.source,
    updatedAt: day.updatedAt,
    goal: STEP_GOAL,
  };
  if (wantsSync) body.lastSync = last ? { date: last.date, steps: last.steps } : null;
  return json(body);
}

// PUT /api/health/activity { date, steps } — set a day's steps by hand.
export async function PUT(req: NextRequest) {
  const userId = await signedInUser();
  if (!userId) return json({ error: "Unauthorized" }, 401);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const date = body?.date;
  // One day of slack covers users ahead of India time; nothing further out.
  if (!isIsoDate(date) || date > todayIST(Date.now() + DAY_MS)) return json({ error: "Invalid date" }, 400);

  const steps = parseSteps(body?.steps);
  if (steps === null) return json({ error: STEPS_INPUT_MESSAGE }, 400);

  const result = await saveManualSteps(userId, date, steps);
  if (!result.ok) return json({ error: WATCH_DAY_MESSAGE, code: result.code }, 409);
  return json({ ...result.day, goal: STEP_GOAL });
}
