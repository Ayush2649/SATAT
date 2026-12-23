import { validMealMacros } from "@/lib/nutrition/goals";
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  getDocsFromServer, getDocFromServer, query, where, setDoc, deleteField,
  disableNetwork, enableNetwork,
  type DocumentReference, type Query,
} from "firebase/firestore";
import { db } from "./firebase";
import { announceDataChanged, cachedRead, invalidateReads, noteChange, refreshSavedSoon, trackWrite } from "./readCache";
import { readCopy, saveCopy } from "./savedCopy";
import { whenSignedIn } from "./auth/whenSignedIn";
import type { Task, Project, WorkoutSession, BodyWeightEntry, MealEntry, MacroGoals, WorkoutTemplate, NotificationPrefs, MealTemplate, UserProfileDocument } from "@/types";

// ── Reads that cannot hang ────────────────────────────────────────────────────
// Phones often resume with a dead connection, and a plain read then waits on it
// forever. Each read gets a time limit; the first to pass it restarts the connection
// and tries once more, and after that the screen shows its Retry.
// They ask the server only: offline, the library would otherwise answer "no data",
// which looks the same as an account with nothing in it.
export const READ_LIMIT_MS = 8_000;
/** Longer, so a slow connection that is still delivering can finish. */
export const SECOND_READ_LIMIT_MS = 20_000;
const TIMED_OUT = "read-timed-out";
let restarts = 0;
let restarting: Promise<unknown> | null = null;

function withLimit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("The connection timed out."), { code: TIMED_OUT })), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

function restartConnection(): Promise<unknown> {
  restarting ??= withLimit(disableNetwork(db).then(() => enableNetwork(db)), 2_000)
    .catch(() => { /* the second try decides */ })
    .finally(() => { restarting = null; });
  restarts++;
  return restarting;
}

async function bounded<T>(read: () => Promise<T>): Promise<T> {
  const before = restarts;
  try {
    return await withLimit(read(), READ_LIMIT_MS);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === TIMED_OUT) await (restarts === before ? restartConnection() : restarting);
    // Cut off by another read's restart: that is not this read's failure.
    else if (code === "unavailable" && restarts !== before) await restarting;
    else throw err;
    return withLimit(read(), SECOND_READ_LIMIT_MS);
  }
}
const getDocs = (q: Query) => bounded(() => getDocsFromServer(q));
const getDoc = (ref: DocumentReference) => bounded(() => getDocFromServer(ref));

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
// Scanned meals keep their photo inside the meal, and this library can only download
// whole records. History comes from our server instead, which leaves the photos out;
// the day on screen is still read in full by getMeals.
async function fetchMealHistory(userId: string, since?: string): Promise<MealEntry[]> {
  const attempt = async (ms: number): Promise<MealEntry[]> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      const res = await fetch(`/api/meals/history${since ? `?since=${since}` : ""}`, { cache: "no-store", signal: controller.signal });
      if (!res.ok) throw Object.assign(new Error(`Meal history failed (${res.status})`), { status: res.status });
      const body = await res.json();
      // The server answers for its own session; never file that under another account.
      if (body?.userId !== userId || !Array.isArray(body.meals)) throw Object.assign(new Error("Meal history is not for this account"), { status: 403 });
      return body.meals;
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    return await attempt(READ_LIMIT_MS);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status && status < 500) throw err;
    return attempt(SECOND_READ_LIMIT_MS);
  }
}

/** Every meal ever logged, without photos. */
const getAllMealsDirect = (userId: string) => fetchMealHistory(userId);

// How far back Home looks: a year of history for the charts, plus a margin.
const HISTORY_DAYS = 400;

/** The first day Home loads history for, as a local YYYY-MM-DD. */
export function historyStartDate(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - HISTORY_DAYS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Meals dated on or after `since`, without photos. */
const getMealsSinceDirect = (userId: string, since: string) => fetchMealHistory(userId, since);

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
  const profile = snap.exists() ? (snap.data() as UserProfileDocument) : null;
  saveCopy(`userProfiles:getUserProfile:${userId}`, profile);
  return profile;
}

