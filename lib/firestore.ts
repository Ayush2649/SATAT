import { validMealMacros } from "@/lib/nutrition/goals";
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  getDocs, getDoc, query, where, setDoc, deleteField,
} from "firebase/firestore";
import { db } from "./firebase";
import { announceDataChanged, cachedRead, invalidateReads } from "./readCache";
import type { Task, Project, WorkoutSession, BodyWeightEntry, MealEntry, MacroGoals, WorkoutTemplate, NotificationPrefs, MealTemplate, UserProfileDocument } from "@/types";

// ── Projects ───────────────────────────────────────────────────────────────────
async function getProjectsDirect(userId: string): Promise<Project[]> {
  const q = query(collection(db, "projects"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as Project))
    .sort((a, b) => a.createdAt - b.createdAt);
}

async function createProjectDirect(userId: string, name: string, color: string): Promise<Project> {
  const data = { name, color, userId, createdAt: Date.now() };
  const ref = await addDoc(collection(db, "projects"), data);
  return { id: ref.id, ...data };
}

async function ensureStarterProjectDirect(userId: string): Promise<Project> {
  const existing = await getProjects(userId);
  if (existing.length > 0) {
    return existing[0];
  }
  // Idempotently create using deterministic doc ID so concurrent calls/refreshes never duplicate
  const defaultDocRef = doc(db, "projects", `default_${userId}`);
  const snap = await getDoc(defaultDocRef);
  if (snap.exists()) {
    return { id: snap.id, ...snap.data() } as Project;
  }
  const data = {
    name: "General",
    color: "#3E7563",
    userId,
    createdAt: Date.now(),
  };
  await setDoc(defaultDocRef, data, { merge: true });
  return { id: defaultDocRef.id, ...data };
}

async function deleteProjectDirect(projectId: string) {
  await deleteDoc(doc(db, "projects", projectId));
}

// ── Tasks ──────────────────────────────────────────────────────────────────────
async function getAllTasksDirect(userId: string): Promise<Task[]> {
  const q = query(collection(db, "tasks"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as Task))
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function getTasksDirect(userId: string, projectId: string): Promise<Task[]> {
  const q = query(
    collection(db, "tasks"),
    where("userId", "==", userId),
    where("projectId", "==", projectId)
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as Task))
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function createTaskDirect(task: Omit<Task, "id">): Promise<Task> {
  const ref = await addDoc(collection(db, "tasks"), task);
  return { id: ref.id, ...task };
}

/**
 * Fields passed as `undefined` are removed from the document. Firestore rejects
 * raw `undefined` values, which previously made un-completing a task fail.
 */
async function updateTaskDirect(taskId: string, updates: Partial<Task>) {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(updates)) {
    payload[key] = value === undefined ? deleteField() : value;
  }
  await updateDoc(doc(db, "tasks", taskId), payload);
}

async function deleteTaskDirect(taskId: string) {
  await deleteDoc(doc(db, "tasks", taskId));
}

