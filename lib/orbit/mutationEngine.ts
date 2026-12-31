// lib/orbit/mutationEngine.ts
/**
 * SATAT Universal Orbit Tool Calling, CRUD Mutation & Contextual Suggestion Engine
 * Across All Editable Domains:
 * 1. Workouts & Exercises (Training Studio)
 * 2. Tasks & Schedules (Execution Studio / Plans)
 * 3. Meals & Macros (Fuel Studio)
 * 4. Daily Non-Negotiable Rituals & Habits (Hydration, Steps, Journal)
 * 5. Sprints & Study Milestones (60-Day Placement Sprint / LeetCode Trackers)
 */

import { followUps, onTopicOnly } from "@/lib/orbit/suggestions";
import type { CardioLog } from "@/types";
import { cardioActivity, cardioDetail, readDistanceKm, readMinutes } from "@/lib/workouts/cardio";
import { adminDb } from "@/lib/firebaseAdmin";
import { cleanDate } from "@/lib/health/steps";
import { addManualSteps } from "@/lib/health/stepsStore";
import { readDayWater, saveDayHabits } from "@/lib/health/waterStore";
import type { MealEntry, MealMacros, WorkoutSession, Task } from "@/types";
import type {
  OrbitEntityContext,
  OrbitSuggestedAction,
  OrbitActionExecuted,
  OrbitActionType,
} from "@/types/orbit";

// ── Types & Parameter Schemas ─────────────────────────────────────────────────

/**
 * Thrown when a mutation targets a document the user does not own, or that does
 * not exist. Both cases share one message so ids cannot be probed.
 */
export class OrbitOwnershipError extends Error {
  constructor(collection: string) {
    super(`No matching ${collection} entry found for this account`);
    this.name = "OrbitOwnershipError";
  }
}

/**
 * The Admin SDK bypasses Firestore rules, and document ids here can come from
 * the LLM or from client-supplied Orbit context. Every write to a caller-supplied
 * id must go through this check first.
 */
export async function assertOwnedDoc(
  collection: "meals" | "workouts" | "tasks" | "habits",
  docId: string,
  userId: string
): Promise<Record<string, any>> {
  if (!docId || typeof docId !== "string" || docId.includes("/")) {
    throw new OrbitOwnershipError(collection);
  }
  const snap = await adminDb.collection(collection).doc(docId).get();
  const data = snap.exists ? (snap.data() as Record<string, any> | undefined) : undefined;
  if (!data || data.userId !== userId) {
    throw new OrbitOwnershipError(collection);
  }
  return data;
}

/** Fields an Orbit patch may never change. */
function withoutProtectedFields<T extends Record<string, any>>(patch: T): T {
  const { userId: _u, id: _i, createdAt: _c, ...rest } = patch;
  return rest as T;
}

export interface DietItemInput {
  name: string;
  portion?: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fats?: number;
  fiber?: number;
}

export interface UpsertDietParams {
  userId: string;
  date?: string; // YYYY-MM-DD
  mealType: string; // "breakfast" | "lunch" | "dinner" | "snack"
  items: DietItemInput[];
  mealName?: string;
  macros?: Partial<MealMacros>;
}

export interface ModifyDietParams {
  userId: string;
  entryId?: string;
  date?: string;
  updates: {
    name?: string;
    macros?: Partial<MealMacros>;
    items?: DietItemInput[];
  };
}

export interface DeleteDietParams {
  userId: string;
  entryId?: string;
  mealType?: string;
  date?: string;
}

export interface WorkoutSetInput {
  setNumber?: number;
  reps: number;
  weight?: number;
  unit?: "kg" | "lbs" | "bodyweight" | "km" | "miles";
  completed?: boolean;
  durationSeconds?: number;
  distance?: number;
  distanceUnit?: string;
}

export interface StartWorkoutParams {
  userId: string;
  routineTitle: string;
  date?: string;
}

export interface UpdateWorkoutParams {
  userId: string;
  sessionId?: string;
  date?: string;
  exerciseName?: string;
  exerciseId?: string;
  exerciseIndex?: number;
  setIndex?: number;
  repDelta?: number;
  isAppendSet?: boolean;
  sets: WorkoutSetInput[];
}

export interface AddExerciseParams {
  userId: string;
  sessionId?: string;
  date?: string;
  exerciseName: string;
  movementType?: "strength" | "isometric" | "cardio" | "calisthenics";
  distance?: number;
  distanceUnit?: string;
  durationSeconds?: number;
  /** Correct today's entry for the same cardio instead of adding another. */
  replace?: boolean;
  sets: WorkoutSetInput[];
}

export interface DeleteExerciseParams {
  userId: string;
  sessionId?: string;
  date?: string;
  exerciseName?: string;
  exerciseIndex?: number;
}

export interface CompleteWorkoutParams {
  userId: string;
  sessionId?: string;
  date?: string;
  durationMinutes?: number;
}

export interface CreateTaskParams {
  userId: string;
  title: string;
  durationMinutes?: number;
  scheduledTime?: string;
  dueDate?: string;
  priority?: "low" | "medium" | "high";
}

export interface RescheduleTaskParams {
  userId: string;
  taskId?: string;
  taskTitle?: string;
  scheduledTime: string;
  dueDate?: string;
}

export interface CompleteTaskParams {
  userId: string;
  taskId?: string;
  taskTitle?: string;
}

export interface DeleteTaskParams {
  userId: string;
  taskId?: string;
  taskTitle?: string;
  scheduledTime?: string;
}

export interface ModifyPlanParams {
  userId: string;
  planId?: string;
  title?: string;
  dueDate?: string;
  status?: "pending" | "completed";
  priority?: "low" | "medium" | "high";
  updates?: Record<string, any>;
}

export interface LogRitualParams {
  userId: string;
  ritualType: "hydration" | "steps" | "journal" | "hydration_and_steps";
  amountMl?: number;
  steps?: number;
  reflection?: string;
  date?: string;
}

export interface UpdateSprintParams {
  userId: string;
  platform?: string;
  problems?: string[];
  topic?: string;
  count?: number;
  sprintDay?: number;
  date?: string;
}

export interface ParsedMutation {
  type: OrbitActionType;
  domain: "meals" | "workouts" | "tasks" | "rituals" | "sprints";
  params: any;
}

export interface ClarificationResult {
  type: "CLARIFICATION_NEEDED";
  domain: "workouts" | "tasks" | "meals";
  missingParam: "sets" | "time" | "duration" | "exerciseName" | "title";
  clarificationMessage: string;
  suggestedActions: OrbitSuggestedAction[];
  updatedContext: OrbitEntityContext;
  params?: Record<string, any>;
}

export type ParseMutationResult = ParsedMutation | ClarificationResult | null;

// ── Time & String Helpers ─────────────────────────────────────────────────────

export function parseTimeString(timeStr: string): string {
  const clean = timeStr.trim().toLowerCase();
  const match = clean.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return "17:00";
  let hours = parseInt(match[1], 10);
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const meridiem = match[3]?.toLowerCase();

  if (meridiem === "pm" && hours < 12) hours += 12;
  if (meridiem === "am" && hours === 12) hours = 0;

  const hh = hours.toString().padStart(2, "0");
  const mm = minutes.toString().padStart(2, "0");
  return `${hh}:${mm}`;
}

export function safeMacro(val: any): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

export function safeReps(val: any, defaultReps: number = 10): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : defaultReps;
}

export function safeWeight(val: any): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : 0;
}

export function safeDuration(val: any, defaultDuration: number = 25): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : defaultDuration;
}

// ── Macro Estimation Heuristics for Indian Food & Common Items ─────────────────

export function estimateMacrosForDish(rawName: string, portion?: string): MealMacros {
  const text = `${portion ?? ""} ${rawName}`.toLowerCase();

  // 1. Grams of Rice (e.g. "400g rice" -> 400 * 1.3 kcal/g = 520 kcal)
  const riceGramMatch = text.match(/(\d+)\s*g(?:rams?)?\s+(?:of\s+)?(?:white\s+|brown\s+|basmati\s+|steamed\s+)?rice/i);
  if (riceGramMatch) {
    const grams = parseFloat(riceGramMatch[1]) || 400;
    const factor = grams / 100;
    return {
      calories: Math.round(130 * factor),
      proteinG: Math.round(2.7 * factor),
      carbsG: Math.round(28 * factor),
      fatG: Math.round(0.3 * factor),
    };
  }

  if (/\brice\b/i.test(text) && !/\bcauliflower\b/i.test(text)) {
    return { calories: 195, proteinG: 4, carbsG: 42, fatG: 0.5 };
  }

  // 2. Chapatis / Roti (e.g. "3 chapatis" -> ~104 kcal, 3g protein, 18g carbs, 2.5g fat each)
  const chapatiCountMatch = text.match(/(\d+)\s*(?:chapatis?|rotis?|phulkas?)/i);
  if (chapatiCountMatch) {
    const count = parseInt(chapatiCountMatch[1], 10) || 1;
    return {
      calories: Math.round(count * 104),
      proteinG: Math.round(count * 3.1),
      carbsG: Math.round(count * 18),
      fatG: Math.round(count * 2.3),
    };
  }

  if (/\b(chapati|roti|phulka)\b/i.test(text)) {
    return { calories: 104, proteinG: 3, carbsG: 18, fatG: 2.3 };
  }

  // 3. Salad (e.g. cucumber, tomato, onion mix ~ 50 kcal)
  if (/\bsalad\b/i.test(text) || /\bcucumber\b/i.test(text)) {
    return { calories: 50, proteinG: 2, carbsG: 9, fatG: 0.5, fiberG: 3 };
  }

  // 4. Eggs (e.g. "2 boiled eggs" -> 74 kcal, 6.3g protein each)
  const eggCountMatch = text.match(/(\d+)\s*(?:boiled\s+)?eggs?/i);
  if (eggCountMatch) {
    const count = parseInt(eggCountMatch[1], 10) || 1;
    return {
      calories: Math.round(count * 74),
      proteinG: Math.round(count * 6.3),
      carbsG: Math.round(count * 0.6),
      fatG: Math.round(count * 5.0),
    };
  }

  if (/\beggs?\b/i.test(text)) {
    return { calories: 74, proteinG: 6, carbsG: 1, fatG: 5 };
  }

  // 5. Paneer / Paneer Vegetables (e.g. "yellow paneer fried vegetables" ~ 320 kcal, 16g protein)
  if (/\bpaneer\b/i.test(text)) {
    return { calories: 320, proteinG: 16, carbsG: 12, fatG: 22 };
  }

  // 6. Dal / Lentils (e.g. "dal tadka", "yellow dal" ~ 180 kcal, 9g protein, 24g carbs, 5g fat)
  if (/\bdal\b/i.test(text) || /\blentils?\b/i.test(text)) {
    return { calories: 180, proteinG: 9, carbsG: 24, fatG: 5, fiberG: 4 };
  }

  // 7. Chicken Breast (e.g. "chicken breast", "grilled chicken" ~ 220 kcal, 38g protein, 0g carbs, 4g fat)
  if (/\bchicken\b/i.test(text)) {
    return { calories: 220, proteinG: 38, carbsG: 0, fatG: 4 };
  }

  // 8. Unsweetened Black/Green Tea & Black Coffee
  if (/\b(black|green|herbal|lemon|iced)\s*(tea|chai|coffee)\b/i.test(text)) {
    return { calories: 5, proteinG: 0, carbsG: 1, fatG: 0 };
  }

  // 9. Indian Chai / Milk Tea / Coffee
  if (/\b(tea|chai|coffee|latte|cappuccino|espresso)\b/i.test(text)) {
    return { calories: 65, proteinG: 2, carbsG: 9, fatG: 2 };
  }

  // 10. Yoghurt / Yogurt / Curd / Dahi / Raita
  if (/\b(curd|yoghurt|yogurt|dahi|raita)\b/i.test(text)) {
    return { calories: 100, proteinG: 4, carbsG: 6, fatG: 5 };
  }

  // 11. Potato Sabzi / Aloo / Vegetable Sabzi (only when not paneer-based)
  if (/\b(sabzi|sabji|potato|aloo|bhindi|gobi|matar|vegetables?)\b/i.test(text) && !/\bpaneer\b/i.test(text)) {
    return { calories: 150, proteinG: 3, carbsG: 22, fatG: 6, fiberG: 3 };
  }

  // 12. Banana(s)
  const bananaCountMatch = text.match(/(\d+)\s*bananas?\b/i);
  if (bananaCountMatch) {
    const count = parseInt(bananaCountMatch[1], 10) || 1;
    return {
      calories: Math.round(105 * count),
      proteinG: Math.round(1.3 * count),
      carbsG: Math.round(27 * count),
      fatG: Math.round(0.4 * count),
      fiberG: Math.round(3 * count),
    };
  }
  if (/\bbananas?\b/i.test(text)) {
    return { calories: 105, proteinG: 1, carbsG: 27, fatG: 0, fiberG: 3 };
  }

  // 13. Poha / Upma / Uttapam
  if (/\b(poha|upma|uttapam)\b/i.test(text)) {
    return { calories: 250, proteinG: 5, carbsG: 45, fatG: 5, fiberG: 3 };
  }

  // 14. Idli / Dosa
  const idliCountMatch = text.match(/(\d+)\s*idlis?\b/i);
  if (idliCountMatch) {
    const count = parseInt(idliCountMatch[1], 10) || 1;
    return {
      calories: Math.round(65 * count),
      proteinG: Math.round(2 * count),
      carbsG: Math.round(13 * count),
      fatG: Math.round(0.5 * count),
    };
  }
  if (/\b(dosa|idli)\b/i.test(text)) {
    return { calories: 180, proteinG: 5, carbsG: 32, fatG: 4 };
  }

  // 15. Whey / Protein Shake / Mass Gainer
  if (/\b(weight\s+gainer|mass\s+gainer)\b/i.test(text)) {
    return { calories: 380, proteinG: 25, carbsG: 62, fatG: 3 };
  }
  if (/\b(whey|protein\s+shake)\b/i.test(text)) {
    return { calories: 130, proteinG: 24, carbsG: 3, fatG: 2 };
  }

  // 16. Oats / Oatmeal / Porridge / Muesli
  if (/\b(oats?|oatmeal|porridge|muesli)\b/i.test(text)) {
    return { calories: 190, proteinG: 7, carbsG: 32, fatG: 4, fiberG: 5 };
  }

  // 17. Milk / Lassi / Buttermilk
  if (/\b(buttermilk|chaas)\b/i.test(text)) {
    return { calories: 45, proteinG: 2, carbsG: 4, fatG: 2 };
  }
  if (/\b(milk|lassi)\b/i.test(text)) {
    return { calories: 120, proteinG: 6, carbsG: 12, fatG: 5 };
  }

  // 18. Toast / Bread / Sandwich
  if (/\b(toast|bread|sandwich)\b/i.test(text)) {
    return { calories: 160, proteinG: 5, carbsG: 28, fatG: 3 };
  }

  // 19. Halwa and similar ghee-and-sugar sweets (one bowl / serving)
  if (/\b(halwa|halva|kheer|payasam|gulab\s+jamun|jalebi|rasgulla|ladoo|laddu|barfi)\b/i.test(text)) {
    return { calories: 300, proteinG: 5, carbsG: 40, fatG: 14 };
  }

  // Default balanced dish estimate
  return { calories: 250, proteinG: 10, carbsG: 30, fatG: 8 };
}

// ── 1. Fuel Studio CRUD Handlers (Meals & Macros) ──────────────────────────────

const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snack"];

/**
 * The model often sends a macros object filled with zeros when it has no numbers.
 * Those are placeholders, not a claim that the meal has 0 kcal, so they are ignored.
 */
function givenMacros(m: any): Record<string, any> | undefined {
  return m && typeof m === "object" && Number(m.calories) > 0 ? m : undefined;
}

/** "Lunch: dal and rice" moved to breakfast becomes "Breakfast: dal and rice". */
function renameForSlot(name: string, slot: string): string {
  const m = /^(breakfast|lunch|dinner|snack)\s*:\s*/i.exec(name || "");
  return m ? `${slot.charAt(0).toUpperCase() + slot.slice(1)}: ${name.slice(m[0].length)}` : name;
}

