import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { cleanDate, parseWatchSteps } from "@/lib/health/steps";
import { saveWatchSteps } from "@/lib/health/stepsStore";

export const runtime = "nodejs";

const ACTIVITY_MAP: Record<string, string> = {
  run: "running", running: "running", jog: "running", treadmill: "running",
  walk: "walking", walking: "walking", steps: "walking",
  cycle: "cycling", cycling: "cycling", bike: "cycling", biking: "cycling", ride: "cycling",
  hike: "hiking", hiking: "hiking",
  swim: "swimming", swimming: "swimming",
  row: "rowing", rowing: "rowing",
  elliptical: "elliptical",
  "jump rope": "jump_rope", jump_rope: "jump_rope", skipping: "jump_rope", "jump-rope": "jump_rope",
  stairs: "stair_climbing", stair_climbing: "stair_climbing", "stair climbing": "stair_climbing",
  "mountain climbing": "mountain_climbing", mountain_climbing: "mountain_climbing",
};
const CARDIO = new Set(Object.values(ACTIVITY_MAP));

const genId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Something in the request has the wrong shape. The message names the field. */
class BadPayload extends Error {}

const isRecord = (value: unknown): value is Record<string, any> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A list of objects. Missing or empty is fine (a locked phone sends blanks); any other shape is refused. */
function listOf(value: unknown, field: string): Record<string, any>[] {
  if (value == null || value === "") return [];
  if (!Array.isArray(value)) throw new BadPayload(`${field} must be a list.`);
  value.forEach((item, i) => { if (!isRecord(item)) throw new BadPayload(`${field}[${i}] must be an object.`); });
  return value;
}

