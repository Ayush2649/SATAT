import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { adminDb } from "@/lib/firebaseAdmin";
import { isHealthSensitive } from "@/lib/health/sensitivity";
import { checkRateLimit } from "@/lib/onboarding/rateLimit";
import { isOnboardingTemplate } from "@/lib/workouts/classification";
import { composeStarterWorkout, generateWorkoutTemplateDocs } from "@/lib/workouts/composition";
import type { UserProfileDocument, WorkoutTemplate } from "@/types";

export const maxDuration = 30;

const Body = z
  .object({
    workoutFocus: z.enum(["balanced", "upper", "lower", "core"]),
    workoutDaysPerWeek: z.number().int().min(2).max(5),
    availableTrainingTimeMinutes: z.enum(["<20", "20-30", "30-45", "45-60", "60+"]),
    equipmentAccess: z.enum(["commercial_gym", "home_dumbbells", "bodyweight_only"]),
    trainingExperience: z.enum(["beginner", "intermediate", "advanced"]),
  })
  .strict();

/**
 * Rebuilds the caller's own workout plan from the choices in Your plan on Train.
 * Only for people who already have a plan: setup leaves it out for health reasons,
 * and this must not bring it back. Workouts saved by the user are never touched.
 */
export async function POST(req: NextRequest) {
  const userId = getUserKey(await getServerSession(authOptions));
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rateLimit = checkRateLimit(`workout_plan_${userId}`, 10);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    const profileRef = adminDb.collection("userProfiles").doc(userId);
    const templates = adminDb.collection("workoutTemplates");
    const [profileSnap, templatesSnap] = await Promise.all([
      profileRef.get(),
      templates.where("userId", "==", userId).get(),
    ]);
    const profile = profileSnap.exists ? (profileSnap.data() as UserProfileDocument) : null;
    if (!profile?.workoutPlanAssignment || isHealthSensitive(profile)) {
      return NextResponse.json({ error: "No plan to change" }, { status: 409 });
    }

    const assignment = composeStarterWorkout({ userId, includeWorkouts: true, ...body.data });
    if (!assignment) return NextResponse.json({ error: "No plan to change" }, { status: 409 });
    const b = profile.baseline;
    const docs = generateWorkoutTemplateDocs({
      userId,
      ...body.data,
      workoutDaysPerWeek: assignment.daysPerWeek,
      focusGoal: b?.focusGoal,
      biologicalSex: b?.biologicalSex ?? null,
      age: b?.age ?? null,
      weightKg: b?.weightKg ?? null,
      heightCm: b?.heightCm ?? null,
    });

    const batch = adminDb.batch();
    batch.set(
      profileRef,
      { baseline: body.data, workoutPlanAssignment: assignment, updatedAt: Date.now() },
      { merge: true },
    );
    const keep = new Set(docs.map((d) => d.id));
    for (const doc of templatesSnap.docs) {
      const tpl = { ...(doc.data() as WorkoutTemplate), id: doc.id };
      if (isOnboardingTemplate(tpl, null, userId) && !keep.has(doc.id)) batch.delete(doc.ref);
    }
    for (const tpl of docs) batch.set(templates.doc(tpl.id), tpl);
    await batch.commit();

    return NextResponse.json({ ok: true, assignment, templates: docs });
  } catch (error: any) {
    console.error("[workouts/plan] Save failed:", error?.code ?? "unknown");
    return NextResponse.json({ error: "Failed to save. Please try again." }, { status: 500 });
  }
}