export async function upsert_diet_entry(params: UpsertDietParams): Promise<{
  mealId: string;
  isNew: boolean;
  meal: MealEntry;
  activeContext: OrbitEntityContext;
}> {
  const { userId, date, mealType, items } = params;
  if (!userId) throw new Error("Missing required userId for upsert_diet_entry");
  const given = givenMacros(params.macros);

  const targetDate = date || new Date().toLocaleDateString("en-CA");
  const normalizedSlot = (mealType || "lunch").toLowerCase();

  let addedCalories = 0;
  let addedProtein = 0;
  let addedCarbs = 0;
  let addedFat = 0;
  let addedFiber = 0;

  const itemNames: string[] = [];

  for (const item of items) {
    itemNames.push(item.name);
    if (
      item.calories !== undefined &&
      item.protein !== undefined &&
      item.carbs !== undefined &&
      item.fats !== undefined
    ) {
      addedCalories += item.calories;
      addedProtein += item.protein;
      addedCarbs += item.carbs;
      addedFat += item.fats;
      if (item.fiber) addedFiber += item.fiber;
    } else {
      const estimated = estimateMacrosForDish(item.name, item.portion);
      addedCalories += item.calories ?? estimated.calories;
      addedProtein += item.protein ?? estimated.proteinG;
      addedCarbs += item.carbs ?? estimated.carbsG;
      addedFat += item.fats ?? estimated.fatG;
      if (item.fiber || estimated.fiberG) {
        addedFiber += item.fiber ?? (estimated.fiberG || 0);
      }
    }
  }

  const snap = await adminDb
    .collection("meals")
    .where("userId", "==", userId)
    .where("date", "==", targetDate)
    .get();

  const userMeals: MealEntry[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  const existingMeal = userMeals.find((m) =>
    (m.mealType || "").toLowerCase() === normalizedSlot ||
    (m.name || "").toLowerCase().includes(normalizedSlot)
  );

  const slotTitle = normalizedSlot.charAt(0).toUpperCase() + normalizedSlot.slice(1);
  const cleanMealName = params.mealName?.trim();

  if (existingMeal) {
    let sanitizedAddition = cleanMealName;
    if (sanitizedAddition) {
      sanitizedAddition = sanitizedAddition.replace(new RegExp(`^(?:${slotTitle}|${normalizedSlot})\\s*:\\s*`, "i"), "").trim();
    }
    const addition = sanitizedAddition || itemNames.join(", ");
    const updatedName = `${existingMeal.name}, ${addition}`;
    const updatedMacros: MealMacros = {
      calories: safeMacro((existingMeal.macros?.calories || 0) + (given?.calories ?? addedCalories)),
      proteinG: safeMacro((existingMeal.macros?.proteinG || 0) + (given?.proteinG ?? addedProtein)),
      carbsG: safeMacro((existingMeal.macros?.carbsG || 0) + (given?.carbsG ?? addedCarbs)),
      fatG: safeMacro((existingMeal.macros?.fatG || 0) + (given?.fatG ?? addedFat)),
      fiberG: safeMacro((existingMeal.macros?.fiberG || 0) + (given?.fiberG ?? addedFiber)),
    };

    await adminDb.collection("meals").doc(existingMeal.id).update({
      name: updatedName,
      macros: updatedMacros,
      mealType: normalizedSlot,
    });

    const updatedMeal: MealEntry = {
      ...existingMeal,
      name: updatedName,
      macros: updatedMacros,
    };

    return {
      mealId: existingMeal.id,
      isNew: false,
      meal: updatedMeal,
      activeContext: {
        activeMealSlot: normalizedSlot,
        activeMealId: existingMeal.id,
      },
    };
  } else {
    let sanitizedMealName = cleanMealName;
    if (sanitizedMealName) {
      sanitizedMealName = sanitizedMealName.replace(new RegExp(`^(?:${slotTitle}|${normalizedSlot})\\s*:\\s*`, "i"), "").trim();
    }
    const newName = sanitizedMealName
      ? `${slotTitle}: ${sanitizedMealName}`
      : `${slotTitle}: ${itemNames.join(", ")}`;
    const newMacros: MealMacros = {
      calories: safeMacro(given?.calories ?? addedCalories),
      proteinG: safeMacro((given?.proteinG ?? given?.protein) ?? addedProtein),
      carbsG: safeMacro((given?.carbsG ?? given?.carbs) ?? addedCarbs),
      fatG: safeMacro((given?.fatG ?? given?.fat ?? given?.fats) ?? addedFat),
      fiberG: safeMacro((given?.fiberG ?? given?.fiber) ?? addedFiber),
    };

    const docData: any = {
      userId,
      date: targetDate,
      name: newName,
      mealType: normalizedSlot,
      macros: newMacros,
      createdAt: Date.now(),
    };

    const docRef = await adminDb.collection("meals").add(docData);
    if (!docRef?.id) {
      throw new Error("Firestore write failed: no meal document ID returned");
    }
    const createdMeal: MealEntry = { id: docRef.id, ...docData };

    return {
      mealId: docRef.id,
      isNew: true,
      meal: createdMeal,
      activeContext: {
        activeMealSlot: normalizedSlot,
        activeMealId: docRef.id,
      },
    };
  }
}

export async function modify_diet_entry(params: ModifyDietParams): Promise<{
  mealId: string;
  status: "success";
  meal?: MealEntry;
}> {
  const { userId, entryId, updates } = params;
  if (!userId) throw new Error("Missing required userId for modify_diet_entry");

  let targetId = entryId;
  let existingData: any = null;

  if (!targetId || targetId === "latest" || ["breakfast", "lunch", "dinner", "snack"].includes(targetId)) {
    const todayStr = params.date || new Date().toLocaleDateString("en-CA");
    const snap = await adminDb
      .collection("meals")
      .where("userId", "==", userId)
      .where("date", "==", todayStr)
      .get();

    const meals: any[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const slot = (targetId || "").toLowerCase();
    const newestFirst = [...meals].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    // A named slot finds the meal in that slot. When nothing is there, the slot was the
    // destination ("log that in breakfast, not lunch"), so the newest meal is the one meant.
    const match =
      (MEAL_SLOTS.includes(slot)
        ? newestFirst.find((m) => (m.mealType || "").toLowerCase() === slot) ??
          newestFirst.find((m) => (m.name || "").toLowerCase().includes(slot))
        : undefined) ?? newestFirst[0];
    targetId = match?.id;
    existingData = match ?? null;
  }

  if (!targetId) {
    throw new Error("No existing meal entry found to modify");
  }
  const ownedMeal = await assertOwnedDoc("meals", targetId, userId);
  existingData = existingData ?? ownedMeal;

  const patch: Record<string, any> = {};
  if (updates.name) patch.name = updates.name;
  const newSlot = String((updates as any).mealType || "").toLowerCase();
  if (MEAL_SLOTS.includes(newSlot) && newSlot !== (existingData?.mealType || "").toLowerCase()) {
    patch.mealType = newSlot;
    patch.name = renameForSlot(patch.name ?? existingData?.name ?? "", newSlot) || patch.name;
    if (!patch.name) delete patch.name;
  }
  if (updates.macros) {
    // With calories given, the whole set is taken as sent (a real 0 g is allowed).
    // Without them, zeros are placeholders: only positive numbers replace what is saved.
    const full = !!givenMacros(updates.macros);
    const pick = (next: any, saved: any) => (full ? next ?? saved : Number(next) > 0 ? next : saved);
    patch.macros = {
      ...(existingData?.macros || {}),
      calories: safeMacro(pick(updates.macros.calories, existingData?.macros?.calories)),
      proteinG: safeMacro(pick(updates.macros.proteinG, existingData?.macros?.proteinG)),
      carbsG: safeMacro(pick(updates.macros.carbsG, existingData?.macros?.carbsG)),
      fatG: safeMacro(pick(updates.macros.fatG, existingData?.macros?.fatG)),
      ...(updates.macros.fiberG !== undefined || existingData?.macros?.fiberG !== undefined
        ? { fiberG: safeMacro(updates.macros.fiberG ?? existingData?.macros?.fiberG) }
        : {}),
    };
  }

  if (Object.keys(patch).length) await adminDb.collection("meals").doc(targetId).update(patch);
  return { mealId: targetId, status: "success" };
}

export async function delete_diet_entry(params: DeleteDietParams): Promise<{
  mealId: string;
  status: "success";
}> {
  const { userId, entryId, mealType, date } = params;
  if (!userId) throw new Error("Missing required userId for delete_diet_entry");

  let targetId = entryId;
  if (!targetId && mealType) {
    const targetDate = date || new Date().toLocaleDateString("en-CA");
    const snap = await adminDb
      .collection("meals")
      .where("userId", "==", userId)
      .where("date", "==", targetDate)
      .get();

    const match = snap.docs.find((d) =>
      ((d.data() as any).name || "").toLowerCase().includes(mealType.toLowerCase())
    );
    if (match) targetId = match.id;
  }

  if (!targetId) {
    throw new Error("Meal entry not found to delete");
  }
  await assertOwnedDoc("meals", targetId, userId);

  const ref = adminDb.collection("meals").doc(targetId);
  if (typeof ref.delete === "function") {
    await ref.delete();
  } else {
    throw new Error("Firestore delete operation not available on meal document");
  }
  return { mealId: targetId, status: "success" };
}

// ── 2. Training Studio CRUD Handlers (Workouts & Exercises) ───────────────────

export async function start_workout_session(params: StartWorkoutParams): Promise<{
  sessionId: string;
  routineTitle: string;
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, routineTitle } = params;
  if (!userId) throw new Error("Missing required userId for start_workout_session");

  const todayStr = params.date || new Date().toLocaleDateString("en-CA");
  const snap = await adminDb
    .collection("workouts")
    .where("userId", "==", userId)
    .where("date", "==", todayStr)
    .get();

  let sessionDoc = snap.docs[0];
  let sessionId = sessionDoc?.id;

  if (sessionId) {
    const patch = {
      title: routineTitle,
      name: routineTitle,
      routineTitle,
      summary: routineTitle,
      status: "in-progress",
      updatedAt: new Date().toISOString(),
    };
    const ref = adminDb.collection("workouts").doc(sessionId);
    if (typeof ref.set === "function") {
      await ref.set(patch, { merge: true });
    } else {
      await ref.update(patch);
    }
  } else {
    const newSession = {
      userId,
      date: todayStr,
      title: routineTitle,
      name: routineTitle,
      routineTitle,
      summary: routineTitle,
      status: "in-progress",
      movements: [],
      exercises: [],
      duration: 45,
      durationMinutes: 45,
      createdAt: Date.now(),
      updatedAt: new Date().toISOString(),
    };
    const ref = await adminDb.collection("workouts").add(newSession);
    if (!ref?.id) {
      throw new Error("Firestore write failed: no workout session ID returned");
    }
    sessionId = ref.id;
  }

  return {
    sessionId,
    routineTitle,
    status: "success",
    activeContext: {
      activeWorkoutId: sessionId,
      activeWorkoutName: routineTitle,
    },
  };
}

export async function update_workout_session(params: UpdateWorkoutParams): Promise<{
  sessionId: string;
  exerciseName: string;
  sets: WorkoutSetInput[];
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, exerciseName = "Workout Exercise", sets, exerciseIndex, repDelta, isAppendSet } = params;
  if (!userId) throw new Error("Missing required userId for update_workout_session");

  const todayStr = params.date || new Date().toLocaleDateString("en-CA");
  const snap = await adminDb
    .collection("workouts")
    .where("userId", "==", userId)
    .get();

  const sessions: any[] = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as any) }))
    .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));

  let session = params.sessionId && params.sessionId !== "latest" && params.sessionId !== "today"
    ? sessions.find((s) => s.id === params.sessionId)
    : sessions.find((s) => s.date === todayStr) || (params.date ? undefined : sessions[0]);

  const normalizedExName = exerciseName.trim();
  const lowerExName = normalizedExName.toLowerCase();

  const isIsometric =
    sets.some((s) => s.durationSeconds && s.durationSeconds > 0) ||
    /\b(plank|side\s+plank|wall\s+sit|dead\s+hang|l-sit|hollow\s+body|hold)\b/i.test(normalizedExName);

  const dur = sets.find((s) => s.durationSeconds)?.durationSeconds || 45;

  const formattedSets = sets.map((s, idx) => ({
    id: `set-${Date.now()}-${idx}`,
    reps: safeReps(s.reps),
    weight: safeWeight(s.weight),
    unit: s.unit ?? (isIsometric ? ("bodyweight" as const) : ("kg" as const)),
    completed: s.completed ?? true,
    ...(s.durationSeconds ? { durationSeconds: safeDuration(s.durationSeconds, 45) } : {}),
  }));

  const movement = isIsometric
    ? {
        id: `movement-${Date.now()}`,
        name: normalizedExName,
        type: "isometric",
        duration: dur,
        durationUnit: "seconds",
        sets: [
          {
            setNumber: 1,
            reps: 1,
            duration: dur,
            durationSeconds: dur,
            weight: 0,
            completed: true,
          },
        ],
        completed: true,
      }
    : {
        id: `movement-${Date.now()}`,
        name: normalizedExName,
        type: "strength",
        sets: sets.map((s, idx) => ({
          setNumber: idx + 1,
          reps: safeReps(s.reps),
          weight: safeWeight(s.weight),
          unit: s.unit || "kg",
          completed: s.completed ?? true,
        })),
        completed: true,
      };

  const newExercise = isIsometric
    ? {
        id: `ex-${Date.now()}`,
        name: normalizedExName,
        type: "isometric",
        duration: dur,
        durationUnit: "seconds",
        sets: formattedSets,
      }
    : {
        id: `ex-${Date.now()}`,
        name: normalizedExName,
        type: "strength",
        sets: formattedSets,
      };

  if (!session) {
    const newSession = {
      userId,
      date: todayStr,
      title: "Daily Workout",
      name: "Daily Workout",
      routineTitle: "Daily Workout",
      status: "in-progress",
      duration: 45,
      durationMinutes: 45,
      movements: [movement],
      exercises: [newExercise],
      createdAt: Date.now(),
      updatedAt: new Date().toISOString(),
    };
    const docRef = await adminDb.collection("workouts").add(newSession);
    if (!docRef?.id) {
      throw new Error("Firestore write failed: no workout session ID returned");
    }
    return {
      sessionId: docRef.id,
      exerciseName: normalizedExName,
      sets,
      status: "success",
      activeContext: {
        activeWorkoutId: docRef.id,
        activeExerciseName: normalizedExName,
        activeExerciseIndex: 0,
      },
    };
  }

  const exercises: any[] = session.exercises || [];
  const movements: any[] = session.movements || [];
  let existingExIndex = -1;

  if (typeof exerciseIndex === "number" && exerciseIndex >= 0 && exerciseIndex < exercises.length) {
    existingExIndex = exerciseIndex;
  } else {
    existingExIndex = exercises.findIndex(
      (e) => (e.name || "").trim().toLowerCase() === lowerExName
    );

    if (existingExIndex === -1 && lowerExName !== "workout exercise") {
      existingExIndex = exercises.findIndex((e) => {
        const n = (e.name || "").toLowerCase();
        return n.includes(lowerExName) || lowerExName.includes(n);
      });
    }

    if (existingExIndex === -1 && lowerExName !== "workout exercise") {
      const tokens = lowerExName.split(/\s+/).filter((t) => t.length > 2);
      if (tokens.length > 0) {
        existingExIndex = exercises.findIndex((e) => {
          const n = (e.name || "").toLowerCase();
          return tokens.every((token) => n.includes(token));
        });
      }
    }
  }

  // If no exercise matched but exercises exist and this is a rep increment or un-named follow-up
  if (existingExIndex === -1 && exercises.length > 0 && (repDelta || lowerExName === "workout exercise")) {
    existingExIndex = 0; // target the active/first exercise
  }

  let targetExName = normalizedExName;
  let finalSets: WorkoutSetInput[] = sets;

  if (existingExIndex !== -1) {
    targetExName = exercises[existingExIndex].name;
    const existingSets = exercises[existingExIndex].sets || [];

    if (repDelta && existingSets.length > 0) {
      // Multi-turn rep increment: "Add 2 more reps"
      const prevSet = existingSets[0];
      const newReps = (prevSet.reps || 10) + repDelta;
      const updatedSets = [
        {
          id: prevSet.id || `set-${Date.now()}`,
          reps: newReps,
          weight: prevSet.weight ?? 0,
          unit: prevSet.unit || "kg",
          completed: true,
        },
      ];
      exercises[existingExIndex].sets = updatedSets;
      finalSets = updatedSets.map((s) => ({
        reps: s.reps,
        weight: s.weight,
        unit: s.unit as any,
        completed: s.completed,
      }));
    } else if (isAppendSet) {
      // Append set: "Add a 4th set of 8 reps with 26kg"
      const newSetObj = {
        id: `set-${Date.now()}-${existingSets.length}`,
        reps: sets[0]?.reps || 10,
        weight: sets[0]?.weight ?? (existingSets[0]?.weight ?? 0),
        unit: sets[0]?.unit || (existingSets[0]?.unit ?? "kg"),
        completed: true,
      };
      exercises[existingExIndex].sets = [...existingSets, newSetObj];
      finalSets = exercises[existingExIndex].sets.map((s: any) => ({
        reps: s.reps,
        weight: s.weight,
        unit: s.unit,
        completed: s.completed,
      }));
    } else {
      const updatedSets = sets.map((s, idx) => {
        const prevSet = existingSets[idx] || existingSets[0];
        const resolvedWeight = s.weight && s.weight > 0 ? s.weight : (prevSet?.weight ?? 0);
        const resolvedUnit = s.unit || prevSet?.unit || "kg";
        return {
          id: `set-${Date.now()}-${idx}`,
          reps: s.reps,
          weight: resolvedWeight,
          unit: resolvedUnit,
          completed: s.completed ?? true,
          ...(s.durationSeconds ? { durationSeconds: s.durationSeconds } : {}),
        };
      });
      exercises[existingExIndex].sets = updatedSets;
      finalSets = updatedSets.map((s) => ({
        reps: s.reps,
        weight: s.weight,
        unit: s.unit as "kg" | "lbs" | "bodyweight",
        completed: s.completed,
        ...(s.durationSeconds ? { durationSeconds: s.durationSeconds } : {}),
      }));
    }

    // Sync corresponding movement
    const movementSets = finalSets.map((s, idx) => ({
      setNumber: idx + 1,
      reps: s.reps,
      weight: s.weight ?? 0,
      unit: s.unit || "kg",
      completed: s.completed ?? true,
      ...(s.durationSeconds ? { duration: s.durationSeconds, durationSeconds: s.durationSeconds } : {}),
    }));

    let mIdx = movements.findIndex((m: any) => (m.name || "").trim().toLowerCase() === lowerExName);
    if (mIdx === -1 && existingExIndex < movements.length) mIdx = existingExIndex;
    if (mIdx !== -1) {
      movements[mIdx].sets = movementSets;
    } else {
      movements.push({
        id: `movement-${Date.now()}`,
        name: targetExName,
        type: isIsometric ? "isometric" : "strength",
        sets: movementSets,
        completed: true,
      });
    }
  } else {
    exercises.push(newExercise);
    movements.push(movement);
  }

  const updatedSessionData: any = {
    exercises,
    movements,
    status: session.status || "in-progress",
    title: session.title || session.name || session.routineTitle || "Daily Workout",
    name: session.name || session.title || session.routineTitle || "Daily Workout",
    duration: session.duration || session.durationMinutes || 45,
    durationMinutes: session.durationMinutes || session.duration || 45,
    updatedAt: new Date().toISOString(),
  };

  const docRef = adminDb.collection("workouts").doc(session.id);
  if (typeof docRef.set === "function") {
    await docRef.set(updatedSessionData, { merge: true });
  } else {
    await docRef.update(updatedSessionData);
  }

  return {
    sessionId: session.id,
    exerciseName: targetExName,
    sets: finalSets,
    status: "success",
    activeContext: {
      activeWorkoutId: session.id,
      activeExerciseName: targetExName,
      activeExerciseIndex: existingExIndex !== -1 ? existingExIndex : exercises.length - 1,
    },
  };
}

/**
 * Cardio is saved the way the Train page and a watch save it: one entry in
 * `cardioLogs`, holding only what the person said. It is never also listed as
 * an exercise, which would show it twice and count its calories as lifting.
 */
async function save_cardio(p: {
  userId: string;
  session: any;
  date: string;
  name: string;
  activity: CardioLog["activity"];
  minutes?: number;
  distanceKm?: number;
  replace?: boolean;
}) {
  const logs: CardioLog[] = p.session?.cardioLogs ?? [];
  const at = p.replace ? logs.map((c) => c.activity).lastIndexOf(p.activity) : -1;
  const before = at >= 0 ? logs[at] : undefined;
  const distanceKm = p.distanceKm ?? before?.distanceKm;
  const entry: CardioLog = {
    id: before?.id ?? `cardio-${Date.now()}-${logs.length}`,
    activity: p.activity,
    durationMinutes: p.minutes ?? before?.durationMinutes ?? 0,
    ...(distanceKm ? { distanceKm } : {}),
  };
  const cardioLogs = before ? logs.map((c, i) => (i === at ? entry : c)) : [...logs, entry];
  const minutes = cardioLogs.reduce((sum, c) => sum + (c.durationMinutes || 0), 0);
  const updatedAt = new Date().toISOString();

  let sessionId: string = p.session?.id;
  if (p.session) {
    const cardioOnly = !p.session.exercises?.length && !p.session.movements?.length;
    await adminDb.collection("workouts").doc(sessionId).set(
      { cardioLogs, updatedAt, ...(cardioOnly ? { duration: minutes, durationMinutes: minutes } : {}) },
      { merge: true },
    );
  } else {
    const ref = await adminDb.collection("workouts").add({
      userId: p.userId, date: p.date, exercises: [], cardioLogs,
      duration: minutes, durationMinutes: minutes, createdAt: Date.now(), updatedAt,
    });
    if (!ref?.id) throw new Error("Firestore write failed: no workout session ID returned");
    sessionId = ref.id;
  }

  return {
    sessionId,
    exerciseName: p.name,
    sets: [] as WorkoutSetInput[],
    cardio: entry,
    status: "success" as const,
    activeContext: { activeWorkoutId: sessionId, activeExerciseName: p.name } as OrbitEntityContext,
  };
}

