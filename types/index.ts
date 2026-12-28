// ── Task Management ────────────────────────────────────────────────────────────
export type TaskFrequency = "daily" | "weekly";
export type TaskStatus = "pending" | "completed";
export type TaskPriority = "low" | "medium" | "high";

export interface Task {
  id: string;
  title: string;
  description?: string;
  frequency: TaskFrequency;   // kept for backward compat
  dueDate?: string;           // ISO date string YYYY-MM-DD (scheduled date)
  priority?: TaskPriority | null;
  status: TaskStatus;
  projectId: string;
  userId: string;
  createdAt: number;
  completedAt?: number;
}

export interface Project {
  id: string;
  name: string;
  color: string;
  userId: string;
  createdAt: number;
}

// ── Workout ────────────────────────────────────────────────────────────────────
export type WeightUnit = "kg" | "lbs" | "bodyweight" | "km" | "miles";

export interface SetLog {
  id: string;
  reps: number;
  weight?: number;
  unit: WeightUnit;
  completed: boolean;
  durationSeconds?: number;
  distance?: number;
  distanceUnit?: string;
}

export interface ExerciseLog {
  id: string;
  name: string;
  sets: SetLog[];
  notes?: string;
  type?: "strength" | "isometric" | "cardio" | "calisthenics" | string;
  duration?: number;
  durationUnit?: string;
  distance?: number;
  distanceUnit?: string;
}

// ── Cardio ─────────────────────────────────────────────────────────────────────
export type CardioActivity =
  | "walking" | "running" | "cycling" | "hiking"
  | "mountain_climbing" | "swimming" | "jump_rope"
  | "elliptical" | "stair_climbing" | "rowing";

export interface CardioLog {
  id: string;
  activity: CardioActivity;
  durationMinutes: number;
  distanceKm?: number;
  caloriesBurned?: number; // MET-based auto-calculation
}

export interface WorkoutSession {
  id: string;
  userId: string;
  date: string; // ISO date string YYYY-MM-DD
  exercises: ExerciseLog[];
  movements?: any[];
  cardioLogs?: CardioLog[];
  durationMinutes: number;
  duration?: number;
  bodyWeightKg?: number;
  notes?: string;
  summary?: string; // AI generated
  status?: "in-progress" | "completed" | string;
  title?: string;
  name?: string;
  routineTitle?: string;
  createdAt: number;
  updatedAt?: string | number;
}

export interface BodyWeightEntry {
  id: string;
  userId: string;
  date: string;
  weightKg: number;
  createdAt: number;
}

// ── Diet / Meal ────────────────────────────────────────────────────────────────
export interface MacroGoals {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MealMacros {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG?: number;
}

export interface MealEntry {
  id: string;
  userId: string;
  date: string;
  name: string;
  mealType?: string;
  macros: MealMacros;
  imageUrl?: string;
  photoUrl?: string;
  createdAt: number;
  nutritionStatus?: "verified" | "estimated" | "unresolved" | "mixed";
  hasIncompleteNutrition?: boolean;
  /** Optional reviewed scan details; older meal documents remain valid. */
  scanReview?: {
    version: 1;
    components: import("@/lib/nutrition/scan-review").ScanComponent[];
    micronutrients: import("@/lib/nutrition/scan-review").Micros;
  };
}

export interface DietDay {
  id: string;
  userId: string;
  date: string;
  goals: MacroGoals;
  meals: MealEntry[];
  createdAt: number;
}

// ── Meal Templates (saved meals) ──────────────────────────────────────────────
export interface MealTemplate {
  id: string;
  userId: string;
  name: string;
  baseQuantity: number;   // the quantity the stored macros correspond to (e.g. 1, or 100)
  unit: string;           // e.g. "serving", "g", "bowl", "piece"
  macros: MealMacros;     // macros for exactly baseQuantity of `unit`
  createdAt: number;
  lastUsedAt?: number;    // for sorting recently-used meals to the top
  useCount?: number;      // how many times it's been logged
}

// ── Workout Templates ──────────────────────────────────────────────────────────
export interface TemplateExercise {
  id: string;
  name: string;
  defaultSets: number;
  defaultReps: number;
  defaultWeight?: number;
  defaultUnit: WeightUnit;
}

export interface WorkoutTemplate {
  id: string;
  userId: string;       // empty string "" for preset templates (client-side only)
  name: string;
  description?: string;
  exercises: TemplateExercise[];
  isPreset?: boolean;   // true for built-in splits
  isOnboarding?: boolean; // true for starter templates generated via onboarding
  source?: "system" | "onboarding" | "custom";
  /** Set on plans built around the person; plans saved before that do not have it. */
  planVersion?: number;
  createdAt: number;
}

// ── Notification Preferences ───────────────────────────────────────────────────
export interface NotificationPrefs {
  mealReminders: boolean;
  breakfastTime: string;    // "HH:MM"
  lunchTime: string;        // "HH:MM"
  dinnerTime: string;       // "HH:MM"
  workoutReminders: boolean;
  workoutTime: string;      // "HH:MM"
  taskReminders: boolean;
  taskReminderTime: string; // "HH:MM"
  timezone?: string;        // IANA tz, e.g. "Asia/Kolkata"
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  mealReminders: true,
  breakfastTime: "08:00",
  lunchTime: "13:00",
  dinnerTime: "19:30",
  workoutReminders: true,
  workoutTime: "07:00",
  taskReminders: true,
  taskReminderTime: "20:00",
};

// ── Auth ───────────────────────────────────────────────────────────────────────
export interface AppUser {
  id: string;
  name: string;
  email: string;
  image?: string;
  onboarded?: boolean;
}

// ── User Profile / Onboarding Baseline ─────────────────────────────────────────
export interface UserProfileDocument {
  userId: string;
  questionnaireVersion: number;
  formulaVersion: string;
  nutritionPolicyVersion: string;
  consentVersion: string;
  consentGivenAt: number;
  completedAt: number | null;
  lastStepCompleted: string;