// ── Shared reads ──────────────────────────────────────────────────────────────
// Every list is read through a short-lived cache (lib/readCache.ts), so switching
// tabs or two components asking at once does not download it again. Every function
// that changes data clears its collection, even when the change fails part-way.
function reads<A extends string[], R>(collectionName: string, name: string, fn: (...args: A) => Promise<R>) {
  return (...args: A): Promise<R> => cachedRead(`${collectionName}:${name}:${args.join("|")}`, () => fn(...args));
}
/** Same, and the result is kept on this device under the user's id (the first argument). */
function savedReads<A extends [string, ...string[]], R>(collectionName: string, name: string, fn: (...args: A) => Promise<R>) {
  return (...args: A): Promise<R> =>
    cachedRead(`${collectionName}:${name}:${args.join("|")}`, () => fn(...args), `${collectionName}:${name}:${args[0]}`);
}
function writes<A extends unknown[], R>(collections: string[], fn: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R> => {
    noteChange(collections);
    try {
      const write = whenSignedIn().then(() => fn(...args));
      trackWrite(collections, write);
      return await write;
    } finally {
      collections.forEach(invalidateReads);
      collections.forEach(refreshSavedSoon);
      noteChange(collections);
      // Screens that show this data elsewhere (the sidebar's projects) refresh themselves.
      announceDataChanged(collections);
    }
  };
}

export const getProjects = savedReads("projects", "getProjects", getProjectsDirect);
export const getAllTasks = savedReads("tasks", "getAllTasks", getAllTasksDirect);
export const getTasks = reads("tasks", "getTasks", getTasksDirect);
export const getWorkoutSessions = savedReads("workouts", "getWorkoutSessions", getWorkoutSessionsDirect);
export const getBodyWeightEntries = savedReads("bodyweight", "getBodyWeightEntries", getBodyWeightEntriesDirect);
export const getAllMeals = reads("meals", "getAllMeals", getAllMealsDirect);
export const getMeals = reads("meals", "getMeals", getMealsDirect);
export const getMealsSince = savedReads("meals", "getMealsSince", getMealsSinceDirect);
export const getMealTemplates = savedReads("mealTemplates", "getMealTemplates", getMealTemplatesDirect);
export const getMacroGoals = savedReads("macroGoals", "getMacroGoals", getMacroGoalsDirect);
export const getWorkoutTemplates = savedReads("workoutTemplates", "getWorkoutTemplates", getWorkoutTemplatesDirect);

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

// ── What this device already has ──────────────────────────────────────────────
// Screens show these at once and refresh behind them; undefined means nothing is saved.
export const saved = {
  projects: (uid: string) => readCopy<Project[]>(`projects:getProjects:${uid}`),
  tasks: (uid: string) => readCopy<Task[]>(`tasks:getAllTasks:${uid}`),
  workouts: (uid: string) => readCopy<WorkoutSession[]>(`workouts:getWorkoutSessions:${uid}`),
  bodyWeight: (uid: string) => readCopy<BodyWeightEntry[]>(`bodyweight:getBodyWeightEntries:${uid}`),
  recentMeals: (uid: string) => readCopy<MealEntry[]>(`meals:getMealsSince:${uid}`),
  mealTemplates: (uid: string) => readCopy<MealTemplate[]>(`mealTemplates:getMealTemplates:${uid}`),
  macroGoals: (uid: string) => readCopy<MacroGoals | null>(`macroGoals:getMacroGoals:${uid}`),
  workoutTemplates: (uid: string) => readCopy<WorkoutTemplate[]>(`workoutTemplates:getWorkoutTemplates:${uid}`),
  profile: (uid: string) => readCopy<UserProfileDocument | null>(`userProfiles:getUserProfile:${uid}`),
};
/** One day's saved meals, taken from the recent ones; undefined when that day is not covered. */
export function savedMealsOn(uid: string, date: string): MealEntry[] | undefined {
  if (date < historyStartDate()) return undefined;
  return saved.recentMeals(uid)?.filter((m) => m.date === date);
}