export async function add_exercise_to_workout(params: AddExerciseParams): Promise<{
  sessionId: string;
  exerciseName: string;
  sets: WorkoutSetInput[];
  cardio?: CardioLog;
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, exerciseName, sets, movementType, distance, distanceUnit } = params;
  if (!userId) throw new Error("Missing required userId for add_exercise_to_workout");

  const todayStr = params.date || new Date().toLocaleDateString("en-CA");
  const snap = await adminDb
    .collection("workouts")
    .where("userId", "==", userId)
    .where("date", "==", todayStr)
    .get();

  let session = snap.docs[0] ? { id: snap.docs[0].id, ...(snap.docs[0].data() as any) } : null;

  const normalizedExName = exerciseName.trim();
  const activity = movementType === "cardio" ? cardioActivity(normalizedExName) : undefined;
  if (activity) {
    return save_cardio({
      userId,
      session,
      date: todayStr,
      name: normalizedExName,
      activity,
      minutes: params.durationSeconds ? Math.max(1, Math.round(params.durationSeconds / 60)) : undefined,
      distanceKm: readDistanceKm(distance, distanceUnit),
      replace: params.replace,
    });
  }

  const isIsometric =
    movementType === "isometric" ||
    sets.some((s) => s.durationSeconds && s.durationSeconds > 0) ||
    /\b(plank|side\s+plank|wall\s+sit|dead\s+hang|l-sit|hollow\s+body|hold)\b/i.test(normalizedExName);

  const isCalisthenics =
    movementType === "calisthenics" ||
    /\b(skipping|skip\s*rope|jump\s*rope|pull\s*ups?|chin\s*ups?|push\s*ups?|dips?|crunches|burpees|jumping\s*jacks?)\b/i.test(normalizedExName);

  const dur = sets.find((s) => s.durationSeconds)?.durationSeconds || (params.durationSeconds ? params.durationSeconds : 45);

  let movement: any;
  let newExercise: any;

  if (isCalisthenics) {
    const formattedSets = sets.map((s, idx) => ({
      id: `set-${Date.now()}-${idx}`,
      reps: s.reps ?? 15,
      weight: 0,
      unit: "bodyweight" as const,
      completed: s.completed ?? true,
    }));

    movement = {
      id: `movement-${Date.now()}`,
      name: normalizedExName,
      type: "calisthenics",
      sets: sets.map((s, idx) => ({
        setNumber: idx + 1,
        reps: s.reps ?? 15,
        weight: 0,
        unit: "bodyweight",
        completed: true,
      })),
      completed: true,
    };

    newExercise = {
      id: `ex-${Date.now()}`,
      name: normalizedExName,
      type: "calisthenics",
      sets: formattedSets,
    };
  } else if (isIsometric) {
    movement = {
      id: `movement-${Date.now()}`,
      name: normalizedExName,
      type: "isometric",
      duration: dur,
      durationUnit: "seconds",
      sets: [
        {
          setNumber: 1,
          reps: 1,
          duration: dur,
          durationSeconds: dur,
          weight: 0,
          completed: true,
        },
      ],
      completed: true,
    };

    newExercise = {
      id: `ex-${Date.now()}`,
      name: normalizedExName,
      type: "isometric",
      duration: dur,
      durationUnit: "seconds",
      sets: [
        {
          id: `set-${Date.now()}-0`,
          reps: 1,
          weight: 0,
          unit: "bodyweight" as const,
          completed: true,
          durationSeconds: dur,
        },
      ],
    };
  } else {
    const formattedSets = sets.map((s, idx) => ({
      id: `set-${Date.now()}-${idx}`,
      reps: s.reps ?? 10,
      weight: s.weight ?? 0,
      unit: s.unit ?? "kg",
      completed: s.completed ?? true,
      ...(s.durationSeconds ? { durationSeconds: s.durationSeconds } : {}),
    }));

    movement = {
      id: `movement-${Date.now()}`,
      name: normalizedExName,
      type: "strength",
      sets: sets.map((s, idx) => ({
        setNumber: idx + 1,
        reps: s.reps ?? 10,
        weight: s.weight ?? 0,
        unit: s.unit || "kg",
        completed: s.completed ?? true,
      })),
      completed: true,
    };

    newExercise = {
      id: `ex-${Date.now()}`,
      name: normalizedExName,
      type: "strength",
      sets: formattedSets,
    };
  }

  if (!session) {
    const newSession: any = {
      userId,
      date: todayStr,
      title: "Daily Workout",
      name: "Daily Workout",
      routineTitle: "Daily Workout",
      status: "in-progress",
      duration: 45,
      durationMinutes: 45,
      movements: [movement],
      exercises: [newExercise],
      cardioLogs: [],
      createdAt: Date.now(),
      updatedAt: new Date().toISOString(),
    };
    const ref = await adminDb.collection("workouts").add(newSession);
    if (!ref?.id) {
      throw new Error("Firestore write failed: no workout session ID returned");
    }
    return {
      sessionId: ref.id,
      exerciseName: normalizedExName,
      sets,
      status: "success",
      activeContext: {
        activeWorkoutId: ref.id,
        activeExerciseName: normalizedExName,
        activeExerciseIndex: 0,
      },
    };
  }

  const existingExercises = session.exercises || [];
  const existingMovements = session.movements || [];

  const exercises = [...existingExercises, newExercise];
  const movements = [...existingMovements, movement];

  const updatedSessionData: any = {
    exercises,
    movements,
    status: session.status || "in-progress",
    title: session.title || session.name || session.routineTitle || "Daily Workout",
    name: session.name || session.title || session.routineTitle || "Daily Workout",
    duration: session.duration || session.durationMinutes || 45,
    durationMinutes: session.durationMinutes || session.duration || 45,
    updatedAt: new Date().toISOString(),
  };

  if (!session?.id) {
    throw new Error("Firestore update failed: workout session has no ID");
  }
  const docRef = adminDb.collection("workouts").doc(session.id);
  if (typeof docRef.set === "function") {
    await docRef.set(updatedSessionData, { merge: true });
  } else {
    await docRef.update(updatedSessionData);
  }

  return {
    sessionId: session.id,
    exerciseName: normalizedExName,
    sets,
    status: "success",
    activeContext: {
      activeWorkoutId: session.id,
      activeExerciseName: normalizedExName,
      activeExerciseIndex: exercises.length - 1,
    },
  };
}

export async function delete_exercise_from_workout(params: DeleteExerciseParams): Promise<{
  sessionId: string;
  exerciseName?: string;
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, exerciseName } = params;
  const todayStr = params.date || new Date().toLocaleDateString("en-CA");
  const snap = await adminDb
    .collection("workouts")
    .where("userId", "==", userId)
    .where("date", "==", todayStr)
    .get();

  const sessionDoc = snap.docs[0];
  if (!sessionDoc) throw new Error("No active workout session found to remove exercise");

  const session = sessionDoc.data() as any;
  const exercises: any[] = session.exercises || [];
  const movements: any[] = session.movements || [];
  const lower = (exerciseName || "").toLowerCase();

  const filteredExercises = exercises.filter((e) => !(e.name || "").toLowerCase().includes(lower));
  const filteredMovements = movements.filter((m) => !(m.name || "").toLowerCase().includes(lower));
  const activity = cardioActivity(exerciseName || "");
  await adminDb.collection("workouts").doc(sessionDoc.id).update({
    exercises: filteredExercises,
    movements: filteredMovements,
    ...(activity ? { cardioLogs: (session.cardioLogs || []).filter((c: any) => c.activity !== activity) } : {}),
    updatedAt: new Date().toISOString(),
  });

  return {
    sessionId: sessionDoc.id,
    exerciseName,
    status: "success",
    activeContext: {
      activeWorkoutId: sessionDoc.id,
    },
  };
}

export async function complete_workout_session(params: CompleteWorkoutParams): Promise<{
  sessionId: string;
  status: "success";
}> {
  const { userId, sessionId } = params;
  const todayStr = params.date || new Date().toLocaleDateString("en-CA");

  const snap = await adminDb
    .collection("workouts")
    .where("userId", "==", userId)
    .where("date", "==", todayStr)
    .get();

  const targetId = sessionId || snap.docs[0]?.id;
  if (!targetId) throw new Error("No active workout session found to complete");
  await assertOwnedDoc("workouts", targetId, userId);

  await adminDb.collection("workouts").doc(targetId).update({
    completed: true,
    completedAt: Date.now(),
    durationMinutes: safeDuration(params.durationMinutes, 45),
  });

  return { sessionId: targetId, status: "success" };
}

// ── 3. Execution Studio CRUD Handlers (Tasks & Schedules) ─────────────────────

export async function create_task_entry(params: CreateTaskParams): Promise<{
  taskId: string;
  title: string;
  durationMinutes: number;
  scheduledTime: string;
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, title, durationMinutes = 25, scheduledTime = "17:00", priority = "medium" } = params;
  if (!userId) throw new Error("Missing required userId for create_task_entry");

  const cleanTitle = (title || "").trim();
  if (!cleanTitle || /^(?:a\s+)?task$/i.test(cleanTitle)) {
    throw new Error("Task title cannot be empty or generic");
  }

  const todayStr = params.dueDate || new Date().toLocaleDateString("en-CA");
  const safeDur = safeDuration(durationMinutes, 25);
  const validTime = /^\d{2}:\d{2}$/.test(scheduledTime) ? scheduledTime : parseTimeString(scheduledTime);

  const docData = {
    userId,
    title: cleanTitle,
    durationMinutes: safeDur,
    scheduledTime: validTime,
    dueDate: todayStr,
    status: "pending",
    priority,
    createdAt: Date.now(),
    projectId: "default",
    frequency: "daily",
  };

  const ref = await adminDb.collection("tasks").add(docData);
  if (!ref?.id) {
    throw new Error("Firestore write failed: no task ID returned");
  }

  return {
    taskId: ref.id,
    title: cleanTitle,
    durationMinutes: safeDur,
    scheduledTime: validTime,
    status: "success",
    activeContext: {
      activeTaskId: ref.id,
      activeTaskTitle: cleanTitle,
    },
  };
}

export async function reschedule_task_entry(params: RescheduleTaskParams): Promise<{
  taskId: string;
  title: string;
  scheduledTime: string;
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, taskId, taskTitle, scheduledTime } = params;
  if (!userId) throw new Error("Missing required userId for reschedule_task_entry");

  let resolvedId = taskId;
  let targetTitle = taskTitle || "Task";

  if (!resolvedId) {
    const snap = await adminDb
      .collection("tasks")
      .where("userId", "==", userId)
      .get();

    const tasks: any[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (taskTitle) {
      const lower = taskTitle.toLowerCase();
      const match = tasks.find((t) => (t.title || "").toLowerCase().includes(lower));
      if (match) {
        resolvedId = match.id;
        targetTitle = match.title;
      }
    } else if (tasks.length > 0) {
      const latest = tasks.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
      resolvedId = latest.id;
      targetTitle = latest.title;
    }
  }

  if (!resolvedId) {
    throw new Error("No task found to reschedule");
  }

  const validTime = /^\d{2}:\d{2}$/.test(scheduledTime) ? scheduledTime : parseTimeString(scheduledTime);
  await assertOwnedDoc("tasks", resolvedId, userId);
  await adminDb.collection("tasks").doc(resolvedId).update({
    scheduledTime: validTime,
    updatedAt: Date.now(),
  });

  return {
    taskId: resolvedId,
    title: targetTitle,
    scheduledTime: validTime,
    status: "success",
    activeContext: {
      activeTaskId: resolvedId,
      activeTaskTitle: targetTitle,
    },
  };
}

export async function complete_task_entry(params: CompleteTaskParams): Promise<{
  taskId: string;
  title: string;
  status: "success";
}> {
  const { userId, taskId, taskTitle } = params;
  let resolvedId = taskId;
  let targetTitle = taskTitle || "Task";

  if (!resolvedId) {
    const snap = await adminDb.collection("tasks").where("userId", "==", userId).get();
    const tasks: any[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (taskTitle) {
      const match = tasks.find((t) => (t.title || "").toLowerCase().includes(taskTitle.toLowerCase()));
      if (match) {
        resolvedId = match.id;
        targetTitle = match.title;
      }
    } else if (tasks.length > 0) {
      resolvedId = tasks[0].id;
      targetTitle = tasks[0].title;
    }
  }

  if (!resolvedId) throw new Error("No task found to complete");
  await assertOwnedDoc("tasks", resolvedId, userId);

  await adminDb.collection("tasks").doc(resolvedId).update({
    status: "completed",
    completedAt: Date.now(),
  });

  return { taskId: resolvedId, title: targetTitle, status: "success" };
}

export async function delete_task_entry(params: DeleteTaskParams): Promise<{
  taskId: string;
  title: string;
  status: "success";
}> {
  const { userId, taskId, taskTitle, scheduledTime } = params;
  let resolvedId = taskId;
  let targetTitle = taskTitle || "Task";

  if (!resolvedId) {
    const snap = await adminDb.collection("tasks").where("userId", "==", userId).get();
    const tasks: any[] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (taskTitle) {
      const match = tasks.find((t) => (t.title || "").toLowerCase().includes(taskTitle.toLowerCase()));
      if (match) {
        resolvedId = match.id;
        targetTitle = match.title;
      }
    } else if (scheduledTime) {
      const match = tasks.find((t) => t.scheduledTime === scheduledTime);
      if (match) {
        resolvedId = match.id;
        targetTitle = match.title;
      }
    } else if (tasks.length > 0) {
      resolvedId = tasks[0].id;
      targetTitle = tasks[0].title;
    }
  }

  if (!resolvedId) throw new Error("No task found to delete");
  await assertOwnedDoc("tasks", resolvedId, userId);

  const ref = adminDb.collection("tasks").doc(resolvedId);
  if (typeof ref.delete === "function") {
    await ref.delete();
  } else {
    throw new Error("Firestore delete operation not available on task document");
  }
  return { taskId: resolvedId, title: targetTitle, status: "success" };
}

export async function modify_plan_schedule(params: ModifyPlanParams & { taskId?: string; taskTitle?: string }): Promise<{
  taskId: string;
  status: "success";
}> {
  const { userId, planId, updates = {} } = params;
  if (!userId) throw new Error("Missing required userId for modify_plan_schedule");

  let resolvedId = planId || params.taskId;
  if (!resolvedId || resolvedId === "new") {
    const lookupTitle = params.title || params.taskTitle || updates.title;
    if (lookupTitle) {
      const snap = await adminDb
        .collection("tasks")
        .where("userId", "==", userId)
        .get();
      const match = snap.docs.find((d) =>
        ((d.data() as any).title || "").toLowerCase().includes(lookupTitle.toLowerCase())
      );
      if (match) resolvedId = match.id;
    }
  }

  if (resolvedId && resolvedId !== "new") {
    await assertOwnedDoc("tasks", resolvedId, userId);
    const patchData: Record<string, any> = {
      ...withoutProtectedFields(updates as Record<string, any>),
      updatedAt: Date.now(),
    };
    if (params.title || params.taskTitle) patchData.title = params.title || params.taskTitle;
    if (params.status) patchData.status = params.status;
    if (params.dueDate) patchData.dueDate = params.dueDate;
    if (params.priority) patchData.priority = params.priority;

    await adminDb.collection("tasks").doc(resolvedId).set(patchData, { merge: true });
    return { taskId: resolvedId, status: "success" };
  } else {
    const todayStr = params.dueDate || updates.dueDate || new Date().toLocaleDateString("en-CA");
    const docData = {
      userId,
      title: params.title || params.taskTitle || updates.title || "Scheduled Focus Block",
      status: params.status || updates.status || "pending",
      dueDate: todayStr,
      priority: params.priority || updates.priority || "medium",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      projectId: updates.projectId || "default",
      frequency: "daily",
      ...(updates.scheduledTime ? { scheduledTime: updates.scheduledTime } : {}),
      ...(updates.durationMinutes ? { durationMinutes: updates.durationMinutes } : {}),
    };
    const ref = await adminDb.collection("tasks").add(docData);
    if (!ref?.id) {
      throw new Error("Firestore write failed: no task ID returned");
    }
    return { taskId: ref.id, status: "success" };
  }
}

// ── 4. Daily Rituals & Bento Habits CRUD Handlers ─────────────────────────────

export async function log_ritual_entry(params: LogRitualParams): Promise<{
  ritualType: string;
  amountMl?: number;
  steps?: number;
  reflection?: string;
  currentTotalMl?: number;
  currentTotalSteps?: number;
  /** True when the day's steps come from a watch, so nothing was added. */
  stepsFromWatch?: boolean;
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, ritualType, amountMl, steps, reflection, date } = params;
  if (!userId) throw new Error("Missing required userId for log_ritual_entry");

  const todayStr = date || new Date().toLocaleDateString("en-CA");

  // Steps live in one place (healthActivity), shared with watch sync and Home.
  let currentTotalSteps: number | undefined;
  let stepsFromWatch = false;
  const stepDelta = typeof steps === "number" && Number.isFinite(steps) ? Math.round(steps) : 0;
  if (stepDelta > 0) {
    const saved = await addManualSteps(userId, cleanDate(todayStr), stepDelta);
    currentTotalSteps = saved.day.steps;
    stepsFromWatch = !saved.ok;
  }

  // A steps-only log has nothing to store in habits.
  const updatedWater = ritualType === "steps"
    ? await readDayWater(userId, todayStr)
    : (await saveDayHabits(userId, todayStr, { changeMl: amountMl, reflection })).waterMl;

  const activeHabitType =
    ritualType === "hydration_and_steps"
      ? "hydration"
      : (ritualType as "hydration" | "steps" | "journal");

  return {
    ritualType,
    amountMl,
    steps,
    reflection,
    currentTotalMl: updatedWater,
    currentTotalSteps,
    stepsFromWatch,
    status: "success",
    activeContext: {
      activeHabitType,
    },
  };
}

/**
 * A reply that must replace the model's own text. The model answers before the
 * change is saved, so on a watch day it would say "Logged N steps" when nothing
 * was added. Returns null when the model's reply can stand.
 */
export function forcedReply(
  results: Array<{ actionExecuted?: { type?: string; status?: string; details?: any } | null; executedNote?: string }>,
): string | null {
  const notes = results
    .filter((r) => r.actionExecuted?.status === "success" && r.actionExecuted.details?.stepsFromWatch === true && r.executedNote)
    .map((r) => r.executedNote as string);
  return notes.length ? notes.join(" ") : null;
}