/** A finite number of zero or more, or undefined. */
function amount(value: unknown): number | undefined {
  const n = value == null || value === "" ? NaN : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** The same person and event always give the same record id, so two deliveries at once cannot both be saved. */
const watchWorkoutId = (userId: string, externalId: string) =>
  `watch_${createHash("sha256").update(JSON.stringify([userId, externalId])).digest("hex").slice(0, 40)}`;

/** Firestore's ALREADY_EXISTS. */
const alreadySaved = (err: unknown) => (err as { code?: unknown })?.code === 6;

// Normalise a HAE v2 payload ({ data: { metrics[], workouts[] } }) into our flat format.
function normaliseHAE(raw: any): { workouts: any[]; bodyWeightKg?: number; steps?: number; date?: string } {
  if (!isRecord(raw.data)) throw new BadPayload("data must be an object.");
  const metrics = listOf(raw.data.metrics, "data.metrics");
  const haeWorkouts = listOf(raw.data.workouts, "data.workouts");
  const latestOf = (metric?: Record<string, any>) => listOf(metric?.data, `data.metrics ${metric?.name}`).at(-1);

  // Steps — HAE metric name: "step_count"
  let steps: number | undefined;
  let date: string | undefined;
  const stepMetric = metrics.find((m: any) => m.name === "step_count");
  const latest = latestOf(stepMetric);
  if (latest) {
    steps = Math.round(Number(latest.qty));
    date = String(latest.date ?? "").slice(0, 10) || undefined;
  }

  // Body weight — HAE metric name: "body_mass" or "weight_body_mass"
  let bodyWeightKg: number | undefined;
  const weightMetric = metrics.find((m: any) =>
    m.name === "body_mass" || m.name === "weight_body_mass",
  );
  const latestWeight = latestOf(weightMetric);
  if (latestWeight) {
    let kg = Number(latestWeight.qty);
    if (String(weightMetric?.units ?? "").toLowerCase().startsWith("lb")) kg *= 0.453592;
    bodyWeightKg = Math.round(kg * 10) / 10;
  }

  // Workouts
  const workouts = haeWorkouts.map((w: any) => {
    const rawType = String(w.name ?? "").toLowerCase().trim();
    // HAE duration is in minutes (decimal)
    const durationMin = Math.round(Number(w.duration ?? 0));
    let distanceKm = Number(w.distance ?? 0) || undefined;
    if (distanceKm && String(w.distanceUnit ?? "").toLowerCase().includes("mi")) {
      distanceKm = Math.round(distanceKm * 1.60934 * 100) / 100;
    }
    const calories = w.activeEnergy != null ? Math.round(Number(w.activeEnergy)) : undefined;
    const avgHr = w.avgHeartRate ?? w.averageHeartRate ?? undefined;
    // HAE start: "2026-06-18 08:00:00 +0530" — grab date portion
    const wDate = w.start ? String(w.start).slice(0, 10) : undefined;
    return { type: rawType, durationMin, distanceKm, calories, avgHr, externalId: w.id, date: wDate };
  });

  return { workouts, bodyWeightKg, steps, date };
}

// POST /api/health/ingest  (token via "Authorization: Bearer <token>" or ?token=)
// Accepts two formats:
//   1. Flat (our own / test):  { date?, bodyWeightKg?, steps?, workouts?: [{type, durationMin, ...}] }
//   2. Health Auto Export v2:  { data: { metrics: [...], workouts: [...] } }
export async function POST(req: NextRequest) {
  const token =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    req.nextUrl.searchParams.get("token") ||
    "";
  if (!token) return NextResponse.json({ error: "Missing token" }, { status: 401 });

  const tokDoc = await adminDb.collection("healthTokens").doc(token).get();
  if (!tokDoc.exists) return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  const userId = (tokDoc.data() as any).userId as string;

  // ?dryRun=1 checks the link/token only and writes nothing (Settings "Test link").
  if (req.nextUrl.searchParams.get("dryRun") === "1") {
    return NextResponse.json(
      { ok: true, dryRun: true, workouts: 0, skipped: 0, bodyWeight: 0, steps: 0 },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate", Pragma: "no-cache" } },
    );
  }

  let raw: any;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const result = { workouts: 0, skipped: 0, bodyWeight: 0, steps: 0 };

  // Everything is checked before the first write, so a bad request saves nothing.
  let body: any;
  const sessions: Array<{ externalId: string | null; session: any }> = [];
  try {
    if (!isRecord(raw)) throw new BadPayload("The request must be a JSON object.");
    // Detect and normalise HAE v2 format
    body = raw.data ? normaliseHAE(raw) : raw;

    // ── Workouts → cardio sessions (de-duped by externalId, capped at 100 per request) ──
    listOf(body.workouts, "workouts").slice(0, 100).forEach((w, i) => {
      const rawType = String(w.type ?? "").toLowerCase().trim();
      const activity = ACTIVITY_MAP[rawType] ?? (CARDIO.has(rawType) ? rawType : null);
      if (!activity) { result.skipped++; return; }

      const minutes = Number(w.durationMin ?? w.durationMinutes ?? 0);
      if (Number.isNaN(minutes)) throw new BadPayload(`workouts[${i}].durationMin must be a number.`);
      const durationMinutes = Math.min(1440, Math.max(0, Math.round(minutes)));
      const cardio: any = { id: genId(), activity, durationMinutes };
      const distanceKm = amount(w.distanceKm);
      const calories = amount(w.calories);
      const avgHr = amount(w.avgHr);
      if (distanceKm !== undefined) cardio.distanceKm = Math.round(distanceKm * 100) / 100;
      if (calories !== undefined) cardio.caloriesBurned = Math.round(calories);

      const externalId = w.externalId != null ? String(w.externalId) : null;
      const session: any = {
        userId,
        date: cleanDate(w.date ?? body.date),
        exercises: [],
        cardioLogs: [cardio],
        durationMinutes,
        createdAt: Date.now(),
        source: "watch",
      };
      if (externalId) session.externalId = externalId;
      if (avgHr !== undefined) session.notes = `Avg HR ${Math.round(avgHr)} bpm · synced`;
      sessions.push({ externalId, session });
    });
  } catch (err) {
    if (err instanceof BadPayload) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }

  for (const { externalId, session } of sessions) {
    const workouts = adminDb.collection("workouts");
    if (externalId) {
      // Workouts synced before record ids were fixed have a random id, so look them up too.
      const dup = await workouts.where("userId", "==", userId).where("externalId", "==", externalId).limit(1).get();
      if (!dup.empty) { result.skipped++; continue; }
      try {
        await workouts.doc(watchWorkoutId(userId, externalId)).create(session);
      } catch (err) {
        if (!alreadySaved(err)) throw err;
        result.skipped++;
        continue;
      }
    } else {
      await workouts.add(session);
    }
    result.workouts++;
  }

  // ── Body weight → one entry per day (upsert, bounded between 20kg and 500kg) ──
  if (body.bodyWeightKg != null && !Number.isNaN(Number(body.bodyWeightKg))) {
    const weightNum = Number(body.bodyWeightKg);
    if (weightNum >= 20 && weightNum <= 500) {
      const date = cleanDate(body.date);
      const data = { userId, date, weightKg: Math.round(weightNum * 10) / 10, createdAt: Date.now(), source: "watch" };
      const dup = await adminDb.collection("bodyweight")
        .where("userId", "==", userId).where("date", "==", date).limit(1).get();
      if (!dup.empty) await dup.docs[0].ref.set(data, { merge: true });
      else await adminDb.collection("bodyweight").doc(`${userId}_${date}`).set(data, { merge: true });
      result.bodyWeight = 1;
    }
  }

  // ── Steps → daily activity (upsert by user+date, bounded between 0 and 200,000) ──
  const stepsNum = parseWatchSteps(body.steps);
  if (stepsNum !== null) {
    // Not saved when it would wipe or lower what the day already holds.
    if (await saveWatchSteps(userId, cleanDate(body.date), stepsNum)) result.steps = 1;
  }

  return NextResponse.json({ ok: true, ...result }, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
    },
  });
}