// ── Workouts ───────────────────────────────────────────────────────────────────
async function getWorkoutSessionsDirect(userId: string): Promise<WorkoutSession[]> {
  const q = query(collection(db, "workouts"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as WorkoutSession))
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function saveWorkoutSessionDirect(session: Omit<WorkoutSession, "id">): Promise<WorkoutSession> {
  const ref = await addDoc(collection(db, "workouts"), session);
  return { id: ref.id, ...session };
}

async function updateWorkoutSessionDirect(sessionId: string, updates: Partial<WorkoutSession>) {
  await updateDoc(doc(db, "workouts", sessionId), updates);
}

async function deleteWorkoutSessionDirect(sessionId: string) {
  await deleteDoc(doc(db, "workouts", sessionId));
}

// ── Body Weight ────────────────────────────────────────────────────────────────
async function getBodyWeightEntriesDirect(userId: string): Promise<BodyWeightEntry[]> {
  const q = query(collection(db, "bodyweight"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as BodyWeightEntry))
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function logBodyWeightDirect(entry: Omit<BodyWeightEntry, "id">): Promise<BodyWeightEntry> {
  const ref = await addDoc(collection(db, "bodyweight"), entry);
  return { id: ref.id, ...entry };
}

// ── Meals ──────────────────────────────────────────────────────────────────────
async function getAllMealsDirect(userId: string): Promise<MealEntry[]> {
  const q = query(collection(db, "meals"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as MealEntry));
}

// How far back Home looks: a year of history for the charts, plus a margin.
const HISTORY_DAYS = 400;

/** The first day Home loads history for, as a local YYYY-MM-DD. */
export function historyStartDate(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - HISTORY_DAYS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// The limited query needs a database index (firestore.indexes.json). Until it is
// deployed Firestore refuses the query; remember that so it is not tried on every load.
// Tried again after a while, so an open tab picks the index up once it is deployed.
const INDEX_RETRY_MS = 10 * 60_000;
let mealsIndexMissingAt = 0;
export function __resetIndexMemory(): void { mealsIndexMissingAt = 0; }

/** Meals dated on or after `since`. Falls back to all meals while the index is missing. */
async function getMealsSinceDirect(userId: string, since: string): Promise<MealEntry[]> {
  if (!mealsIndexMissingAt || Date.now() - mealsIndexMissingAt > INDEX_RETRY_MS) {
    try {
      const q = query(collection(db, "meals"), where("userId", "==", userId), where("date", ">=", since));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as MealEntry));
    } catch (err) {
      if ((err as { code?: string })?.code !== "failed-precondition") throw err;
      mealsIndexMissingAt = Date.now();
    }
  }
  const all = await getAllMealsDirect(userId);
  return all.filter((m) => typeof m.date === "string" && m.date >= since);
}

// ── Habits ─────────────────────────────────────────────────────────────────────
export async function getAllHabits(userId: string): Promise<any[]> {
  const q = query(collection(db, "habits"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function getMealsDirect(userId: string, date: string): Promise<MealEntry[]> {
  const q = query(
    collection(db, "meals"),
    where("userId", "==", userId),
    where("date", "==", date)
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as MealEntry))
    .sort((a, b) => a.createdAt - b.createdAt);
}

async function addMealDirect(meal: Omit<MealEntry, "id">): Promise<MealEntry> {
  if (!validMealMacros(meal.macros)) throw new Error("Meal nutrition must be finite and nonnegative, with positive calories.");
  const ref = await addDoc(collection(db, "meals"), meal);
  return { id: ref.id, ...meal };
}

async function updateMealDirect(mealId: string, updates: Partial<MealEntry>) {
  if (updates.macros && !validMealMacros(updates.macros)) {
    throw new Error("Meal nutrition must be finite and nonnegative, with positive calories.");
  }
  await updateDoc(doc(db, "meals", mealId), updates);
}

async function deleteMealDirect(mealId: string) {
  await deleteDoc(doc(db, "meals", mealId));
}

// ── Meal Templates (saved meals) ─────────────────────────────────────────────
async function getMealTemplatesDirect(userId: string): Promise<MealTemplate[]> {
  const q = query(collection(db, "mealTemplates"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as MealTemplate))
    .sort((a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt));
}

async function saveMealTemplateDirect(template: Omit<MealTemplate, "id">): Promise<MealTemplate> {
  const ref = await addDoc(collection(db, "mealTemplates"), template);
  return { id: ref.id, ...template };
}

async function updateMealTemplateDirect(id: string, updates: Partial<MealTemplate>) {
  await updateDoc(doc(db, "mealTemplates", id), updates);
}

async function deleteMealTemplateDirect(id: string) {
  await deleteDoc(doc(db, "mealTemplates", id));
}

// ── Macro Goals ────────────────────────────────────────────────────────────────
async function getMacroGoalsDirect(userId: string): Promise<MacroGoals | null> {
  const docRef = doc(db, "macroGoals", userId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;
  return snap.data() as MacroGoals;
}

async function saveMacroGoalsDirect(userId: string, goals: MacroGoals) {
  await setDoc(doc(db, "macroGoals", userId), goals);
}

// ── Workout Templates ──────────────────────────────────────────────────────────
async function getWorkoutTemplatesDirect(userId: string): Promise<WorkoutTemplate[]> {
  const q = query(collection(db, "workoutTemplates"), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as WorkoutTemplate))
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function saveWorkoutTemplateDirect(template: Omit<WorkoutTemplate, "id">): Promise<WorkoutTemplate> {
  const ref = await addDoc(collection(db, "workoutTemplates"), template);
  return { id: ref.id, ...template };
}

async function deleteWorkoutTemplateDirect(templateId: string): Promise<void> {
  await deleteDoc(doc(db, "workoutTemplates", templateId));
}

// ── Notification Preferences ───────────────────────────────────────────────────
export async function getNotificationPrefs(userId: string): Promise<NotificationPrefs | null> {
  const snap = await getDoc(doc(db, "notificationPrefs", userId));
  if (!snap.exists()) return null;
  return snap.data() as NotificationPrefs;
}

export async function saveNotificationPrefs(userId: string, prefs: NotificationPrefs) {
  await setDoc(doc(db, "notificationPrefs", userId), prefs);
}

// ── User Profile / Baseline ───────────────────────────────────────────────────
export async function getUserProfile(userId: string): Promise<UserProfileDocument | null> {
  const snap = await getDoc(doc(db, "userProfiles", userId));
  if (!snap.exists()) return null;
  return snap.data() as UserProfileDocument;
}

// ── Shared reads ──────────────────────────────────────────────────────────────
// Every list is read through a short-lived cache (lib/readCache.ts), so switching
// tabs or two components asking at once does not download it again. Every function
// that changes data clears its collection, even when the change fails part-way.
function reads<A extends string[], R>(collectionName: string, name: string, fn: (...args: A) => Promise<R>) {
  return (...args: A): Promise<R> => cachedRead(`${collectionName}:${name}:${args.join("|")}`, () => fn(...args));
}
function writes<A extends unknown[], R>(collections: string[], fn: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R> => {
    try {
      return await fn(...args);
    } finally {
      collections.forEach(invalidateReads);
      // Screens that show this data elsewhere (the sidebar's projects) refresh themselves.
      announceDataChanged(collections);
    }
  };
}

export const getProjects = reads("projects", "getProjects", getProjectsDirect);
export const getAllTasks = reads("tasks", "getAllTasks", getAllTasksDirect);
export const getTasks = reads("tasks", "getTasks", getTasksDirect);
export const getWorkoutSessions = reads("workouts", "getWorkoutSessions", getWorkoutSessionsDirect);
export const getBodyWeightEntries = reads("bodyweight", "getBodyWeightEntries", getBodyWeightEntriesDirect);
export const getAllMeals = reads("meals", "getAllMeals", getAllMealsDirect);
export const getMeals = reads("meals", "getMeals", getMealsDirect);
export const getMealsSince = reads("meals", "getMealsSince", getMealsSinceDirect);
export const getMealTemplates = reads("mealTemplates", "getMealTemplates", getMealTemplatesDirect);
export const getMacroGoals = reads("macroGoals", "getMacroGoals", getMacroGoalsDirect);
export const getWorkoutTemplates = reads("workoutTemplates", "getWorkoutTemplates", getWorkoutTemplatesDirect);

export const createProject = writes(["projects"], createProjectDirect);
export const ensureStarterProject = writes(["projects"], ensureStarterProjectDirect);
export const deleteProject = writes(["projects", "tasks"], deleteProjectDirect);
export const createTask = writes(["tasks"], createTaskDirect);
export const updateTask = writes(["tasks"], updateTaskDirect);
export const deleteTask = writes(["tasks"], deleteTaskDirect);
export const saveWorkoutSession = writes(["workouts"], saveWorkoutSessionDirect);
export const updateWorkoutSession = writes(["workouts"], updateWorkoutSessionDirect);
export const deleteWorkoutSession = writes(["workouts"], deleteWorkoutSessionDirect);
export const logBodyWeight = writes(["bodyweight"], logBodyWeightDirect);
export const addMeal = writes(["meals"], addMealDirect);
export const updateMeal = writes(["meals"], updateMealDirect);
export const deleteMeal = writes(["meals"], deleteMealDirect);
export const saveMealTemplate = writes(["mealTemplates"], saveMealTemplateDirect);
export const updateMealTemplate = writes(["mealTemplates"], updateMealTemplateDirect);
export const deleteMealTemplate = writes(["mealTemplates"], deleteMealTemplateDirect);
export const saveMacroGoals = writes(["macroGoals"], saveMacroGoalsDirect);
export const saveWorkoutTemplate = writes(["workoutTemplates"], saveWorkoutTemplateDirect);
export const deleteWorkoutTemplate = writes(["workoutTemplates"], deleteWorkoutTemplateDirect);