/** The one-line reply for a logged ritual. Never claims steps were logged on a watch day. */
export function ritualNote(res: {
  ritualType: string;
  amountMl?: number;
  steps?: number;
  currentTotalMl?: number;
  currentTotalSteps?: number;
  stepsFromWatch?: boolean;
}): string {
  const n = (v?: number) => (v ?? 0).toLocaleString("en-IN");
  const watch = `Your steps today come from your watch (${n(res.currentTotalSteps)} so far), so I didn't add to them.`;
  if (res.ritualType === "hydration") return `Logged ${res.amountMl}ml of water (Total: ${res.currentTotalMl}ml).`;
  if (res.ritualType === "steps") {
    if (res.stepsFromWatch) return watch;
    if (res.currentTotalSteps === undefined) return "I couldn't read a step count to log.";
    return `Logged ${n(res.steps)} steps (Total: ${n(res.currentTotalSteps)}).`;
  }
  if (res.ritualType === "hydration_and_steps") {
    if (res.stepsFromWatch) return `Logged ${res.amountMl}ml water. ${watch}`;
    return `Logged ${res.amountMl}ml water and ${n(res.steps)} steps.`;
  }
  if (res.ritualType === "journal") return "Saved evening reflection to daily journal.";
  return "Logged daily ritual.";
}

// ── 5. Sprints & Study Milestones CRUD Handlers ───────────────────────────────

export async function update_sprint_entry(params: UpdateSprintParams): Promise<{
  sprintId: string;
  platform: string;
  problems: string[];
  topic: string;
  count: number;
  status: "success";
  activeContext: OrbitEntityContext;
}> {
  const { userId, platform = "LeetCode", problems = [], topic = "dsa", count = 1, sprintDay = 1 } = params;
  if (!userId) throw new Error("Missing required userId for update_sprint_entry");

  const todayStr = params.date || new Date().toLocaleDateString("en-CA");
  const docData = {
    userId,
    date: todayStr,
    platform,
    problems,
    topic,
    count: problems.length > 0 ? problems.length : count,
    sprintDay,
    createdAt: Date.now(),
  };

  const ref = await adminDb.collection("sprints").add(docData);

  return {
    sprintId: ref.id,
    platform,
    problems,
    topic,
    count: docData.count,
    status: "success",
    activeContext: {
      activeSprintId: ref.id,
      activeSprintDay: sprintDay,
    },
  };
}

// ── Universal Mutation Dispatcher ─────────────────────────────────────────────

