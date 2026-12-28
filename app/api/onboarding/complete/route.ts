import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import admin, { adminDb } from "@/lib/firebaseAdmin";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { OnboardingCompletePayloadSchema } from "@/lib/onboarding/validation";
import {
  QUESTIONNAIRE_VERSION,
  FORMULA_VERSION,
  NUTRITION_POLICY_VERSION,
  POLICY_LIMITS,
} from "@/lib/onboarding/constants";
import {
  calculateNutritionTargets,
  toCanonicalComputedTargets,
} from "@/lib/nutrition/calculations";
import {
  composeStarterWorkout,
  generateWorkoutTemplateDocs,
} from "@/lib/workouts/composition";
import type { WorkoutFocus } from "@/lib/workouts/planBuilder";
import { isOnboardingTemplate } from "@/lib/workouts/classification";
import type { WorkoutTemplate } from "@/types";
import { checkRateLimit } from "@/lib/onboarding/rateLimit";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = getUserKey(session);

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Rate limit: 5 requests / min
  const rateLimit = checkRateLimit(`complete_${userId}`, 5);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Check underage eligibility block explicitly
  if (
    body?.baseline?.age !== undefined &&
    body?.baseline?.age !== null &&
    body.baseline.age < POLICY_LIMITS.MIN_ADULT_AGE
  ) {
    return NextResponse.json(
      {
        error: "adult_onboarding_eligibility_block",
        message:
          "Satat is designed and calibrated for adult metabolic baselines. During adolescence, growth requires guidance from a pediatrician or registered sports dietitian.",
      },
      { status: 422 }
    );
  }

  // Validate complete payload
  const parseResult = OnboardingCompletePayloadSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parseResult.error.format() },
      { status: 400 }
    );
  }

  const payload = parseResult.data;
  const { baseline, healthScreening, consentGivenAt, consentVersion } = payload;

  // In-memory Health Evaluation (RAW ANSWERS DISCARDED IMMEDIATELY)
  const conditions = healthScreening.selectedConditions;
  const isNone = conditions.includes("none");
  const healthSensitivityMode = !isNone;
  const hasPhysicalInjury = conditions.includes("physical_injury");
  const withholdNutritionDueToHealth = conditions.some((c) =>
    ["pregnant_breastfeeding", "diabetes", "cardiovascular", "disordered_eating"].includes(c)
  );

  // Pure Deterministic Calculations
  const targets = calculateNutritionTargets({
    focusGoal: baseline.focusGoal,
    heightCm: baseline.heightCm ?? null,
    weightKg: baseline.weightKg ?? null,
    age: baseline.age ?? null,
    biologicalSex: baseline.biologicalSex ?? null,
    activityLevel: baseline.activityLevel ?? null,
    paceTier: baseline.paceTier ?? null,
    healthSensitivityMode,
    withholdNutritionDueToHealth,
  });

  // Starter Workout Composition
  const workoutPlan = composeStarterWorkout({
    userId,
    includeWorkouts: baseline.includeWorkouts,
    workoutDaysPerWeek: baseline.workoutDaysPerWeek ?? null,
    availableTrainingTimeMinutes: baseline.availableTrainingTimeMinutes ?? null,
    trainingExperience: baseline.trainingExperience ?? null,
    equipmentAccess: baseline.equipmentAccess ?? null,
    healthSensitivityMode,
    hasPhysicalInjury,
  });

  const now = Date.now();
  const batch = adminDb.batch();

  // 1. Atomic Profile Document Write
  const profileRef = adminDb.collection("userProfiles").doc(userId);
  let profileCreatedAt = now;
  // Set only by /api/onboarding/acknowledge-advisory, after the user taps "I understand".
  // An earlier acknowledgement is kept; one we could not read is left untouched.
  let acknowledgement: { advisoryAcknowledgedAt?: number | null } = {};
  // Chosen on Train, not asked in setup, so running the setup again keeps it.
  let workoutFocus: WorkoutFocus | null = null;
  try {
    if (typeof profileRef?.get === "function") {
      const profileSnap = await profileRef.get();
      const existingData = profileSnap?.data?.();
      if (profileSnap?.exists && typeof existingData?.createdAt === "number") {
        profileCreatedAt = existingData.createdAt;
      }
      workoutFocus = existingData?.baseline?.workoutFocus ?? null;
      const earlier = existingData?.safety?.advisoryAcknowledgedAt;
      acknowledgement = { advisoryAcknowledgedAt: typeof earlier === "number" ? earlier : null };
    }
  } catch (err: any) {
    // Fall back to now
  }

  batch.set(
    profileRef,
    {
      userId,
      questionnaireVersion: QUESTIONNAIRE_VERSION,
      formulaVersion: FORMULA_VERSION,
      nutritionPolicyVersion: NUTRITION_POLICY_VERSION,
      consentVersion,
      consentGivenAt,
      completedAt: now,
      lastStepCompleted: "step_9_reveal",
      baseline: {
        focusGoal: baseline.focusGoal,
        heightCm: baseline.heightCm ?? null,
        weightKg: baseline.weightKg ?? null,
        age: baseline.age ?? null,
        biologicalSex: baseline.biologicalSex ?? null,
        targetWeightKg: baseline.targetWeightKg ?? null,
        paceTier: baseline.paceTier ?? null,
        activityLevel: baseline.activityLevel ?? null,
        dietaryPattern: baseline.dietaryPattern ?? null,
        foodAvoidances: baseline.foodAvoidances ?? [],
        includeWorkouts: baseline.includeWorkouts,
        workoutDaysPerWeek: baseline.workoutDaysPerWeek ?? null,
        availableTrainingTimeMinutes: baseline.availableTrainingTimeMinutes ?? null,
        preferredTrainingWindow: baseline.preferredTrainingWindow ?? null,
        trainingExperience: baseline.trainingExperience ?? null,
        equipmentAccess: baseline.equipmentAccess ?? null,
        // Only written when answered, so editing the setup later never wipes it (merge write).
        ...(baseline.heardFrom ? { heardFrom: baseline.heardFrom } : {}),
        ...(baseline.setupRating ? { setupRating: baseline.setupRating } : {}),
      },
      safety: {
        healthSensitivityMode,
        ...acknowledgement,
      },
      computedTargets: toCanonicalComputedTargets(targets),
      workoutPlanAssignment: workoutPlan,
      draft: admin.firestore.FieldValue.delete(),
      createdAt: profileCreatedAt,
      updatedAt: now,
    },
    { merge: true }
  );

  // 2. Macro Goals Store Write (Only if targetCalories calculated, otherwise clean up)
  const macroRef = adminDb.collection("macroGoals").doc(userId);
  if (targets.targetCalories !== null && targets.nutritionStatus === "calculated") {
    batch.set(
      macroRef,
      {
        calories: targets.targetCalories,
        proteinG: targets.proteinGrams ?? 0,
        carbsG: targets.carbGrams ?? 0,
        fatG: targets.fatGrams ?? 0,
      },
      { merge: true }
    );
  } else {
    batch.delete(macroRef);
  }

  // 3. Initial Bodyweight Log (Deterministic ID for idempotence)
  if (baseline.weightKg !== null && baseline.weightKg !== undefined) {
    const todayDate = new Date().toISOString().split("T")[0];
    const bwRef = adminDb.collection("bodyweight").doc(`initial_${userId}_${todayDate}`);
    batch.set(
      bwRef,
      {
        userId,
        date: todayDate,
        weightKg: baseline.weightKg,
        createdAt: now,
      },
      { merge: true }
    );
  }

  // 4. Starter Workout Template Assignment & Obsolete Cleanup (§5, §13)
  let existingTemplatesSnap: any = null;
  try {
    const colRef = adminDb.collection("workoutTemplates");
    if (typeof colRef?.where === "function") {
      existingTemplatesSnap = await colRef.where("userId", "==", userId).get();
    }
  } catch (err: any) {
    // If query fails, continue safely
  }

  const newTemplateIds = new Set<string>();
  let templateDocs: WorkoutTemplate[] = [];

  if (
    workoutPlan &&
    baseline.includeWorkouts &&
    baseline.equipmentAccess
  ) {
    templateDocs = generateWorkoutTemplateDocs({
      userId,
      equipmentAccess: baseline.equipmentAccess,
      trainingExperience: baseline.trainingExperience ?? "beginner",
      availableTrainingTimeMinutes: baseline.availableTrainingTimeMinutes ?? null,
      workoutDaysPerWeek: workoutPlan.daysPerWeek,
      focusGoal: baseline.focusGoal,
      biologicalSex: baseline.biologicalSex ?? null,
      age: baseline.age ?? null,
      weightKg: baseline.weightKg ?? null,
      heightCm: baseline.heightCm ?? null,
      workoutFocus,
    });
    for (const tpl of templateDocs) {
      newTemplateIds.add(tpl.id);
    }
  }

  // Delete obsolete onboarding templates without touching custom templates
  if (existingTemplatesSnap && Array.isArray(existingTemplatesSnap.docs)) {
    for (const doc of existingTemplatesSnap.docs) {
      const tpl = doc.data() as WorkoutTemplate;
      if (isOnboardingTemplate(tpl, null, userId)) {
        if (!newTemplateIds.has(tpl.id)) {
          batch.delete(doc.ref);
        }
      }
    }
  }

  // Write new starter templates
  for (const tpl of templateDocs) {
    const tplRef = adminDb.collection("workoutTemplates").doc(tpl.id);
    batch.set(tplRef, tpl, { merge: true });
  }

  // 5. Preferred Reminder Time (if provided)
  if (baseline.preferredTrainingWindow && baseline.preferredTrainingWindow !== "flexible") {
    const reminderTime =
      baseline.preferredTrainingWindow === "morning"
        ? "07:00"
        : baseline.preferredTrainingWindow === "afternoon"
        ? "12:30"
        : "18:00";

    const notifRef = adminDb.collection("notificationPrefs").doc(userId);
    batch.set(
      notifRef,
      {
        workoutReminders: true,
        workoutTime: reminderTime,
      },
      { merge: true }
    );
  }

  try {
    await batch.commit();

    return NextResponse.json({
      ok: true,
      systemRhythm: {
        focusGoal: baseline.focusGoal,
        nutritionStatus: targets.nutritionStatus,
        targetCalories: targets.targetCalories,
        proteinGrams: targets.proteinGrams,
        carbGrams: targets.carbGrams,
        fatGrams: targets.fatGrams,
        healthSensitivityMode,
      },
      starterRoutine: workoutPlan
        ? {
            name: workoutPlan.planName,
            templateIds: workoutPlan.templateIds,
          }
        : null,
    });
  } catch (error: any) {
    console.error("[onboarding/complete] Error during atomic commit:", error?.message);
    return NextResponse.json({ error: "Failed to complete onboarding" }, { status: 500 });
  }
}

