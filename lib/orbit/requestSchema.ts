import { z } from "zod";
import type { OrbitEntityContext } from "@/types/orbit";

/** Hard cap on the raw request body for /api/aria. */
export const ARIA_MAX_BODY_BYTES = 128_000;

const shortString = z.string().max(200);

/**
 * Client-supplied Orbit entity context. Ids in here are only hints: every write
 * that uses one is checked by assertOwnedDoc in the mutation engine.
 */
export const OrbitEntityContextSchema = z
  .object({
    activeMealSlot: shortString.nullable(),
    activeMealId: shortString.nullable(),
    activeWorkoutId: shortString.nullable(),
    activeWorkoutName: shortString.nullable(),
    activeExerciseId: shortString.nullable(),
    activeExerciseName: shortString.nullable(),
    activeExerciseIndex: z.number().int().min(0).max(500).nullable(),
    activeTaskId: shortString.nullable(),
    activeTaskTitle: z.string().max(500).nullable(),
    activeTaskTime: shortString.nullable(),
    activePlanId: shortString.nullable(),
    activeHabitType: z.enum(["hydration", "steps", "journal", "reading"]).nullable(),
    activeSprintId: shortString.nullable(),
    activeSprintDay: z.number().int().min(0).max(1000).nullable(),
    awaitingParam: shortString.nullable(),
    partialIntent: z.string().max(4_000).nullable(),
  })
  .partial()
  // Treat null like "not set" so downstream code only sees string | undefined.
  .transform((ctx) =>
    Object.fromEntries(Object.entries(ctx).filter(([, v]) => v !== null && v !== undefined))
  )
  .pipe(z.custom<OrbitEntityContext>());

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(8_000),
});

export const AriaRequestSchema = z.object({
  message: z.string().max(8_000).nullish(),
  messages: z.array(MessageSchema).max(60).nullish(),
  mode: z.string().max(40).nullish(),
  clientDate: z.string().max(40).nullish(),
  timezone: z.string().max(60).nullish(),
  activeContext: OrbitEntityContextSchema.nullish(),
  // Display-only summaries computed on the client. Kept opaque, bounded by the body cap.
  dietContext: z.any().optional(),
  workoutContext: z.any().optional(),
  taskContext: z.any().optional(),
});

export type AriaRequest = z.infer<typeof AriaRequestSchema>;

export type ParseAriaResult =
  | { ok: true; data: AriaRequest }
  | { ok: false; status: 400 | 413; error: string };

export function parseAriaRequestBody(raw: string): ParseAriaResult {
  if (new TextEncoder().encode(raw).length > ARIA_MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: "Request too large" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
  const parsed = AriaRequestSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, status: 400, error: "Invalid request" };
  }
  return { ok: true, data: parsed.data };
}