export async function executeMutation(
  userId: string,
  mutationIntent: ParsedMutation,
  currentContext: OrbitEntityContext = {},
  clientDate?: string
): Promise<{
  /** Null when nothing was saved because something is still missing (see `question`). */
  actionExecuted: OrbitActionExecuted | null;
  updatedContext: OrbitEntityContext;
  executedNote: string;
  question?: string;
}> {
  const effectiveDate = clientDate || new Date().toLocaleDateString("en-CA");
  let nextContext: OrbitEntityContext = {
    ...currentContext,
    awaitingParam: undefined,
  };
  try {
    switch (mutationIntent.type) {
      // ── Meals
      case "UPSERT_MEAL": {
        const res = await upsert_diet_entry({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          mealType: mutationIntent.params.mealType,
          items: mutationIntent.params.items,
          mealName: mutationIntent.params.mealName,
          macros: mutationIntent.params.macros,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        const itemNames = (mutationIntent.params.items || []).map((i: any) => i.name).join(", ");
        const slot = mutationIntent.params.mealType;
        const note = res.isNew ? `Logged ${itemNames} to your ${slot}.` : `Added ${itemNames} to your ${slot}.`;

        return {
          actionExecuted: {
            type: "UPSERT_MEAL",
            status: "success",
            domain: "meals",
            details: {
              mealId: res.mealId,
              isNew: res.isNew,
              name: res.meal.name,
              mealType: slot,
              date: mutationIntent.params.date || effectiveDate,
              macros: res.meal.macros,
            },
          },
          updatedContext: nextContext,
          executedNote: note,
        };
      }

      case "MODIFY_MEAL": {
        const res = await modify_diet_entry({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          entryId: mutationIntent.params.entryId,
          updates: mutationIntent.params.updates,
        });
        return {
          actionExecuted: {
            type: "MODIFY_MEAL",
            status: "success",
            domain: "meals",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Updated ${mutationIntent.params.entryId || "meal"} log.`,
        };
      }

      case "DELETE_MEAL": {
        const res = await delete_diet_entry({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          ...mutationIntent.params,
        });
        return {
          actionExecuted: {
            type: "DELETE_MEAL",
            status: "success",
            domain: "meals",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Removed ${mutationIntent.params.mealType || "meal"} entry.`,
        };
      }

      // ── Workouts
      case "START_WORKOUT": {
        const res = await start_workout_session({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          routineTitle: mutationIntent.params.routineTitle,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        return {
          actionExecuted: {
            type: "START_WORKOUT",
            status: "success",
            domain: "workouts",
            details: {
              sessionId: res.sessionId,
              routineTitle: res.routineTitle,
            },
          },
          updatedContext: nextContext,
          executedNote: `Started workout session: ${res.routineTitle}. Let's crush it!`,
        };
      }

      case "UPDATE_WORKOUT":
      case "UPDATE_WORKOUT_SET": {
        const res = await update_workout_session({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          exerciseName: mutationIntent.params.exerciseName,
          exerciseIndex: mutationIntent.params.exerciseIndex,
          setIndex: mutationIntent.params.setIndex,
          repDelta: mutationIntent.params.repDelta,
          isAppendSet: mutationIntent.params.isAppendSet,
          sets: mutationIntent.params.sets,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        const setsSummary = (res.sets || []).map((s: any) => `${s.reps} reps${s.weight ? ` @ ${s.weight}kg` : ""}`).join(", ");
        return {
          actionExecuted: {
            type: mutationIntent.type,
            status: "success",
            domain: "workouts",
            details: {
              sessionId: res.sessionId,
              exerciseName: res.exerciseName,
              sets: res.sets,
            },
          },
          updatedContext: nextContext,
          executedNote: `Updated ${res.exerciseName} sets: ${setsSummary}.`,
        };
      }

      case "ADD_EXERCISE": {
        const p = mutationIntent.params as any;
        if (p.movementType === "cardio" && !p.durationSeconds && !p.distance) {
          return {
            actionExecuted: null,
            updatedContext: nextContext,
            executedNote: "",
            question: `How long was your ${String(p.exerciseName).toLowerCase()}, or how far did you go? Tell me either one and I'll log it.`,
          };
        }
        const res = await add_exercise_to_workout({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          exerciseName: mutationIntent.params.exerciseName,
          sets: mutationIntent.params.sets,
          movementType: (mutationIntent.params as any).movementType,
          distance: (mutationIntent.params as any).distance,
          distanceUnit: (mutationIntent.params as any).distanceUnit,
          durationSeconds: (mutationIntent.params as any).durationSeconds,
          replace: (mutationIntent.params as any).replace,
        });
        nextContext = { ...nextContext, ...res.activeContext };

        let note = `Added ${res.exerciseName} (${res.sets[0]?.durationSeconds ? `${res.sets[0].durationSeconds}s` : `${res.sets.length} sets`}) to your workout.`;
        if (res.cardio) {
          note = `Logged ${res.exerciseName} (${cardioDetail(res.cardio)}) to training.`;
        } else if ((mutationIntent.params as any).movementType === "calisthenics") {
          const setsCount = res.sets.length;
          const reps = res.sets[0]?.reps || 15;
          note = `Logged ${res.exerciseName} (${setsCount} sets × ${reps} reps, Bodyweight) to training.`;
        }

        return {
          actionExecuted: {
            type: "ADD_EXERCISE",
            status: "success",
            domain: "workouts",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: note,
        };
      }

      case "DELETE_EXERCISE": {
        const res = await delete_exercise_from_workout({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          exerciseName: mutationIntent.params.exerciseName,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        return {
          actionExecuted: {
            type: "DELETE_EXERCISE",
            status: "success",
            domain: "workouts",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Removed ${mutationIntent.params.exerciseName || "exercise"} from workout.`,
        };
      }

      case "COMPLETE_WORKOUT": {
        const res = await complete_workout_session({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          durationMinutes: mutationIntent.params.durationMinutes,
        });
        return {
          actionExecuted: {
            type: "COMPLETE_WORKOUT",
            status: "success",
            domain: "workouts",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Workout finished and logged to your daily streak!`,
        };
      }

      // ── Tasks & Schedules
      case "CREATE_TASK": {
        const resolvedDueDate = mutationIntent.params.dueDate || effectiveDate;
        const res = await create_task_entry({
          userId,
          title: mutationIntent.params.title,
          durationMinutes: mutationIntent.params.durationMinutes,
          scheduledTime: mutationIntent.params.scheduledTime,
          dueDate: resolvedDueDate,
          priority: mutationIntent.params.priority,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        return {
          actionExecuted: {
            type: "CREATE_TASK",
            status: "success",
            domain: "tasks",
            details: {
              taskId: res.taskId,
              title: res.title,
              durationMinutes: res.durationMinutes,
              scheduledTime: res.scheduledTime,
              priority: mutationIntent.params.priority || "medium",
              dueDate: resolvedDueDate,
            },
          },
          updatedContext: nextContext,
          executedNote: `Scheduled ${res.title} (${res.durationMinutes}m) at ${res.scheduledTime}.`,
        };
      }

      case "RESCHEDULE_TASK": {
        const res = await reschedule_task_entry({
          userId,
          taskId: mutationIntent.params.taskId || nextContext.activeTaskId,
          taskTitle: mutationIntent.params.taskTitle || nextContext.activeTaskTitle,
          scheduledTime: mutationIntent.params.scheduledTime,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        return {
          actionExecuted: {
            type: "RESCHEDULE_TASK",
            status: "success",
            domain: "tasks",
            details: {
              taskId: res.taskId,
              title: res.title,
              scheduledTime: res.scheduledTime,
            },
          },
          updatedContext: nextContext,
          executedNote: `Rescheduled ${res.title} to ${res.scheduledTime}.`,
        };
      }

      case "COMPLETE_TASK": {
        const res = await complete_task_entry({
          userId,
          taskId: mutationIntent.params.taskId || nextContext.activeTaskId,
          taskTitle: mutationIntent.params.taskTitle || nextContext.activeTaskTitle,
        });
        return {
          actionExecuted: {
            type: "COMPLETE_TASK",
            status: "success",
            domain: "tasks",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Checked off ${res.title}!`,
        };
      }

      case "DELETE_TASK": {
        const res = await delete_task_entry({
          userId,
          taskId: mutationIntent.params.taskId || nextContext.activeTaskId,
          taskTitle: mutationIntent.params.taskTitle || nextContext.activeTaskTitle,
          scheduledTime: mutationIntent.params.scheduledTime,
        });
        return {
          actionExecuted: {
            type: "DELETE_TASK",
            status: "success",
            domain: "tasks",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Removed task: ${res.title}.`,
        };
      }

      case "MODIFY_PLAN":
      case "MODIFY_TASK": {
        const res = await modify_plan_schedule({
          userId,
          dueDate: mutationIntent.params.dueDate || effectiveDate,
          ...mutationIntent.params,
        });
        return {
          actionExecuted: {
            type: mutationIntent.type,
            status: "success",
            domain: "tasks",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Updated task: ${mutationIntent.params.title || mutationIntent.params.taskTitle || "Task"}.`,
        };
      }

      // ── Daily Rituals & Habits
      case "LOG_RITUAL": {
        const res = await log_ritual_entry({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          ritualType: mutationIntent.params.ritualType,
          amountMl: mutationIntent.params.amountMl,
          steps: mutationIntent.params.steps,
          reflection: mutationIntent.params.reflection,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        const note = ritualNote(res);

        return {
          actionExecuted: {
            type: "LOG_RITUAL",
            status: "success",
            domain: "rituals",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: note,
        };
      }

      // ── Sprints & Study Milestones
      case "UPDATE_SPRINT_PROGRESS": {
        const res = await update_sprint_entry({
          userId,
          date: mutationIntent.params.date || effectiveDate,
          ...mutationIntent.params,
        });
        nextContext = { ...nextContext, ...res.activeContext };
        const probStr = res.problems.length > 0 ? res.problems.join(", ") : `${res.count} problems`;
        return {
          actionExecuted: {
            type: "UPDATE_SPRINT_PROGRESS",
            status: "success",
            domain: "sprints",
            details: res,
          },
          updatedContext: nextContext,
          executedNote: `Logged ${probStr} on ${res.platform} (${res.topic}). Placement sprint streak updated!`,
        };
      }

      default:
        throw new Error(`Unsupported mutation type: ${(mutationIntent as any).type}`);
    }
  } catch (err: any) {
    console.warn("[mutationEngine] Execution error:", err?.message);
    const domain = mutationIntent.domain || "tasks";
    const domainLabel =
      domain === "workouts"
        ? "workout session"
        : domain === "tasks"
        ? "task"
        : domain === "meals"
        ? "meal log"
        : "entry";

    const errorMsg = err?.message || "Execution failed";
    return {
      actionExecuted: {
        type: mutationIntent.type,
        status: "failed",
        domain,
        details: { error: errorMsg },
      },
      updatedContext: nextContext,
      executedNote: `Unable to save your ${domainLabel}: ${errorMsg}. Please try again.`,
    };
  }
}

// ── Multi-Turn Intent & Entity Parser ──────────────────────────────────────────

const FOOD_KEYWORD_REGEX =
  /\b(rice|chapatis?|rotis?|phulkas?|papads?|papadums?|salad|cucumber|paneer|dal|lentils?|chicken|eggs?|bananas?|fruit|curry|meal|lunch|dinner|breakfast|snack|yoghurt|yogurt|curd|dahi|raita|tea|chai|coffee|latte|potato|aloo|sabzi|sabji|bhindi|gobi|vegetables|dosa|idli|uttapam|vada|sambar|poha|upma|parathas?|puri|naan|biryani|khichdi|pulao|chole|rajma|oats?|oatmeal|porridge|muesli|shake|whey|milk|lassi|buttermilk|bread|toast|sandwich|omelette|bhurji|tofu|soya|fish|mutton|apple|mango|berries|sprouts|soup|maggi|pasta|noodles)\b/i;

/**
 * Extracts JSON snippet from markdown code blocks or raw string.
 */
export function extractJsonSnippet(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const stripped = raw.replace(/```(?:json)?\n?/gi, "").replace(/\n?```/g, "").trim();
  const objIdx = stripped.indexOf("{");
  const lastObjIdx = stripped.lastIndexOf("}");
  if (objIdx !== -1 && lastObjIdx > objIdx) {
    return stripped.slice(objIdx, lastObjIdx + 1);
  }
  return null;
}

/**
 * Resolves relative and natural language date phrases ("yesterday", "last night",
 * "2 days ago", "tomorrow", explicit YYYY-MM-DD, etc.) relative to a reference date.
 */
export function resolveRelativeDate(text: string, referenceDate?: string): string {
  const baseStr =
    referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
      ? referenceDate
      : new Date().toLocaleDateString("en-CA");
  const baseMs = new Date(`${baseStr}T12:00:00Z`).getTime();
  const lower = text.toLowerCase();

  // Explicit ISO date YYYY-MM-DD
  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  // N days ago (e.g. "2 days ago", "3 days ago")
  const daysAgoMatch = lower.match(/\b(\d+)\s+days?\s+ago\b/);
  if (daysAgoMatch) {
    const days = parseInt(daysAgoMatch[1], 10);
    return new Date(baseMs - days * 86400000).toISOString().slice(0, 10);
  }

  // Yesterday / last night / yesterday night / yesterday evening
  if (/\b(?:yesterday|last\s+night)\b/i.test(lower)) {
    return new Date(baseMs - 86400000).toISOString().slice(0, 10);
  }

  // Day after tomorrow
  if (/\bday\s+after\s+tomorrow\b/i.test(lower)) {
    return new Date(baseMs + 2 * 86400000).toISOString().slice(0, 10);
  }

  // Tomorrow
  if (/\btomorrow\b/i.test(lower)) {
    return new Date(baseMs + 86400000).toISOString().slice(0, 10);
  }

  return baseStr;
}

/**
 * Strips conversational filler and extracts clean, canonical meal inputs
 * for the offline fallback guard.
 */
export function cleanFallbackMealInput(
  rawText: string,
  activeContext?: OrbitEntityContext,
  allUserText?: string,
  referenceDate?: string
): {
  date: string;
  mealType: string;
  mealName: string;
  items: DietItemInput[];
} | null {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const date = resolveRelativeDate(text + " " + (allUserText || ""), referenceDate);

  // 1. Determine slot
  let mealType = "lunch";
  if (/\bbreakfast\b/i.test(lower)) mealType = "breakfast";
  else if (/\blunch\b/i.test(lower)) mealType = "lunch";
  else if (/\bdinner\b/i.test(lower)) mealType = "dinner";
  else if (/\bsnack\b/i.test(lower)) mealType = "snack";
  else if (activeContext?.activeMealSlot) mealType = activeContext.activeMealSlot;
  else if (allUserText) {
    const lowerAll = allUserText.toLowerCase();
    if (/\bdinner\b/i.test(lowerAll)) mealType = "dinner";
    else if (/\blunch\b/i.test(lowerAll)) mealType = "lunch";
    else if (/\bbreakfast\b/i.test(lowerAll)) mealType = "breakfast";
  }

  // 2. Strip conversational suffixes & follow-up clauses first
  let cleaned = text
    .replace(/\s*(?:[.;,]\s*)?(?:and\s+)?(?:tell\s+me\s+(?:the\s+)?macros|calculate\s+macros|rate\s+my\s+macros|what\s+are\s+the\s+macros|check\s+macros)\??$/i, "")
    .replace(/\s*(?:[.;,]\s*)?(?:and\s+)?(?:add\s+this|log\s+this|save\s+this|track\s+this|record\s+this)\b(?:[.,;\s]+)?/i, "")
    .replace(/\s+(?:for|to|in)\s+(?:my\s+)?(?:lunch|dinner|breakfast|snack)(?:\s+log)?$/i, "")
    .replace(/\s+(?:at|around)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)$/i, "")
    .trim();

  // 3. Strip conversational preambles & leading slot syntax
  cleaned = cleaned
    .replace(/^(?:today\s+)?(?:(?:in|for|to)\s+)?(?:my\s+)?(?:dinner|lunch|breakfast|snack)\s*[:,-]?\s*/i, "")
    .replace(/^(?:i'd\s+around|i\s+had\s+around|i've\s+had\s+around|i\s+ate\s+around|i'd|i\s+had|i've\s+had|i\s+ate|i\s+drank|i\s+consumed)\s+/i, "")
    .replace(/^(?:actually,?\s*)?(?:also\s+)?(?:add|log|track|append|record|save)\s+/i, "")
    .replace(/^(?:today's\s+meals?|my\s+meals?|meals?|food|diet)\s*(?:[:,]\s*)?/i, "")
    .replace(/^(?:around|about|approx|roughly)\s+/i, "")
    .trim();

  // 4. Extract individual items
  const rawParts = cleaned
    .split(/,|\band\b|\bwith\b/i)
    .map((s) =>
      s
        .replace(/(?:\btoday's\s+meals?\b|\b(?:in|for|to)\s+(?:breakfast|lunch|dinner|snack)\b|\b(?:breakfast|lunch|dinner|snack)\s*[:,-]\s*|\b(?:add|also|log|this)\b)/gi, "")
        .replace(/^(?:around|about|approx|roughly)\s+/i, "")
        .replace(/^[\s:,-]+|[\s:,-]+$/g, "")
        .trim()
    )
    .filter((s) => s.length > 1 && !/^(my|a|an|the|also|to|in|for|meal|meals|food|this|that|breakfast|lunch|dinner|snack|my\s+(?:breakfast|lunch|dinner|snack|meal|food))$/i.test(s));

  if (rawParts.length === 0) return null;

  // Preserve input casing for items
  const formattedItems: DietItemInput[] = rawParts.map((name) => ({ name: name.trim() }));
  const mealName = formattedItems.map((i) => i.name).join(", ");

  return {
    date,
    mealType,
    mealName,
    items: formattedItems,
  };
}

/**
 * Strips conversational filler and extracts clean, canonical exercise names & sets
 * for the offline fallback guard.
 */
export function cleanFallbackWorkoutInput(
  rawText: string,
  activeContext?: OrbitEntityContext,
  referenceDate?: string
): {
  date: string;
  routineTitle?: string;
  movements: Array<{
    name: string;
    sets: WorkoutSetInput[];
    movementType?: "strength" | "isometric" | "cardio" | "calisthenics";
    distance?: number;
    distanceUnit?: string;
    durationSeconds?: number;
  }>;
} | null {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const date = resolveRelativeDate(text, referenceDate);

  // 1. Strip conversational suffixes & follow-ups
  let cleaned = text
    .replace(/\s*(?:[.;,]\s*)?(?:and\s+)?(?:rate\s+my\s+volume|rate\s+my\s+workout|rate\s+my\s+training|rate\s+my\s+structure|rate\s+this|rate\s+my\s+split)\??$/i, "")
    .replace(/\s*(?:[.;,]\s*)?(?:and\s+)?(?:log\s+this|add\s+this|track\s+this|save\s+this|record\s+this)\b(?:[.,;\s]+)?/i, "")
    .trim();

  // 2. Strip conversational preambles
  cleaned = cleaned
    .replace(/^(?:earlier\s+)?(?:in|at)\s+(?:the\s+)?gym\s+(?:i\s+did|i\s+completed|i\s+performed|i\s+finished)?\s*/i, "")
    .replace(/^(?:today\s+)?(?:in|at)\s+(?:training|workout)\s+(?:i\s+did|i\s+completed)?\s*/i, "")
    .replace(/^(?:i\s+did|i\s+performed|i\s+completed)\s+/i, "")
    .replace(/^(?:also\s+)?(?:add\s+|log\s+)?(?:in\s+training\s+for|in\s+workout\s+for|to\s+workout|to\s+training)\s+/i, "")
    .replace(/^(?:also\s+)?(?:add|log)\s+/i, "")
    .trim();

  // 3. Check for sets & reps
  let setsCount: number | null = null;
  let reps: number | null = null;
  let weight = 0;

  const setsMatch = cleaned.match(/(\d+)\s*sets?/i);
  if (setsMatch) setsCount = parseInt(setsMatch[1], 10);

  const repsMatch = cleaned.match(/(\d+)\s*reps?/i);
  if (repsMatch) reps = parseInt(repsMatch[1], 10);

  const weightMatch =
    cleaned.match(/(?:at|with|@)\s*(\d+(?:\.\d+)?)\s*(?:kg|lbs)?/i) ||
    cleaned.match(/(\d+(?:\.\d+)?)\s*kg/i);
  if (weightMatch) weight = parseFloat(weightMatch[1]);

  // Strip sets/reps indicators from exercise portion
  const exercisePortion = cleaned
    .replace(/\b\d+\s*sets?\s*(?:of\s+)?/i, "")
    .replace(/\b\d+\s*reps?\b/i, "")
    .replace(/(?:at|with|@)\s*\d+(?:\.\d+)?\s*(?:kg|lbs)?/i, "")
    .replace(/\b\d+(?:\.\d+)?\s*kg\b/i, "")
    .trim();

  // Check if cardio or isometric
  const isCardio = /\b(running|run|jogging|cycling|bike|skipping)\b/i.test(exercisePortion);
  const isIsometric = /\b(plank|wall\s+sit|dead\s+hang|l-sit|hold)\b/i.test(exercisePortion);

  // If strength exercise and no sets, reps, or weight were provided, do not fabricate default sets/reps
  if (!isCardio && !isIsometric && setsMatch === null && repsMatch === null && weightMatch === null) {
    return null;
  }

  const finalSetsCount = setsCount ?? 3;
  const finalReps = reps ?? 10;

  // Known exercises mapping
  const knownExercises = [
    { regex: /\b(?:flat\s+)?bench\s+press\b/i, canonical: "Bench Press" },
    { regex: /\bincline\s+(?:dumbbell\s+)?press\b/i, canonical: "Incline Dumbbell Press" },
    { regex: /\bdumbbell\s+press\b/i, canonical: "Dumbbell Press" },
    { regex: /\b(?:barbell\s+)?squats?\b/i, canonical: "Squats" },
    { regex: /\bdeadlifts?\b/i, canonical: "Deadlift" },
    { regex: /\b(?:lat\s+)?pulldowns?\b/i, canonical: "Lat Pulldown" },
    { regex: /\b(?:bicep\s+)?curls?\b/i, canonical: "Bicep Curls" },
    { regex: /\bleg\s+press\b/i, canonical: "Leg Press" },
    { regex: /\bplanks?\b/i, canonical: "Plank" },
    { regex: /\brunning\b/i, canonical: "Running" },
    { regex: /\bskipping\b/i, canonical: "Skipping" },
    { regex: /\bpull\s*ups?\b/i, canonical: "Pull Ups" },
    { regex: /\bpush\s*ups?\b/i, canonical: "Push Ups" },
  ];

  const matchedNames: string[] = [];
  for (const ke of knownExercises) {
    if (ke.regex.test(exercisePortion)) {
      matchedNames.push(ke.canonical);
    }
  }

  // If no known matched, split by 'and' or ','
  if (matchedNames.length === 0) {
    const rawNames = exercisePortion
      .split(/,|\band\b/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 2 && !/^(in|at|the|gym|workout|training|sets?|reps?)$/i.test(s));
    for (const rn of rawNames) {
      matchedNames.push(rn.replace(/\b\w/g, (c) => c.toUpperCase()));
    }
  }

  if (matchedNames.length === 0) {
    if (activeContext?.activeExerciseName) {
      matchedNames.push(activeContext.activeExerciseName);
    } else {
      return null;
    }
  }

  const movements = matchedNames.map((name) => ({
    name,
    sets: Array.from({ length: finalSetsCount }, () => ({
      reps: finalReps,
      weight,
      unit: "kg" as const,
      completed: true,
    })),
  }));

  return {
    date,
    routineTitle: "Workout",
    movements,
  };
}

/**
 * Strips conversational filler and extracts clean, actionable imperative task titles
 * for the offline fallback guard.
 */
export function cleanFallbackTaskInput(
  rawText: string,
  referenceDate?: string
): {
  title: string;
  dueDate: string;
  scheduledTime: string;
  priority: "low" | "medium" | "high";
  durationMinutes: number;
} | null {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  const isTodayPlan = /\b(today's\s+plan|to\s+today's\s+plan|in\s+today's\s+plan|today's\s+schedule)\b/i.test(lower);
  const timeMatch =
    text.match(/(?:at|for|by)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i) ||
    text.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
  const hasRelativeTime = /\b(morning|afternoon|evening|night)\b/i.test(lower);

  // If missing explicit time/relative time and not explicitly targeting today's plan, require clarification
  if (!timeMatch && !isTodayPlan && !hasRelativeTime) {
    return null;
  }

  // 1. Detect priority
  let priority: "low" | "medium" | "high" = "medium";
  if (/\b(prioritize|high\s*priority|priority\s*:?\s*high|urgent)\b/i.test(lower)) {
    priority = "high";
  } else if (/\b(low\s*priority|priority\s*:?\s*low)\b/i.test(lower)) {
    priority = "low";
  }

  // 2. Detect due date
  const dueDate = resolveRelativeDate(text, referenceDate);

  // 3. Detect scheduled time
  let scheduledTime = "10:00";
  if (timeMatch) {
    scheduledTime = parseTimeString(timeMatch[1]);
  } else if (/\bmorning\b/i.test(lower)) {
    scheduledTime = "09:00";
  } else if (/\bafternoon\b/i.test(lower)) {
    scheduledTime = "14:00";
  } else if (/\bevening\b/i.test(lower)) {
    scheduledTime = "18:00";
  }

  // 4. Detect duration
  let durationMinutes = 25;
  const durMatch = text.match(/(\d+)\s*(?:min|minute)/i);
  if (durMatch) durationMinutes = parseInt(durMatch[1], 10);

  // 5. Strip conversational suffixes & follow-ups
  let cleaned = text
    .replace(/\s*(?:[.;,]\s*)?(?:and\s+)?(?:add\s+this\s+to\s+my\s+tasks|add\s+to\s+my\s+tasks|add\s+this\s+to\s+tasks|add\s+to\s+tasks|add\s+this)\s*(?:and\s+prioritize)?(?:\s+and\s+prioritize)?$/i, "")
    .replace(/\s*(?:[.;,]\s*)?(?:and\s+)?(?:prioritize\s+this|prioritize|high\s+priority)$/i, "")
    .replace(/\s+(?:to\s+(?:today's|my)\s+schedule|to\s+today)$/i, "")
    .replace(/\s+(?:at|for|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i, "")
    .trim();

  // 6. Strip conversational preambles
  cleaned = cleaned
    .replace(/^(?:for\s+)?tomorrow\s+(?:morning\s+)?(?:i\s+need\s+to|i\s+have\s+to|i\s+want\s+to|i\s+must|i\s+should)\s+/i, "")
    .replace(/^(?:in\s+the\s+morning\s+)?(?:i\s+need\s+to|i\s+have\s+to|i\s+want\s+to|i\s+must|i\s+should)\s+/i, "")
    .replace(/^(?:i\s+need\s+to|i\s+have\s+to|i\s+want\s+to|i\s+must|i\s+should)\s+/i, "")
    .replace(/^(?:tomorrow\s+morning|tomorrow\s+afternoon|tomorrow\s+evening|tomorrow)\s*[:,-]?\s*/i, "")
    .replace(/^(?:and\s+)?(?:also\s+)?(?:add\s+|schedule\s+|create\s+|plan\s+a\s+|plan\s+)?(?:a\s+)?(?:to\s+|in\s+)?(?:today's\s+plan|today's\s+schedule|plan|task)\s*(?:for\s+)?/i, "")
    .replace(/(?:for\s+|with\s+)?(?:high|medium|low)\s+priority\s*(?:for\s+)?/i, "")
    .replace(/\b\d+\s*min(?:ute)?s?\s*/i, "")
    .replace(/^(?:for\s+|to\s+)/i, "")
    .trim();

  if (/^sending\b/i.test(cleaned)) {
    cleaned = cleaned.replace(/^sending\b/i, "Send");
  }

  if (cleaned) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  if (
    !cleaned ||
    /^(?:a\s+)?task$/i.test(cleaned.trim()) ||
    /^(?:at|for|by\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i.test(cleaned.trim()) ||
    /^\d{1,2}:\d{2}$/.test(cleaned.trim())
  ) {
    return null;
  }

  return {
    title: cleaned,
    dueDate,
    scheduledTime,
    priority,
    durationMinutes,
  };
}

/** The cardio in one movement of the AI's reply, or null when it is not cardio. */
function readCardioMovement(mv: any): Record<string, any> | null {
  if (!mv || typeof mv !== "object") return null;
  const name = String(mv.name || mv.exerciseName || mv.exercise || "").trim();
  const sets: any[] = Array.isArray(mv.sets) ? mv.sets : [];
  const first = (key: string) => mv[key] ?? sets.find((s) => s?.[key] != null)?.[key];
  const seconds = Number(first("durationSeconds"));
  const minutes = readMinutes(first("durationMinutes") ?? first("duration")) ?? readMinutes(seconds / 60);
  const km = readDistanceKm(first("distanceKm")) ?? readDistanceKm(first("distance"), String(first("distanceUnit") || "km"));
  const activity = cardioActivity(name);
  const labelled = mv.movementType === "cardio";
  const hasSets = (Number(mv.reps) || Number(sets[0]?.reps) || 0) > 1;
  // Skipping is counted (3 × 30) or timed (10 minutes); only the timed kind is cardio.
  const isCardio = activity && (activity !== "jump_rope" || (minutes !== undefined && !hasSets) || (labelled && !hasSets));
  // Yoga, football, HIIT: SATAT has no cardio type for these, so the time is kept on one timed set.
  const timedOnly = labelled && !activity && minutes !== undefined && !hasSets;
  if (!isCardio && !timedOnly) return null;
  const durationSeconds = minutes === undefined ? undefined : Math.round(minutes * 60);
  return {
    exerciseName: name.replace(/\b\w/g, (c) => c.toUpperCase()),
    movementType: isCardio ? "cardio" : "isometric",
    distance: isCardio ? km : undefined,
    distanceUnit: "km",
    durationSeconds,
    sets: isCardio ? [] : [{ setNumber: 1, reps: 1, durationSeconds, weight: 0, unit: "bodyweight", completed: true }],
  };
}

/**
 * Single-pass parser that transforms structured LLM responses into executable Orbit mutations.
 */
export function parseStructuredLlmResponse(
  rawOutput: string | any,
  activeContext?: OrbitEntityContext,
  referenceDate?: string
): ParsedMutation[] | null {
  if (!rawOutput) return null;

  let parsed: any = null;
  if (typeof rawOutput === "object" && rawOutput !== null) {
    parsed = rawOutput;
  } else if (typeof rawOutput === "string") {
    try {
      parsed = JSON.parse(rawOutput);
    } catch {
      const extracted = extractJsonSnippet(rawOutput);
      if (extracted) {
        try {
          parsed = JSON.parse(extracted);
        } catch {
          return null;
        }
      } else {
        return null;
      }
    }
  }

  if (!parsed || typeof parsed !== "object") return null;

  const mutations: ParsedMutation[] = [];
  const effectiveDate = referenceDate || new Date().toLocaleDateString("en-CA");

  const rawActions: any[] = [];
  if (Array.isArray(parsed.actions)) {
    rawActions.push(...parsed.actions);
  } else if (parsed.action && typeof parsed.action === "object") {
    rawActions.push(parsed.action);
  } else if (Array.isArray(parsed.tool_calls)) {
    rawActions.push(...parsed.tool_calls);
  }

  if (parsed.extracted_entities && typeof parsed.extracted_entities === "object") {
    const ee = parsed.extracted_entities;
    if (ee.fuel || ee.meal || ee.meals) {
      rawActions.push({ type: "log_meal", payload: ee.fuel || ee.meal || ee.meals });
    }
    if (ee.train || ee.workout || ee.workouts) {
      rawActions.push({ type: "log_workout", payload: ee.train || ee.workout || ee.workouts });
    }
    if (ee.plan || ee.task || ee.tasks) {
      rawActions.push({ type: "create_task", payload: ee.plan || ee.task || ee.tasks });
    }
  }

  if (parsed.log_meal) {
    rawActions.push({ type: "log_meal", payload: parsed.log_meal });
  }
  if (parsed.log_workout) {
    rawActions.push({ type: "log_workout", payload: parsed.log_workout });
  }
  if (parsed.create_task) {
    rawActions.push({ type: "create_task", payload: parsed.create_task });
  }

  for (const act of rawActions) {
    const actType = (act.type || act.name || "").toLowerCase();
    const payload = act.payload || act.args || act.parameters || act;

    // ── 1. Fuel (Meals): log_meal, edit_meal, modify_meal
    if (actType.includes("meal") || actType.includes("diet") || actType === "fuel") {
      const isEdit = actType.includes("edit") || actType.includes("modify");
      const targetDate = resolveRelativeDate(
        String(payload.targetDate || payload.date || payload.mealName || actType),
        effectiveDate
      );

      if (isEdit) {
        const rawMealName = payload.mealName || payload.name || "";
        const cleanMealName = rawMealName
          .replace(/^(?:today\s+)?(?:in|for)\s+(?:dinner|lunch|breakfast|snack)\s*[:,-]?\s*/i, "")
          .replace(/\s+(?:and\s+)?tell\s+me\s+macros.*$/i, "")
          .replace(/\badd\s+this\b/i, "")
          .trim();

        let macros: Partial<MealMacros> | undefined = undefined;
        const macSource = payload.updates?.macros || payload.macros;
        if (macSource && typeof macSource === "object") {
          macros = {
            calories: safeMacro(macSource.calories),
            proteinG: safeMacro(macSource.proteinG ?? macSource.protein),
            carbsG: safeMacro(macSource.carbsG ?? macSource.carbs),
            fatG: safeMacro(macSource.fatG ?? macSource.fat ?? macSource.fats),
            fiberG: macSource.fiberG !== undefined || macSource.fiber !== undefined
              ? safeMacro(macSource.fiberG ?? macSource.fiber)
              : undefined,
          };
        }

        const updatesObj: any = {
          ...(payload.updates || {}),
        };
        if (cleanMealName) updatesObj.name = cleanMealName;
        if (macros) updatesObj.macros = macros;
        if (payload.mealType || payload.slot) updatesObj.mealType = payload.mealType || payload.slot;

        mutations.push({
          type: "MODIFY_MEAL",
          domain: "meals",
          params: {
            entryId: payload.entryId || payload.mealId || payload.mealType || payload.slot || "latest",
            date: targetDate,
            updates: updatesObj,
          },
        });
      } else {
        const mealType = (payload.mealType || payload.slot || activeContext?.activeMealSlot || "lunch").toLowerCase();
        const rawMealName = payload.mealName || payload.name || "";
        const cleanMealName = rawMealName
          .replace(/^(?:today\s+)?(?:in|for)\s+(?:dinner|lunch|breakfast|snack)\s*[:,-]?\s*/i, "")
          .replace(/\s+(?:and\s+)?tell\s+me\s+macros.*$/i, "")
          .replace(/\badd\s+this\b/i, "")
          .trim();

        let items: DietItemInput[] = [];
        if (Array.isArray(payload.items) && payload.items.length > 0) {
          items = payload.items.map((it: any) => {
            if (typeof it === "string") return { name: it.trim() };
            return {
              name: it.name || it.item || "Food Item",
              portion: it.portion,
              calories: it.calories,
              protein: it.protein,
              carbs: it.carbs,
              fats: it.fat ?? it.fats,
            };
          });
        } else if (cleanMealName) {
          items = cleanMealName
            .split(/,|\band\b|\bwith\b/i)
            .map((s: string) => ({ name: s.trim() }))
            .filter((i: any) => i.name.length > 1);
        }

        let macros: Partial<MealMacros> | undefined = undefined;
        if (payload.macros && typeof payload.macros === "object") {
          macros = {
            calories: safeMacro(payload.macros.calories),
            proteinG: safeMacro(payload.macros.proteinG ?? payload.macros.protein),
            carbsG: safeMacro(payload.macros.carbsG ?? payload.macros.carbs),
            fatG: safeMacro(payload.macros.fatG ?? payload.macros.fat ?? payload.macros.fats),
            fiberG: payload.macros.fiberG !== undefined || payload.macros.fiber !== undefined
              ? safeMacro(payload.macros.fiberG ?? payload.macros.fiber)
              : undefined,
          };
        }

        mutations.push({
          type: "UPSERT_MEAL",
          domain: "meals",
          params: {
            date: targetDate,
            mealType,
            mealName: cleanMealName || undefined,
            items: items.length > 0 ? items : [{ name: cleanMealName || "Meal" }],
            macros: macros || payload.macros,
          },
        });
      }
    }

    // ── 2. Train (Workouts): log_workout, edit_workout, update_workout
    else if (actType.includes("workout") || actType.includes("exercise") || actType === "train") {
      const isEdit = actType.includes("edit") || actType.includes("modify") || actType.includes("update");
      const targetDate = resolveRelativeDate(
        String(payload.targetDate || payload.date || actType),
        effectiveDate
      );

      const listed: any[] = Array.isArray(payload.movements)
        ? payload.movements
        : Array.isArray(payload.exercises)
        ? payload.exercises
        : [payload];
      const cardio = listed.map(readCardioMovement);
      for (const c of cardio) {
        if (c) {
          mutations.push({ type: "ADD_EXERCISE", domain: "workouts", params: { ...c, date: targetDate, ...(isEdit ? { replace: true } : {}) } });
        }
      }
      const lifts = listed.filter((_, i) => !cardio[i]);
      if (lifts.length === 0 && listed.length > 0) continue;

      if (isEdit) {
        const rawName = payload.exerciseName || payload.name || payload.exercise || "Workout Exercise";
        const cleanName = rawName
          .replace(/^(?:earlier\s+)?(?:in|at)\s+(?:the\s+)?gym\s+(?:i\s+did)?\s*/i, "")
          .replace(/\s+(?:and\s+)?rate\s+my\s+volume.*$/i, "")
          .replace(/\blog\s+this\b/i, "")
          .trim();

        const setsCount = Number(payload.sets) || (Array.isArray(payload.sets) ? payload.sets.length : 3);
        const reps = Number(payload.reps) || (Array.isArray(payload.sets) ? payload.sets[0]?.reps : 10);
        const weight = Number(payload.weight) || (Array.isArray(payload.sets) ? payload.sets[0]?.weight : 0);

        const formattedSets: WorkoutSetInput[] = Array.isArray(payload.sets)
          ? payload.sets
          : Array.from({ length: setsCount }, (_, idx) => ({
              setNumber: idx + 1,
              reps,
              weight,
              unit: "kg",
              completed: true,
            }));

        mutations.push({
          type: "UPDATE_WORKOUT_SET",
          domain: "workouts",
          params: {
            date: targetDate,
            sessionId: payload.sessionId || payload.id,
            exerciseName: cleanName.replace(/\b\w/g, (c: string) => c.toUpperCase()) || "Workout Exercise",
            exerciseIndex: payload.exerciseIndex,
            setIndex: payload.setIndex,
            repDelta: payload.repDelta,
            isAppendSet: payload.isAppendSet,
            sets: formattedSets,
          },
        });
      } else {
        for (const mv of lifts) {
          const rawName = mv.name || mv.exerciseName || mv.exercise || "";
          const cleanName = rawName
            .replace(/^(?:earlier\s+)?(?:in|at)\s+(?:the\s+)?gym\s+(?:i\s+did)?\s*/i, "")
            .replace(/\s+(?:and\s+)?rate\s+my\s+volume.*$/i, "")
            .replace(/\blog\s+this\b/i, "")
            .trim();

          const setsCount = Number(mv.sets) || (Array.isArray(mv.sets) ? mv.sets.length : 3);
          const reps = Number(mv.reps) || (Array.isArray(mv.sets) ? mv.sets[0]?.reps : 10);
          const weight = Number(mv.weight) || (Array.isArray(mv.sets) ? mv.sets[0]?.weight : 0);

          const formattedSets: WorkoutSetInput[] = Array.isArray(mv.sets)
            ? mv.sets
            : Array.from({ length: setsCount }, (_, idx) => ({
                setNumber: idx + 1,
                reps,
                weight,
                unit: "kg",
                completed: true,
              }));

          mutations.push({
            type: "ADD_EXERCISE",
            domain: "workouts",
            params: {
              date: targetDate,
              exerciseName: cleanName.replace(/\b\w/g, (c: string) => c.toUpperCase()) || "Workout Exercise",
              movementType: mv.movementType || "strength",
              distance: mv.distance,
              distanceUnit: mv.distanceUnit,
              durationSeconds: mv.durationSeconds,
              sets: formattedSets,
            },
          });
        }
      }
    }

    // ── 3. Plan (Tasks): create_task, edit_task, modify_task, reschedule_task
    else if (actType.includes("task") || actType.includes("plan")) {
      const isEdit = actType.includes("edit") || actType.includes("modify") || actType.includes("reschedule");
      const targetDate = resolveRelativeDate(
        String(payload.targetDate || payload.dueDate || payload.date || actType),
        effectiveDate
      );

      if (isEdit) {
        const scheduledTime = payload.scheduledTime ? parseTimeString(payload.scheduledTime) : undefined;
        mutations.push({
          type: "MODIFY_TASK",
          domain: "tasks",
          params: {
            taskId: payload.taskId || payload.id,
            taskTitle: payload.taskTitle || payload.title,
            dueDate: payload.dueDate || payload.targetDate ? targetDate : undefined,
            scheduledTime,
            priority: payload.priority,
            status: payload.status,
            durationMinutes: payload.durationMinutes,
            updates: payload.updates || payload,
          },
        });
      } else {
        const tasks: any[] = Array.isArray(payload.tasks)
          ? payload.tasks
          : [payload];

        for (const t of tasks) {
          let rawTitle = t.title || t.name || "";
          let cleanTitle = rawTitle
            .replace(/^(?:tomorrow\s+morning\s+)?(?:i\s+need\s+to|i\s+have\s+to|i\s+want\s+to|schedule\s+a\s+task\s+to|add\s+a\s+task\s+to)\s+/i, "")
            .replace(/\s+(?:and\s+)?(?:add\s+this\s+to\s+my\s+tasks|add\s+to\s+tasks|prioritize).*$/i, "")
            .trim();

          if (cleanTitle) {
            cleanTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
          }

          const taskDueDate = resolveRelativeDate(
            String(t.targetDate || t.dueDate || payload.targetDate || payload.dueDate || targetDate),
            effectiveDate
          );

          mutations.push({
            type: "CREATE_TASK",
            domain: "tasks",
            params: {
              title: cleanTitle || "Scheduled Task",
              dueDate: taskDueDate,
              scheduledTime: t.scheduledTime ? parseTimeString(t.scheduledTime) : "10:00",
              priority: t.priority || "medium",
              durationMinutes: t.durationMinutes || 25,
            },
          });
        }
      }
    }
  }

  return mutations.length > 0 ? mutations : null;
}

/**
 * Splits compound user prompts into distinct command segments
 * based on punctuation, transitional keywords ("also", "and also"),
 * and conjunctions ("and") introducing new domains/actions.
 */
const WATER_AMOUNT = "(?:\\d+(?:[.,]\\d+)?|an?|one|two|three|four)\\s*(?:glass(?:es)?|ml|l|liters?|litres?)\\s+(?:of\\s+)?water";
/** "2 glasses of water" on its own, as one part of a longer message. */
const ONLY_WATER_REGEX = new RegExp(`^${WATER_AMOUNT}[.!]?$`, "i");
/** Where an amount of water starts after other things: "…for lunch, 2 glasses of water". */
const BEFORE_WATER_REGEX = new RegExp(`(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)(?=${WATER_AMOUNT}\\b)`, "i");
const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };

/** The amount of water in a message in ml, or null when it names none. */
function waterMl(text: string): number | null {
  const ml = text.match(/(\d[\d,]*)\s*ml\b/i);
  if (ml) return parseInt(ml[1].replace(/,/g, ""), 10);
  const glass = text.match(/\b(\d+|an?|one|two|three|four)\s*glass(?:es)?\b/i);
  if (glass) return (NUMBER_WORDS[glass[1].toLowerCase()] ?? parseInt(glass[1], 10)) * 250;
  const litre = text.match(/(\d+(?:\.\d+)?)\s*(?:l|liters?|litres?)\b/i);
  return litre ? Math.round(parseFloat(litre[1]) * 1000) : null;
}

export function splitCompoundPrompt(message: string): string[] {
  const trimmed = message.trim();
  if (!trimmed) return [];

  // Strip pure standalone generic meal preambles ("log today's meal") to prevent phantom empty logs
  if (
    /^(?:please\s+)?(?:log|add|save|record|track)\s+(?:all\s+)?(?:today's\s+|my\s+)?(?:meals?|food|diet|nutrition)[.!]?$/i.test(
      trimmed
    )
  ) {
    return [];
  }

  // Strip leading generic meal intro preamble when followed by explicit meal slot segments
  const normalized = trimmed
    .replace(
      /^(?:please\s+)?(?:log|add|save|record|track)\s+(?:all\s+)?(?:today's\s+|my\s+)?(?:meals?|food|diet|nutrition)\s*(?:[:,]\s*|\s+)(?=(?:in|for|to)?\s*(?:my\s+)?(?:breakfast|lunch|dinner|snack)\b)/i,
      ""
    )
    .trim();

  if (!normalized) return [];

  if (/[;\n]/.test(normalized)) {
    return normalized
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  const COMPOUND_BOUNDARY_REGEX =
    /(?:;\s*|\n+|\s+(?:also|and\s+also|furthermore|additionally)\s+|\s*,\s*and\s+|\s*,\s*(?=(?:add|log|schedule|plan|start|in\s+(?:training|workout|breakfast|lunch|dinner|snack)|for\s+(?:training|workout|breakfast|lunch|dinner|snack)|(?:breakfast|lunch|dinner|snack)(?:\s*[:-]|\s+(?!and\b|or\b|was\b|is\b|for\b|at\b)[a-z0-9])|today's\s+plan|plank|running|run\b|jogging|cycling|bike|skipping|pull\s*ups?|push\s*ups?|dips?))|\s+and\s+(?=(?:add|schedule|log|start|create|today's\s+plan|in\s+(?:training|workout|breakfast|lunch|dinner|snack)|for\s+(?:training|workout|breakfast|lunch|dinner|snack)|running|run\b|jogging|cycling|bike|skipping|pull\s*ups?|push\s*ups?|dips?|plank))|(?<=(?:in|for)\s+(?:breakfast|lunch|dinner|snack))\s*,?\s*and\s+)/i;

  return normalized
    .split(COMPOUND_BOUNDARY_REGEX)
    .flatMap((s) => s.split(BEFORE_WATER_REGEX))
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Deterministically detect state mutation intent for a single command segment
 * across all 5 editable domains with entity reference continuity.
 */
export function parseSingleMutationIntent(
  message: string,
  activeContext?: OrbitEntityContext,
  allUserText?: string,
  referenceDate?: string
): (ParsedMutation | ClarificationResult) | null {
  const text = message.trim();
  const lower = text.toLowerCase();

  // ── 0. CONVERSATIONAL CLARIFICATION FOLLOW-UP RESOLUTION ─────────────────────
  if (activeContext?.awaitingParam === "sets" && activeContext?.activeExerciseName) {
    const hasSetsOrRepsAnswer =
      /\b\d+\s*(?:reps?|sets?|kg|lbs|@)\b/i.test(lower) ||
      /\b\d+\s+at\s+\d+/i.test(lower) ||
      /^\d+$/i.test(text);

    if (hasSetsOrRepsAnswer) {
      const exName = activeContext.activeExerciseName;
      let reps = 10;
      const repsMatch =
        text.match(/(\d+)\s*reps?/i) ||
        text.match(/^(\d+)\s*(?:at|with|@)/i) ||
        text.match(/reps?\s+to\s+(\d+)/i) ||
        text.match(/^(\d+)$/);
      if (repsMatch) reps = parseInt(repsMatch[1], 10);

      let weight = 0;
      const weightMatch =
        text.match(/(?:at|with|@)\s*(\d+(?:\.\d+)?)\s*(?:kg|lbs)?/i) ||
        text.match(/(\d+(?:\.\d+)?)\s*kg/i);
      if (weightMatch) weight = parseFloat(weightMatch[1]);

      let setsCount = 1;
      const setCountMatch = text.match(/(\d+)\s*sets?/i);
      if (setCountMatch) setsCount = parseInt(setCountMatch[1], 10);

      const sets: WorkoutSetInput[] = Array.from({ length: setsCount }, () => ({
        reps,
        weight,
        unit: "kg",
        completed: true,
      }));

      return {
        type: "UPDATE_WORKOUT_SET",
        domain: "workouts",
        params: {
          exerciseName: exName,
          exerciseIndex: activeContext.activeExerciseIndex,
          sets,
        },
      };
    }
  }

  if (activeContext?.awaitingParam === "time" && activeContext?.activeTaskTitle) {
    const hasTimeAnswer =
      (/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(lower) ||
        /\b\d{1,2}:\d{2}\b/.test(lower) ||
        /\b(?:at|for|by)\s+\d{1,2}\b/i.test(lower) ||
        /^\s*\d{1,2}\s*$/i.test(lower) ||
        /\b(morning|afternoon|evening)\b/i.test(lower)) &&
      !FOOD_KEYWORD_REGEX.test(lower) &&
      !/\b(reps?|sets?|kg|lbs|km)\b/i.test(lower);

    if (hasTimeAnswer) {
      const title = activeContext.activeTaskTitle;
      let duration = 25;
      const durMatch = text.match(/(\d+)\s*(?:min|minute)/i);
      if (durMatch) duration = parseInt(durMatch[1], 10);

      let scheduledTime = "17:00";
      const timeMatch =
        text.match(/(?:at|for|by)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i) ||
        text.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
      if (timeMatch) scheduledTime = parseTimeString(timeMatch[1]);

      return {
        type: "CREATE_TASK",
        domain: "tasks",
        params: {
          title,
          durationMinutes: duration,
          scheduledTime,
        },
      };
    }
  }

  // C. Awaiting Title for Task
  if (activeContext?.awaitingParam === "title" && activeContext?.activeTaskTime) {
    const isTaskTitleAnswer =
      !FOOD_KEYWORD_REGEX.test(lower) &&
      !/\b(reps?|sets?|kg|lbs|km)\b/i.test(lower) &&
      text.length > 1;

    if (isTaskTitleAnswer) {
      const scheduledTime = activeContext.activeTaskTime;
      let title = text.replace(/^(?:schedule|add|task\s*:?|plan)\s+/i, "").trim();
      let duration = 25;
      const durMatch = text.match(/(\d+)\s*(?:min|minute)/i);
      if (durMatch) duration = parseInt(durMatch[1], 10);

      title = title.replace(/\b\d+\s*min(?:ute)?s?\s*/i, "").trim();
      title = title ? title.charAt(0).toUpperCase() + title.slice(1) : "Scheduled Task";

      return {
        type: "CREATE_TASK",
        domain: "tasks",
        params: {
          title,
          durationMinutes: duration,
          scheduledTime,
          dueDate: referenceDate || new Date().toLocaleDateString("en-CA"),
        },
      };
    }
  }

  // D. Awaiting Food Items for Meal
  if (activeContext?.awaitingParam === "title" && activeContext?.activeMealSlot) {
    const mealType = activeContext.activeMealSlot;
    const rawItems = text
      .split(/,|\band\b|\bwith\b/i)
      .map((s) => s.replace(/^[\s:,-]+|[\s:,-]+$/g, "").trim())
      .filter((s) => s.length > 1 && !/^(my|a|an|the|also|to|in|for|meal|meals|food)$/i.test(s));

    if (rawItems.length > 0) {
      const items: DietItemInput[] = rawItems.map((name) => ({ name }));
      return {
        type: "UPSERT_MEAL",
        domain: "meals",
        params: {
          mealType,
          items,
        },
      };
    }
  }

  // E. Awaiting Exercise Name for Workout
  if (activeContext?.awaitingParam === "exerciseName") {
    let exName = text.replace(/^(?:add|workout|exercise|log)\s+/i, "").trim();
    if (exName) {
      let setsCount = 3;
      let reps = 10;
      let weight = 0;
      const setCountMatch = text.match(/(\d+)\s*sets?/i);
      const repMatch = text.match(/(\d+)\s*reps?/i);
      const weightMatch = text.match(/(?:at|with|@)\s*(\d+(?:\.\d+)?)\s*(?:kg|lbs)?/i);
      if (setCountMatch) setsCount = parseInt(setCountMatch[1], 10);
      if (repMatch) reps = parseInt(repMatch[1], 10);
      if (weightMatch) weight = parseFloat(weightMatch[1]);

      exName = exName
        .replace(/\b\d+\s*sets?\b/i, "")
        .replace(/\b(?:of\s+)?\d+\s*reps?\b/i, "")
        .replace(/(?:at|with|@)\s*\d+(?:\.\d+)?\s*(?:kg|lbs)?/i, "")
        .trim();
      exName = exName.charAt(0).toUpperCase() + exName.slice(1);

      const sets: WorkoutSetInput[] = Array.from({ length: setsCount }, () => ({
        reps,
        weight,
        unit: "kg",
        completed: true,
      }));

      return {
        type: "ADD_EXERCISE",
        domain: "workouts",
        params: {
          exerciseName: exName || "Exercise",
          sets,
        },
      };
    }
  }

  // ── 1. DAILY RITUALS & BENTO HABITS (Hydration, Steps, Journal) ──────────────
  const isHydrationAndSteps =
    /\b(\d+[\d,]*)\s*(?:ml|l|liters?)\b/i.test(lower) &&
    /\b(\d+[\d,]*)\s*steps\b/i.test(lower);

  if (isHydrationAndSteps) {
    const stepsMatch = lower.match(/(\d+[\d,]*)\s*steps/i);
    const waterVal = waterMl(lower) ?? 1000;
    const stepsVal = stepsMatch ? parseInt(stepsMatch[1].replace(/,/g, ""), 10) : 8000;

    return {
      type: "LOG_RITUAL",
      domain: "rituals",
      params: {
        ritualType: "hydration_and_steps",
        amountMl: waterVal,
        steps: stepsVal,
      },
    };
  }

  const isHydration = ONLY_WATER_REGEX.test(lower) ||
    /\b(log|drank|drink|hydrat\w*)\b/i.test(lower) &&
    /\b(\d+[\d,]*\s*(?:ml|l|liters?|glasses?)|water)\b/i.test(lower) &&
    // "Remind me to drink 2 litres of water" is a task, and "should I…" is a question. Neither was drunk.
    !/\b(remind|reminder|task|schedule|should|need to|want to|have to|how much)\b/i.test(lower) &&
    !/\b(tea|chai|coffee|milk|shake|lassi|buttermilk|smoothie)\b/i.test(lower);

  if (isHydration) {
    const amountMl = waterMl(lower) ?? 500;

    return {
      type: "LOG_RITUAL",
      domain: "rituals",
      params: {
        ritualType: "hydration",
        amountMl,
      },
    };
  }

  const isSteps =
    /\b(\d+[\d,]*)\s*steps\b/i.test(lower) &&
    /\b(log|walked|taken|steps?)\b/i.test(lower);

  if (isSteps) {
    const match = lower.match(/(\d+[\d,]*)\s*steps/i);
    const steps = match ? parseInt(match[1].replace(/,/g, ""), 10) : 5000;
    return {
      type: "LOG_RITUAL",
      domain: "rituals",
      params: {
        ritualType: "steps",
        steps,
      },
    };
  }

  const isJournal =
    /\b(save\s+evening\s+reflection|evening\s+reflection|evening\s+journal|journal\s+reflection)\b/i.test(lower);

  if (isJournal) {
    const reflection = text.replace(/^(save\s+)?(evening\s+)?(reflection|journal)\s*:\s*/i, "").trim();
    return {
      type: "LOG_RITUAL",
      domain: "rituals",
      params: {
        ritualType: "journal",
        reflection: reflection || "Reflected on daily wins and momentum.",
      },
    };
  }

  // ── 2. SPRINTS & STUDY MILESTONES (Placement Sprint / LeetCode) ─────────────
  const isSprintProgress =
    /\b(solved|completed)\b.*\b(leetcode|codeforces|hackerrank|placement|dsa|algorithm)\b/i.test(lower) ||
    /\bon\s+leetcode\b/i.test(lower);

  if (isSprintProgress) {
    let problems: string[] = [];
    const probMatch = text.match(/solved\s+([a-zA-Z0-9\s,]+?)\s+(?:on\s+leetcode|using\b)/i);
    if (probMatch) {
      problems = probMatch[1]
        .split(/,|\band\b/i)
        .map((p) => p.trim())
        .filter((p) => p.length > 2);
    } else {
      problems = ["Algorithm Problem"];
    }

    let topic = "dsa";
    const topicMatch = text.match(/using\s+([a-zA-Z\s]+)$/i);
    if (topicMatch) topic = topicMatch[1].trim();

    return {
      type: "UPDATE_SPRINT_PROGRESS",
      domain: "sprints",
      params: {
        platform: "LeetCode",
        problems,
        topic,
        count: problems.length,
      },
    };
  }

  // ── 3. TASKS & SCHEDULES (Execution Studio) ─────────────────────────────────
  const isRescheduleTask =
    /\b(move|reschedule|shift|push)\b/i.test(lower) &&
    /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)?|\b\d{1,2}\s*(?:am|pm))\b/i.test(lower) &&
    !FOOD_KEYWORD_REGEX.test(lower) &&
    !/\b(workout|exercise)\b/i.test(lower);

  if (isRescheduleTask) {
    const timeMatch = text.match(/(?:to\s+|at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
    const scheduledTime = timeMatch ? parseTimeString(timeMatch[1]) : "18:00";

    let taskTitle = activeContext?.activeTaskTitle;
    const titleMatch = text.match(/(?:move|reschedule|shift)\s+(?:that\s+|the\s+)?([a-zA-Z\s]+?)\s+(?:to\s+|at\s+)?\d/i);
    if (titleMatch) taskTitle = titleMatch[1].trim();

    return {
      type: "RESCHEDULE_TASK",
      domain: "tasks",
      params: {
        taskId: activeContext?.activeTaskId,
        taskTitle,
        scheduledTime,
      },
    };
  }

  const isCompleteTask =
    /\b(mark|check\s+off|complete)\b/i.test(lower) &&
    /\b(task|sprint|coding\s+sprint|session|focus\s+block)\b/i.test(lower) &&
    !/\b(workout|push\s+day|exercise)\b/i.test(lower);

  if (isCompleteTask) {
    let taskTitle = activeContext?.activeTaskTitle;
    const titleMatch = text.match(/(?:mark|check\s+off|complete)\s+(?:the\s+|that\s+)?([a-zA-Z0-9\s-]+?)(?:\s+(?:as\s+completed|as\s+done|task))?$/i);
    if (titleMatch) taskTitle = titleMatch[1].trim();

    return {
      type: "COMPLETE_TASK",
      domain: "tasks",
      params: {
        taskId: activeContext?.activeTaskId,
        taskTitle,
      },
    };
  }

  const isDeleteTask =
    /\b(remove|delete)\b/i.test(lower) &&
    /\b(task|sprint|\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+task)\b/i.test(lower) &&
    !/\b(workout|exercise|meal|food)\b/i.test(lower);

  if (isDeleteTask) {
    const timeMatch = text.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+task/i);
    const scheduledTime = timeMatch ? parseTimeString(timeMatch[1]) : undefined;

    return {
      type: "DELETE_TASK",
      domain: "tasks",
      params: {
        taskId: activeContext?.activeTaskId,
        taskTitle: activeContext?.activeTaskTitle,
        scheduledTime,
      },
    };
  }

  // Create Task / Today's Plan
  const hasExplicitTaskDomainWord =
    /\b(today's\s+plan|today's\s+schedule|coding\s+sprint|placement\s+sprint|sprint|focus\s+block|deep\s+work|task|tasks)\b/i.test(lower);

  const isCreateTask =
    (/\b(add|schedule|create|plan\s+a|plan)\b/i.test(lower) &&
     /\b(today's\s+plan|in\s+today's\s+plan|to\s+today's\s+plan|min\s+coding\s+sprint|coding\s+sprint|placement\s+sprint|sprint|focus\s+block|deep\s+work|task|session\s+at|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|plan\s+for|high\s+priority\s+for)\b/i.test(lower) &&
     !/\b(workout|push\s+day|exercise|chapatis?|rice|meal|lunch|dinner|breakfast|food)\b/i.test(lower) &&
     !(FOOD_KEYWORD_REGEX.test(lower) && !hasExplicitTaskDomainWord)) ||
    /\b(today's\s+plan|add\s+(?:to\s+)?today's\s+plan|in\s+today's\s+plan)\b/i.test(lower) ||
    /\b(add\s+(?:this\s+)?to\s+(?:my\s+)?tasks?|to\s+my\s+tasks?|to\s+tasks?|in\s+my\s+tasks?)\b/i.test(lower);

  if (isCreateTask) {
    const cleanedTask = cleanFallbackTaskInput(text, referenceDate);
    if (cleanedTask) {
      return {
        type: "CREATE_TASK",
        domain: "tasks",
        params: {
          title: cleanedTask.title,
          durationMinutes: cleanedTask.durationMinutes,
          scheduledTime: cleanedTask.scheduledTime,
          dueDate: cleanedTask.dueDate,
          priority: cleanedTask.priority,
        },
      };
    }

    const timeMatch =
      text.match(/(?:at|for|by)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i) ||
      text.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);

    const isTodayPlan = /\b(today's\s+plan|to\s+today's\s+plan|in\s+today's\s+plan|today's\s+schedule)\b/i.test(lower);
    const hasRelativeTime = /\b(morning|afternoon|evening|night)\b/i.test(lower);

    let title = text
      .replace(/^(?:and\s+)?(?:also\s+)?(?:add\s+|schedule\s+|create\s+|plan\s+a\s+|plan\s+)?(?:a\s+)?(?:to\s+|in\s+)?(?:today's\s+plan|today's\s+schedule|plan|task)\s*(?:for\s+)?/i, "")
      .replace(/(?:for\s+|with\s+)?(?:high|medium|low)\s+priority\s*(?:for\s+)?/i, "")
      .replace(/\b\d+\s*min(?:ute)?s?\s*/i, "")
      .replace(/\s+(?:to\s+(?:today's|my)\s+schedule|to\s+today)$/i, "")
      .replace(/\s+(?:at|for|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i, "")
      .replace(/^(?:for\s+|to\s+)/i, "")
      .trim();

    if (
      !title ||
      /^(?:a\s+)?task$/i.test(title.trim()) ||
      /^(?:at|for|by\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i.test(title.trim()) ||
      /^\d{1,2}:\d{2}$/.test(title.trim())
    ) {
      title = "";
    }

    if (!title || /^(?:a\s+)?task$/i.test(title.trim())) {
      const timeStr = timeMatch ? ` for ${timeMatch[1]}` : "";
      return {
        type: "CLARIFICATION_NEEDED",
        domain: "tasks",
        missingParam: "title",
        clarificationMessage: `What task would you like to schedule${timeStr}?`,
        suggestedActions: [
          { label: "Deep Work block", prompt: `Deep Work${timeMatch ? ` at ${timeMatch[1]}` : " at 5:00 PM"}` },
          { label: "Review Pull Request", prompt: `Review PR${timeMatch ? ` at ${timeMatch[1]}` : " at 5:00 PM"}` },
          { label: "Study DSA Algorithms", prompt: `Study DSA${timeMatch ? ` at ${timeMatch[1]}` : " at 5:00 PM"}` },
        ],
        updatedContext: {
          ...(activeContext || {}),
          activeTaskTime: timeMatch ? parseTimeString(timeMatch[1]) : "17:00",
          awaitingParam: "title",
        },
      };
    }

    if (!timeMatch && !isTodayPlan && !hasRelativeTime) {
      const cleanTitle = (title || "placement sprint").replace(/\b\w/g, (c) => c.toUpperCase());
      return {
        type: "CLARIFICATION_NEEDED",
        domain: "tasks",
        missingParam: "time",
        clarificationMessage: `What time would you like to schedule the ${cleanTitle} for?`,
        suggestedActions: [
          { label: "Schedule for 5:00 PM", prompt: "Schedule for 5:00 PM" },
          { label: "25 min block", prompt: "25 min block at 4:00 PM" },
          { label: "Add to Morning rituals", prompt: "Schedule for 9:00 AM" },
        ],
        updatedContext: {
          ...(activeContext || {}),
          activeTaskTitle: cleanTitle,
          awaitingParam: "time",
        },
      };
    }
  }

  // ── 4. WORKOUT & TRAINING STUDIO ────────────────────────────────────────────

  // A. Start Workout
  const isStartWorkout =
    /\b(start|begin)\s+(push\s+day|pull\s+day|leg\s+day|workout|upper\s+body|lower\s+body|[a-zA-Z0-9\s-]+day)\b/i.test(lower);

  if (isStartWorkout) {
    const title = text.replace(/^(start|begin)\s+/i, "").trim() || "Push Day";
    return {
      type: "START_WORKOUT",
      domain: "workouts",
      params: {
        routineTitle: title,
      },
    };
  }

  // B. Complete Workout
  const isCompleteWorkout =
    /\b(finish|end|complete)\s+(workout|session|training)\b/i.test(lower);

  if (isCompleteWorkout) {
    return {
      type: "COMPLETE_WORKOUT",
      domain: "workouts",
      params: {
        durationMinutes: 45,
      },
    };
  }

  // C.1 Timed / Isometric Exercise: "Plank for 45 seconds", "add in training for plank for 45 seconds", "wall sit for 60s"
  const isTimedExercise =
    (/\b(in\s+training|in\s+workout|for\s+training|to\s+workout|training\s+for)\b/i.test(lower) ||
     /\b(plank|side\s+plank|wall\s+sit|dead\s+hang|l-sit|hollow\s+body|hold)\b/i.test(lower)) &&
    /\b(\d+)\s*(?:seconds?|secs?|s\b|minutes?|mins?|m\b)/i.test(lower);

  if (isTimedExercise) {
    const durMatch = text.match(/(\d+)\s*(seconds?|secs?|s\b|minutes?|mins?|m\b)/i);
    let durationSeconds = 45;
    if (durMatch) {
      const val = parseInt(durMatch[1], 10);
      const unit = durMatch[2].toLowerCase();
      durationSeconds = unit.startsWith("m") ? val * 60 : val;
    }

    let exName = "Plank";
    const nameMatch = text.match(/(?:(?:also\s+)?add\s+)?(?:in\s+training\s+for|in\s+workout\s+for|for\s+training\s+for|to\s+workout\s+for|training\s+for\s+)?([a-zA-Z\s]+?)\s+(?:for\s+)?\d+\s*(?:seconds?|secs?|s\b|minutes?|mins?|m\b)/i);
    if (nameMatch && nameMatch[1].trim()) {
      let raw = nameMatch[1].trim();
      raw = raw.replace(/^(?:also\s+)?(?:add\s+)?(?:in\s+|for\s+|to\s+)?(?:training|workout)?\s*(?:for\s+)?/i, "").trim();
      if (raw) exName = raw.replace(/\b\w/g, (c) => c.toUpperCase());
    }

    const sets: WorkoutSetInput[] = [
      {
        reps: 1,
        durationSeconds,
        weight: 0,
        unit: "bodyweight",
        completed: true,
      },
    ];

    return {
      type: "ADD_EXERCISE",
      domain: "workouts",
      params: {
        exerciseName: exName,
        sets,
      },
    };
  }

  // C.2 Add Exercise (sets & reps): "Add Lateral Raises 3 sets of 15 reps at 10kg"
  const isAddExercise =
    /\badd\s+([a-zA-Z\s]+?)\s+(\d+)\s+sets?\s+(?:of\s+)?(\d+)\s*reps?/i.test(lower);

  if (isAddExercise) {
    const match = text.match(/\badd\s+([a-zA-Z\s]+?)\s+(\d+)\s+sets?\s+(?:of\s+)?(\d+)\s*reps?(?:\s*(?:at|with|@)\s*(\d+(?:\.\d+)?)\s*(?:kg|lbs)?)?/i);
    const exName = match ? match[1].trim() : "Exercise";
    const setsCount = match ? parseInt(match[2], 10) : 3;
    const reps = match ? parseInt(match[3], 10) : 10;
    const weight = match && match[4] ? parseFloat(match[4]) : 10;

    const sets: WorkoutSetInput[] = Array.from({ length: setsCount }, () => ({
      reps,
      weight,
      unit: "kg",
      completed: true,
    }));

    return {
      type: "ADD_EXERCISE",
      domain: "workouts",
      params: {
        exerciseName: exName,
        sets,
      },
    };
  }

  // C.3 Cardio Movements (Running, Cycling, Treadmill, etc.)
  // Only cardio that happened and has a time or distance: "Should I go for a run?"
  // and "I want to run 10 km" are not something to save.
  const cardioMinutes = readMinutes(/^\s*\d+\s*$/.test(text) ? undefined : text);
  const cardioKm = readDistanceKm(/^\s*\d+\s*$/.test(text) ? undefined : text);
  const isCardioMovement =
    (cardioMinutes !== undefined || cardioKm !== undefined) &&
    cardioActivity(lower) !== undefined &&
    /^\d|^(?:running|run|jogging|cycling|treadmill|rowing|swimming|walking)\b|\b(?:add|log|save|record|track|did|done|went|had|completed|finished)\b/i.test(lower) &&
    !/\?|^(?:should|shall|can|could|would|will|is|are|am|do|does|did|how|what|which|when|where|why|who)\b|\b(?:tomorrow|want(?:s|ed)?\s+to|going\s+to|gonna|plan(?:ning)?\s+to|hope\s+to|need\s+to|will|should|next\s+(?:week|month|year))\b/i.test(lower) &&
    /\b(running|run|jogging|jog|cycling|cycle|biking|bike|treadmill|rowing|swimming|walking|elliptical|stairmaster)\b/i.test(lower) &&
    !/\b(meal|breakfast|lunch|dinner|snack|food)\b/i.test(lower);

  if (isCardioMovement) {
    let exName = "Running";
    if (/\b(running|run|jogging|jog)\b/i.test(lower)) exName = "Running";
    else if (/\b(cycling|cycle|biking|bike)\b/i.test(lower)) exName = "Cycling";
    else if (/\btreadmill\b/i.test(lower)) exName = "Treadmill";
    else if (/\b(rowing|row)\b/i.test(lower)) exName = "Rowing";
    else if (/\b(swimming|swim)\b/i.test(lower)) exName = "Swimming";
    else if (/\b(walking|walk)\b/i.test(lower)) exName = "Walking";
    else if (/\belliptical\b/i.test(lower)) exName = "Elliptical";
    else if (/\bstairmaster\b/i.test(lower)) exName = "Stairmaster";

    const distance = cardioKm;
    const distanceUnit = "km";
    const durationSeconds = cardioMinutes === undefined ? undefined : Math.round(cardioMinutes * 60);

    return {
      type: "ADD_EXERCISE",
      domain: "workouts",
      params: {
        date: resolveRelativeDate(text, referenceDate),
        exerciseName: exName,
        movementType: "cardio",
        distance,
        distanceUnit,
        durationSeconds,
        sets: [
          {
            setNumber: 1,
            reps: 1,
            distance,
            distanceUnit,
            durationSeconds,
            weight: 0,
            unit: "km",
            completed: true,
          },
        ],
      },
    };
  }

  // C.4 Calisthenics / Bodyweight Movements (Skipping, Pull Ups, Push Ups, Dips, etc.)
  const isCalisthenicsMovement =
    /\b(skipping|skip\s*rope|jump\s*rope|pull\s*ups?|chin\s*ups?|push\s*ups?|dips?|crunches|sit\s*ups?|burpees|jumping\s*jacks?)\b/i.test(lower) &&
    !/\b(meal|breakfast|lunch|dinner|snack|food)\b/i.test(lower);

  if (isCalisthenicsMovement) {
    let exName = "Skipping";
    if (/\b(skipping|skip\s*rope|jump\s*rope)\b/i.test(lower)) exName = "Skipping";
    else if (/\bpull\s*ups?\b/i.test(lower)) exName = "Pull Ups";
    else if (/\bchin\s*ups?\b/i.test(lower)) exName = "Chin Ups";
    else if (/\bpush\s*ups?\b/i.test(lower)) exName = "Push Ups";
    else if (/\bdips?\b/i.test(lower)) exName = "Dips";
    else if (/\bcrunches\b/i.test(lower)) exName = "Crunches";
    else if (/\bsit\s*ups?\b/i.test(lower)) exName = "Sit Ups";
    else if (/\bburpees\b/i.test(lower)) exName = "Burpees";
    else if (/\bjumping\s*jacks?\b/i.test(lower)) exName = "Jumping Jacks";

    let setsCount = 3;
    let reps = 15;

    const repsThenSetsMatch = text.match(/(\d+)\s*reps?\s*(?:in\s+|for\s+|,?\s*)?(\d+)\s*sets?/i);
    const setsThenRepsMatch = text.match(/(\d+)\s*sets?\s*(?:of\s+|,\s*|\s+)?(\d+)\s*reps?/i);

    if (repsThenSetsMatch) {
      reps = parseInt(repsThenSetsMatch[1], 10);
      setsCount = parseInt(repsThenSetsMatch[2], 10);
    } else if (setsThenRepsMatch) {
      setsCount = parseInt(setsThenRepsMatch[1], 10);
      reps = parseInt(setsThenRepsMatch[2], 10);
    } else {
      const singleRepsMatch = text.match(/(\d+)\s*reps?/i);
      const singleSetsMatch = text.match(/(\d+)\s*sets?/i);
      if (singleRepsMatch) reps = parseInt(singleRepsMatch[1], 10);
      if (singleSetsMatch) setsCount = parseInt(singleSetsMatch[1], 10);
    }

    const sets: WorkoutSetInput[] = Array.from({ length: setsCount }, (_, i) => ({
      setNumber: i + 1,
      reps,
      weight: 0,
      unit: "bodyweight",
      completed: true,
    }));

    return {
      type: "ADD_EXERCISE",
      domain: "workouts",
      params: {
        date: resolveRelativeDate(text, referenceDate),
        exerciseName: exName,
        movementType: "calisthenics",
        sets,
      },
    };
  }

  // D. Delete Exercise
  const isDeleteExercise =
    /\b(remove|delete)\s+([a-zA-Z\s]+?)\s+(?:from\s+(?:this\s+)?workout)\b/i.test(lower);

  if (isDeleteExercise) {
    const match = text.match(/\b(remove|delete)\s+([a-zA-Z\s]+?)\s+(?:from\s+(?:this\s+)?workout)\b/i);
    const exName = match ? match[2].trim() : "";
    return {
      type: "DELETE_EXERCISE",
      domain: "workouts",
      params: {
        exerciseName: exName,
      },
    };
  }

  // E. Rep Delta Multi-Turn Update
  const isRepDelta =
    /\badd\s+(\d+)\s+more\s+reps?\b/i.test(lower) ||
    /\b(\d+)\s+more\s+reps?\b/i.test(lower);

  if (isRepDelta) {
    const deltaMatch = lower.match(/(\d+)\s+more\s+reps?/i);
    const repDelta = deltaMatch ? parseInt(deltaMatch[1], 10) : 2;

    return {
      type: "UPDATE_WORKOUT_SET",
      domain: "workouts",
      params: {
        exerciseName: activeContext?.activeExerciseName || "Workout Exercise",
        exerciseIndex: activeContext?.activeExerciseIndex ?? 0,
        repDelta,
        sets: [{ reps: 10 + repDelta, unit: "kg", completed: true }],
      },
    };
  }

  // F. Ordinal Exercise Targeting & Set Updates
  let exerciseIndex: number | undefined = undefined;
  if (/\b(?:that\s+)?first\s+exercise\b|\b1st\s+exercise\b|\bexercise\s*#?1\b/i.test(text)) {
    exerciseIndex = 0;
  } else if (/\b(?:that\s+)?second\s+exercise\b|\b2nd\s+exercise\b|\bexercise\s*#?2\b/i.test(text)) {
    exerciseIndex = 1;
  } else if (/\b(?:that\s+)?third\s+exercise\b|\b3rd\s+exercise\b|\bexercise\s*#?3\b/i.test(text)) {
    exerciseIndex = 2;
  } else if (/\b(?:that\s+)?fourth\s+exercise\b|\b4th\s+exercise\b|\bexercise\s*#?4\b/i.test(text)) {
    exerciseIndex = 3;
  }

  const isAppendSet = /\badd\s+(?:a\s+)?(?:\d+(?:th|st|nd|rd)\s+)?set\b/i.test(lower);

  const isWorkoutMutation =
    /\b(change|set|update|log|make|add)\b/i.test(lower) &&
    !FOOD_KEYWORD_REGEX.test(lower) &&
    (/\b(reps?|sets?|weight|kg|lbs|dumbbell|press|squat|bench|deadlift|curl|pulldown|extension|exercise|gym)\b/i.test(lower) ||
      exerciseIndex !== undefined);

  if (isWorkoutMutation) {
    if (/\b(earlier|gym|bench|squats?|press|sets?)\b/i.test(lower)) {
      const cleanedWorkout = cleanFallbackWorkoutInput(text, activeContext, referenceDate);
      if (cleanedWorkout && cleanedWorkout.movements.length > 0) {
        const firstMv = cleanedWorkout.movements[0];
        const isSetChange = /\b(?:reps?\s+to|set\s+to|to\s+\d+\s*reps?)\b/i.test(lower);
        if (!isSetChange) {
          return {
            type: "ADD_EXERCISE",
            domain: "workouts",
            params: {
              date: cleanedWorkout.date,
              exerciseName: firstMv.name,
              sets: firstMv.sets,
            },
          };
        }
      }
    }

    let exerciseName = activeContext?.activeExerciseName || "Workout Exercise";

    const exPatterns = [
      /incline\s+dumbbell\s+press/i,
      /dumbbell\s+press/i,
      /bench\s+press/i,
      /flat\s+bench\s+press/i,
      /flat\s+bench/i,
      /incline\s+bench/i,
      /barbell\s+squats?/i,
      /deadlifts?/i,
      /bicep\s+curls?/i,
      /lat\s+pulldowns?/i,
      /leg\s+press/i,
    ];

    for (const pat of exPatterns) {
      const match = text.match(pat);
      if (match) {
        exerciseName = match[0].replace(/\b\w/g, (c) => c.toUpperCase());
        break;
      }
    }

    let reps = 10;
    const repsMatch =
      text.match(/reps?\s+to\s+(\d+)/i) ||
      text.match(/(?:to\s+|set\s+to\s+)?(\d+)\s*reps?/i) ||
      text.match(/of\s+(\d+)\s*reps?/i) ||
      text.match(/to\s+(\d+)\s*(?:reps?)?/i);
    if (repsMatch) {
      reps = parseInt(repsMatch[1], 10) || 10;
    }

    let weight = 0;
    const weightMatch =
      text.match(/(?:at|with|@)\s*(\d+(?:\.\d+)?)\s*(?:kg|lbs)?/i) ||
      text.match(/(\d+(?:\.\d+)?)\s*kg/i);
    if (weightMatch) {
      weight = parseFloat(weightMatch[1]) || 0;
    }

    if (!repsMatch && !weightMatch && !isAppendSet && exerciseIndex === undefined) {
      if (!exerciseName || exerciseName === "Workout Exercise") {
        return {
          type: "CLARIFICATION_NEEDED",
          domain: "workouts",
          missingParam: "exerciseName",
          clarificationMessage: "Which exercise would you like to add, and how many sets and reps?",
          suggestedActions: [
            { label: "Bench Press 3x10", prompt: "Add Bench Press 3 sets of 10 reps @ 60kg" },
            { label: "Barbell Squats 3x10", prompt: "Add Barbell Squats 3 sets of 10 reps @ 80kg" },
            { label: "Pull Ups 3x10", prompt: "Add Pull Ups 3 sets of 10 reps" },
          ],
          updatedContext: {
            ...(activeContext || {}),
            awaitingParam: "exerciseName",
          },
        };
      }

      return {
        type: "CLARIFICATION_NEEDED",
        domain: "workouts",
        missingParam: "sets",
        clarificationMessage: `I've noted the ${exerciseName}. How many reps and what weight did you complete?`,
        suggestedActions: [
          { label: "10 reps @ 24kg", prompt: "10 reps at 24kg" },
          { label: "12 reps @ 20kg", prompt: "12 reps at 20kg" },
          { label: "3 sets of 10", prompt: "3 sets of 10 reps" },
        ],
        updatedContext: {
          ...(activeContext || {}),
          activeExerciseName: exerciseName,
          awaitingParam: "sets",
        },
      };
    }

    return {
      type: "UPDATE_WORKOUT_SET",
      domain: "workouts",
      params: {
        exerciseName,
        exerciseIndex,
        isAppendSet,
        sets: [{ reps, weight, unit: "kg", completed: true }],
      },
    };
  }

  // ── 5. DIET / MEAL UPSERT OR APPEND (Fuel Studio) ───────────────────────────
  const isDeleteMeal =
    /\b(delete|remove)\b/i.test(lower) &&
    /\b(breakfast|lunch|dinner|snack|meal)\b/i.test(lower) &&
    !/\b(exercise|workout|task)\b/i.test(lower);

  if (isDeleteMeal) {
    let mealType = "lunch";
    if (/\bbreakfast\b/i.test(lower)) mealType = "breakfast";
    else if (/\bdinner\b/i.test(lower)) mealType = "dinner";
    else if (/\bsnack\b/i.test(lower)) mealType = "snack";

    return {
      type: "DELETE_MEAL",
      domain: "meals",
      params: {
        mealType,
        entryId: activeContext?.activeMealId,
      },
    };
  }

  const isQuestionQuery =
    !/\b(add\s+this|log\s+this|track\s+this|save\s+this|i'd\s+around|i\s+had\s+around|i\s+ate\s+around|i\s+ate|i\s+had|i've\s+had)\b/i.test(lower) &&
    (/^(?:what|how|when|where|which|who|why|did|do|does|is|are|was|were|have|has|can|could|should|would|show|list|tell|check|review|calculate|analyze|analyse)\b/i.test(
      lower
    ) ||
    (/\?$/.test(text) && !/^(?:add|log|track|save|record)\b/i.test(lower)));

  const hasExplicitMealSlotRef =
    /^(?:(?:in|for|to)\s+)?(?:my\s+)?(?:breakfast|lunch|dinner|snack)\s*[:\-]\s*\S/i.test(lower) ||
    /\b(?:in|for|to)\s+(?:my\s+)?(?:breakfast|lunch|dinner|snack)\b/i.test(lower);

  // "I don't eat eggs", "I usually have dinner at 10": about the person, not a meal they just had.
  const isAboutHabits =
    !/\b(log|add|track|append|record|save|ate|had)\b/i.test(lower) &&
    (/\bi\s+(?:do\s*n['’]?o?t|never|can['’]?t|cannot|avoid|hate|stopped|usually|normally|generally|always)\s+(?:\w+\s+)?(?:eat|eating|have|having|drink|drinking|like)\b/i.test(lower) ||
      /\bi\s+(?:eat|have)\s+(?:my\s+)?(?:breakfast|lunch|dinner)\s+(?:at|around|by|after|before|late|early)\b/i.test(lower));

  const isMealMutation =
    !isQuestionQuery &&
    !isAboutHabits &&
    (/\b(log|add|track|append|record|save|ate|eat|had|have|i'd)\b/i.test(lower) ||
      hasExplicitMealSlotRef) &&
    FOOD_KEYWORD_REGEX.test(lower);

  const isFollowUpAdd =
    !isQuestionQuery &&
    /\b(also\s+add|actually,\s*also\s+add|add\s+another|include)\b/i.test(lower);

  if (isMealMutation || isFollowUpAdd) {
    const cleanedMeal = cleanFallbackMealInput(text, activeContext, allUserText, referenceDate);

    if (!cleanedMeal || cleanedMeal.items.length === 0) {
      let mealType = "lunch";
      if (/\bbreakfast\b/i.test(lower)) mealType = "breakfast";
      else if (/\blunch\b/i.test(lower)) mealType = "lunch";
      else if (/\bdinner\b/i.test(lower)) mealType = "dinner";
      else if (/\bsnack\b/i.test(lower)) mealType = "snack";
      else if (activeContext?.activeMealSlot) mealType = activeContext.activeMealSlot;

      if (hasExplicitMealSlotRef || /\b(breakfast|lunch|dinner|snack|meal)\b/i.test(lower)) {
        const slotCapitalized = mealType.charAt(0).toUpperCase() + mealType.slice(1);
        return {
          type: "CLARIFICATION_NEEDED",
          domain: "meals",
          missingParam: "title",
          clarificationMessage: `What did you have for ${slotCapitalized}? (e.g. 2 rotis with dal and salad)`,
          suggestedActions: [
            { label: "2 rotis and dal", prompt: `2 rotis and dal for ${mealType}` },
            { label: "Rice and paneer", prompt: `Rice and paneer for ${mealType}` },
            { label: "Oatmeal with milk", prompt: `Oatmeal with milk for ${mealType}` },
          ],
          updatedContext: {
            ...(activeContext || {}),
            activeMealSlot: mealType,
            awaitingParam: "title",
          },
        };
      }
      return null;
    }

    return {
      type: "UPSERT_MEAL",
      domain: "meals",
      params: {
        date: cleanedMeal.date,
        mealType: cleanedMeal.mealType,
        mealName: cleanedMeal.mealName,
        items: cleanedMeal.items,
      },
    };
  }

  return null;
}

/**
 * Deterministically detect multiple state mutation intents across all 5 editable domains
 * with compound sentence segmentation and entity reference continuity.
 */
export function parseMutationIntents(
  message: string,
  activeContext?: OrbitEntityContext,
  allUserText?: string,
  referenceDate?: string
): (ParsedMutation | ClarificationResult)[] {
  const segments = splitCompoundPrompt(message);
  if (segments.length === 0) return [];

  const results: (ParsedMutation | ClarificationResult)[] = [];
  let currentContext = { ...(activeContext || {}) };

  for (const segment of segments) {
    const parsed = parseSingleMutationIntent(segment, currentContext, allUserText, referenceDate);
    if (parsed) {
      results.push(parsed);
      if (parsed.type === "UPSERT_MEAL" || parsed.type === "MODIFY_MEAL") {
        currentContext.activeMealSlot = (parsed.params as any)?.mealType || currentContext.activeMealSlot;
      } else if (parsed.type === "UPDATE_WORKOUT_SET" || parsed.type === "ADD_EXERCISE") {
        currentContext.activeExerciseName = (parsed.params as any)?.exerciseName || currentContext.activeExerciseName;
      } else if (parsed.type === "CREATE_TASK" || parsed.type === "RESCHEDULE_TASK") {
        currentContext.activeTaskTitle = (parsed.params as any)?.title || (parsed.params as any)?.taskTitle || currentContext.activeTaskTitle;
      }

      // If workout had multiple movements in this segment (e.g. "bench press and squats")
      if (parsed.type === "ADD_EXERCISE") {
        const cleanedWorkout = cleanFallbackWorkoutInput(segment, currentContext);
        if (cleanedWorkout && cleanedWorkout.movements.length > 1) {
          for (let i = 1; i < cleanedWorkout.movements.length; i++) {
            const mv = cleanedWorkout.movements[i];
            results.push({
              type: "ADD_EXERCISE",
              domain: "workouts",
              params: {
                exerciseName: mv.name,
                sets: mv.sets,
              },
            });
          }
        }
      }
    }
  }

  return results;
}

/**
 * Deterministically detect state mutation intent (single intent or first of multi-intent batch)
 * maintaining full backwards compatibility.
 */
export function parseMutationIntent(
  message: string,
  activeContext?: OrbitEntityContext,
  allUserText?: string,
  referenceDate?: string
): (ParsedMutation | ClarificationResult) | null {
  const intents = parseMutationIntents(message, activeContext, allUserText, referenceDate);
  return intents.length > 0 ? intents[0] : null;
}

// ── Contextual Follow-Up Suggestion Generator ──────────────────────────────────

export interface SuggestionContextInput {
  orbitContext?: any;
  activeContext?: OrbitEntityContext;
  latestUserMessage?: string;
  /** What Orbit answered, and the follow-ups the model offered with it. */
  reply?: string;
  fromModel?: unknown;
  actionExecuted?: OrbitActionExecuted;
  goals?: { calories?: number; proteinG?: number; carbsG?: number; fatG?: number };
  totals?: { calories?: number; proteinG?: number; carbsG?: number; fatG?: number };
}

/**
 * Up to 3 follow-ups about what the person asked or just logged, never about something else.
 */
export function generateContextualSuggestions(input: SuggestionContextInput): OrbitSuggestedAction[] {
  const suggestions: OrbitSuggestedAction[] = [];
  const domain = input.actionExecuted?.domain;
  const actionType = input.actionExecuted?.type;
  const activeExercise = input.activeContext?.activeExerciseName;
  const activeTask = input.activeContext?.activeTaskTitle;

  const message = input.latestUserMessage ?? "";
  if (!input.actionExecuted) return followUps(message, input.reply ?? "", input.fromModel);
  const own = onTopicOnly(message, input.reply ?? "", input.fromModel);
  if (own.length) return own;

  // A. Tasks domain
  if (domain === "tasks" || actionType === "CREATE_TASK" || actionType === "RESCHEDULE_TASK") {
    if (activeTask) suggestions.push({
      label: "Start 25 min focus timer",
      prompt: `Start my ${activeTask} focus timer`,
    });
    suggestions.push({
      label: "View today's schedule",
      prompt: "Show my scheduled tasks for today",
    });
    suggestions.push(
      activeTask
        ? { label: "Mark task completed", prompt: `Check off the ${activeTask} task` }
        : { label: "What should I do first?", prompt: "Which task should I do first today?" }
    );
    return suggestions.slice(0, 3);
  }

  // B. Workouts domain
  if (domain === "workouts" || actionType === "START_WORKOUT" || actionType === "UPDATE_WORKOUT" || actionType === "UPDATE_WORKOUT_SET" || actionType === "ADD_EXERCISE") {
    if (activeExercise) suggestions.push({
      label: `Log next set for ${activeExercise}`,
      prompt: "Add 2 more reps",
    });
    suggestions.push({
      label: "Move to next exercise",
      prompt: "What is my next exercise in this workout?",
    });
    suggestions.push({
      label: "Finish workout",
      prompt: "Finish workout",
    });
    return suggestions.slice(0, 3);
  }

  // C. Daily Rituals & Habits domain
  if (domain === "rituals" || actionType === "LOG_RITUAL") {
    suggestions.push({
      label: "Add 500 ml of water",
      prompt: "Log 500ml of water",
    });
    suggestions.push({
      label: "What's left for today?",
      prompt: "What is left for me to do today?",
    });
    return suggestions.slice(0, 3);
  }

  // D. Sprints & Study Milestones domain
  if (domain === "sprints" || actionType === "UPDATE_SPRINT_PROGRESS") {
    suggestions.push({
      label: "Next LeetCode problem",
      prompt: "What LeetCode problem should I solve next for the placement sprint?",
    });
    suggestions.push({
      label: "View 60-day placement sprint",
      prompt: "Show my placement sprint progress",
    });
    suggestions.push({
      label: "Schedule coding block",
      prompt: "Add 25 min coding sprint at 5 PM",
    });
    return suggestions.slice(0, 3);
  }

  // E. A saved meal
  suggestions.push({ label: "What should I eat next?", prompt: "What should I eat next?" });
  suggestions.push({ label: "See my remaining protein", prompt: "How many calories and protein do I have left for today?" });
  return suggestions.slice(0, 3);
}
