import { z } from "zod";

/**
 * What the model returns for a spoken workout is checked loosely, then cleaned here.
 * One unusable entry (cardio with no duration, a set with no reps) is dropped and
 * reported in `skipped`; it never fails the whole log, and nothing is ever guessed.
 */
export const VoiceWorkoutLooseSchema = z.object({
  exercises: z.array(z.unknown()).catch([]),
  cardio: z.array(z.unknown()).catch([]),
});

export const CARDIO_ACTIVITIES = [
  "walking", "running", "cycling", "hiking", "mountain_climbing",
  "swimming", "jump_rope", "elliptical", "stair_climbing", "rowing",
] as const;
type Activity = (typeof CARDIO_ACTIVITIES)[number];

export type VoiceSet = { reps: number; unit: "kg" | "lbs" | "bodyweight"; weight?: number };
export type VoiceExercise = { name: string; sets: VoiceSet[] };
export type VoiceCardio = { activity: Activity; durationMinutes: number; distanceKm?: number };
export type VoiceWorkout = { exercises: VoiceExercise[]; cardio: VoiceCardio[]; skipped: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A finite number from a number or numeric text; anything else is undefined. */
function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

const label = (activity: string) => activity.split("_").map(w => w[0].toUpperCase() + w.slice(1)).join(" ");

function cleanSet(raw: unknown): VoiceSet | null {
  if (!isRecord(raw)) return null;
  const reps = num(raw.reps);
  if (reps === undefined || reps < 0) return null;
  const unit = raw.unit === "lbs" || raw.unit === "bodyweight" ? raw.unit : "kg";
  const out: VoiceSet = { reps: Math.round(reps), unit };
  const weight = num(raw.weight);
  if (unit !== "bodyweight" && weight !== undefined) out.weight = weight;
  return out;
}

export function normaliseVoiceWorkout(data: { exercises?: unknown; cardio?: unknown }): VoiceWorkout {
  const skipped: string[] = [];
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

  const exercises: VoiceExercise[] = [];
  for (const raw of list(data.exercises)) {
    if (!isRecord(raw)) continue;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) continue;
    const sets = (Array.isArray(raw.sets) ? raw.sets : []).map(cleanSet).filter((s): s is VoiceSet => !!s);
    if (sets.length) exercises.push({ name, sets });
    else skipped.push(`${name}: say the reps, for example "3 sets of 10".`);
  }

  const cardio: VoiceCardio[] = [];
  for (const raw of list(data.cardio)) {
    if (!isRecord(raw)) continue;
    const activity = CARDIO_ACTIVITIES.find(a => a === raw.activity);
    if (!activity) continue;
    const minutes = num(raw.durationMinutes);
    if (minutes === undefined || minutes <= 0) {
      skipped.push(`${label(activity)}: say how long it lasted, for example "${activity.replace(/_/g, " ")} for 20 minutes".`);
      continue;
    }
    const entry: VoiceCardio = { activity, durationMinutes: Math.max(1, Math.round(minutes)) };
    const km = num(raw.distanceKm);
    if (km !== undefined && km > 0) entry.distanceKm = Math.round(km * 100) / 100;
    cardio.push(entry);
  }

  return { exercises, cardio, skipped };
}