  baseline: {
    focusGoal: "fat_loss" | "muscle_gain" | "vitality_health" | "habit_routine";
    heightCm: number | null;
    weightKg: number | null;
    age: number | null;
    biologicalSex: "female" | "male" | "prefer_not_to_say" | null;
    targetWeightKg: number | null;
    paceTier: "relaxed" | "steady" | "fast" | null;
    activityLevel: "sedentary" | "lightly_active" | "moderately_active" | "very_active" | null;
    dietaryPattern: "vegetarian" | "eggetarian" | "non_vegetarian" | "vegan" | "anything" | null;
    foodAvoidances: string[];
    includeWorkouts: boolean;
    workoutDaysPerWeek?: number | null;
    availableTrainingTimeMinutes?: "<20" | "20-30" | "30-45" | "45-60" | "60+" | null;
    preferredTrainingWindow?: "morning" | "afternoon" | "evening" | "flexible" | null;
    trainingExperience?: "beginner" | "intermediate" | "advanced" | null;
    equipmentAccess?: "commercial_gym" | "home_dumbbells" | "bodyweight_only" | null;
    /** The part of the body the plan leans towards; chosen in Your plan on Train. */
    workoutFocus?: "balanced" | "upper" | "lower" | "core" | null;
  };

  safety: {
    healthSensitivityMode: boolean;
    advisoryAcknowledgedAt: number | null;
  };

  computedTargets: {
    nutritionStatus: "calculated" | "deferred_omitted_data" | "withheld_health_sensitive" | "infeasible_constraints";
    bmrEstimate: number | null;
    bmrRange?: [number, number];
    tdeeEstimate: number | null;
    tdeeRange?: [number, number];
    targetCalories: number | null;
    proteinGrams: number | null;
    fatGrams: number | null;
    carbGrams: number | null;
    deficitCapped: boolean;
    calorieFloorApplied: boolean;
  } | null;

  workoutPlanAssignment: {
    planName: string;
    templateIds: string[];
    daysPerWeek: number;
  } | null;

  createdAt: number;
  updatedAt: number;
}

/**
 * OrbitContext aggregates read‑only data for the AI chat system.
 * It combines user profile, nutrition goals, preferences, tasks, meals,
 * workouts, and body‑weight entries.
 */

export interface OrbitContext {
  profile?: UserProfileDocument;
  /** Always loaded. Yes/no only: the condition itself is never stored. */
  healthSensitive?: boolean;
  macroGoals?: MacroGoals;
  preferences?: NotificationPrefs;
  tasks: {
    all: any[];
    today: any[];
  };
  meals: {
    all: MealEntry[];
    today: MealEntry[];
    recent: MealEntry[];
  };
  workouts: {
    all: WorkoutSession[];
    today: WorkoutSession[];
  };
  bodyWeightEntries: BodyWeightEntry[];
  habits: {
    all: any[];
    today: any[];
  };
}

