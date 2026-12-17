"use client";

import { compareWithLastTime, type ExerciseProgress } from "@/lib/workouts/progress";
import { useState, useEffect, useMemo, useRef } from "react";
import { useSession } from "next-auth/react";
import { useFirebaseAuth } from "@/components/FirebaseAuthProvider";
import {
  Plus,
  Dumbbell,
  Trash2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Scale,
  Clock,
  Save,
  X,
  Loader2,
  Flame,
  Activity,
  PersonStanding,
  Bike,
  Mountain,
  Waves,
  Footprints,
  Timer,
  MapPin,
  TrendingUp,
  LayoutTemplate,
  BookOpen,
  Check,
  Pencil,
  Mic,
  Calendar,
  Layers,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import { cn, generateId, todayString, formatDate, localDateString } from "@/lib/utils";
import {
  saveWorkoutSession,
  getWorkoutSessions,
  updateWorkoutSession,
  getBodyWeightEntries,
  logBodyWeight,
  getWorkoutTemplates,
  saveWorkoutTemplate,
  deleteWorkoutTemplate,
  getUserProfile,
} from "@/lib/firestore";
import { WORKOUT_PRESETS } from "@/lib/workoutPresets";
import { TrainPageSkeleton } from "@/components/ui/PageSkeletons";
import { partitionWorkoutTemplates } from "@/lib/workouts/classification";
import {
  normalizeTemplateToExercises,
  normalizeExercisesToTemplateExercises,
} from "@/lib/workouts/normalization";
import { parseWorkoutDraft, workoutDraftKey, hasDraftContent, type WorkoutDraft } from "@/lib/workouts/draft";
import { buildLastSetsByExercise, exerciseKey, formatPreviousSet, previousSetFor } from "@/lib/workouts/history";
import {
  inferWorkoutSplitMeta,
  extractOrComputeWorkoutCalories,
  parseCoachReport,
  getTemplateCoverPhoto,
  getExerciseTargetMuscle,
} from "@/lib/workouts/workoutMeta";
import {
  clampWeight,
  clampReps,
  clampDuration,
  parseBodyWeightKg,
  nextSetAfter,
  countSets,
  selectSetsToSave,
  untickedMessage,
  cloneExercisesAsDraft,
  formatVolume,
  sanitizeSessionDate,
  canApplyRefreshToLogger,
  DEFAULT_DURATION,
  DURATION_MIN,
  DURATION_MAX,
  CARDIO_DURATION_MAX,
  FALLBACK_BODY_WEIGHT_KG,
  WEIGHT_MAX_KG,
  REPS_MAX,
  BODY_WEIGHT_MIN_KG,
  BODY_WEIGHT_MAX_KG,
  type FinishMode,
  type SetCounts,
} from "@/lib/workouts/logging";
import { plural } from "@/lib/plural";
import { runUndoable, flushUndoables } from "@/lib/undoableAction";
import { setWorkoutContext, getWorkoutContext } from "@/lib/orbitContext";
import { useToast } from "@/components/ui/Toast";
import Sheet from "@/components/ui/Sheet";
import { lazySafe, LoadFailedSheet } from "@/lib/lazySafe";
import { preloadWhenIdle } from "@/lib/preload";
import type {
  WorkoutSession,
  ExerciseLog,
  SetLog,
  WeightUnit,
  BodyWeightEntry,
  CardioLog,
  CardioActivity,
  WorkoutTemplate,
} from "@/types";

// ── Cardio configuration ───────────────────────────────────────────────────────
const CARDIO_META: Record<
  CardioActivity,
  { label: string; icon: React.ElementType; color: string; met: number; unit: string }
> = {
  walking: { label: "Walking", icon: Footprints, color: "text-[#2D6A4F] bg-[#E0F2E9]", met: 3.5, unit: "km" },
  running: { label: "Running", icon: PersonStanding, color: "text-[#B8432F] bg-[#FADCD5]", met: 9.8, unit: "km" },
  cycling: { label: "Cycling", icon: Bike, color: "text-blue-700 bg-blue-100", met: 7.5, unit: "km" },
  hiking: { label: "Hiking", icon: TrendingUp, color: "text-amber-700 bg-amber-100", met: 5.3, unit: "km" },
  mountain_climbing: { label: "Mountain Climbing", icon: Mountain, color: "text-rose-700 bg-rose-100", met: 8.0, unit: "m elev" },
  swimming: { label: "Swimming", icon: Waves, color: "text-cyan-700 bg-cyan-100", met: 7.0, unit: "km" },
  jump_rope: { label: "Jump Rope", icon: Activity, color: "text-pink-700 bg-pink-100", met: 11.8, unit: "skips" },
  elliptical: { label: "Elliptical", icon: Activity, color: "text-purple-700 bg-purple-100", met: 5.0, unit: "km" },
  stair_climbing: { label: "Stair Climbing", icon: TrendingUp, color: "text-rose-700 bg-rose-100", met: 9.0, unit: "floors" },
  rowing: { label: "Rowing", icon: Waves, color: "text-indigo-700 bg-indigo-100", met: 7.0, unit: "km" },
};

function calcCardioCals(activity: CardioActivity, durationMinutes: number, weightKg: number): number {
  const met = CARDIO_META[activity]?.met ?? 5.0;
  return Math.round(met * weightKg * (durationMinutes / 60));
}

function newSet(): SetLog {
  return { id: generateId(), reps: 0, weight: 0, unit: "kg", completed: false };
}

function formatSessionForOrbit(s: WorkoutSession) {
  return {
    date: s.date,
    durationMinutes: s.durationMinutes,
    exercises: s.exercises.map((ex) => ({
      name: ex.name,
      sets: ex.sets.length,
      topWeight: ex.sets.reduce((max, set) => Math.max(max, set.weight ?? 0), 0) || undefined,
      unit: ex.sets[0]?.unit,
    })),
    cardio: s.cardioLogs?.map((c) => ({
      activity: c.activity,
      durationMinutes: c.durationMinutes,
      distanceKm: c.distanceKm,
      caloriesBurned: c.caloriesBurned,
    })),
    summary: s.summary,
  };
}

function normalizeSessionExercises(rawList: any[]): ExerciseLog[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((item, idx) => {
    const rawSets = Array.isArray(item.sets) ? item.sets : [];
    const sets: SetLog[] = rawSets.length > 0
      ? rawSets.map((s: any, sIdx: number) => ({
          id: s.id || `set-${item.id || idx}-${sIdx}`,
          reps: typeof s.reps === "number" ? s.reps : (s.duration ? 1 : 10),
          weight: typeof s.weight === "number" ? s.weight : 0,
          unit: (s.unit || (s.duration || item.type === "isometric" || item.type === "calisthenics" ? "bodyweight" : s.distance !== undefined ? "km" : "kg")) as WeightUnit,
          completed: typeof s.completed === "boolean" ? s.completed : true,
          ...(s.durationSeconds || s.duration ? { durationSeconds: s.durationSeconds || s.duration } : {}),
          ...(s.distance !== undefined || item.distance !== undefined ? { distance: s.distance ?? item.distance, distanceUnit: s.distanceUnit || item.distanceUnit || "km" } : {}),
        }))
      : [
          {
            id: `set-${item.id || idx}-0`,
            reps: item.duration ? 1 : 10,
            weight: 0,
            unit: (item.type === "isometric" || item.type === "calisthenics" ? "bodyweight" : item.distance !== undefined ? "km" : "kg") as WeightUnit,
            completed: true,
            ...(item.duration ? { durationSeconds: item.duration } : {}),
            ...(item.distance !== undefined ? { distance: item.distance, distanceUnit: item.distanceUnit || "km" } : {}),
          },
        ];

    return {
      id: item.id || `ex-${idx}-${Date.now()}`,
      name: item.name || "Exercise",
      sets,
      ...(item.type ? { type: item.type } : {}),
      ...(item.duration ? { duration: item.duration, durationSeconds: item.duration } : {}),
      ...(item.durationUnit ? { durationUnit: item.durationUnit } : {}),
      ...(item.distance !== undefined ? { distance: item.distance, distanceUnit: item.distanceUnit || "km" } : {}),
      ...(item.notes ? { notes: item.notes } : {}),
    };
  });
}

// Opened on demand, so it is not part of the page's first download.
const VoiceLogModal = lazySafe(() => import("@/components/workout/VoiceLogModal"), LoadFailedSheet);

export default function WorkoutPage() {
  useEffect(() => preloadWhenIdle(() => import("@/components/workout/VoiceLogModal")), []);
  const { data: session } = useSession();
  const { firebaseUser, isReady } = useFirebaseAuth();
  const userId = firebaseUser?.uid ?? (session?.user as any)?.id ?? session?.user?.email ?? "";
  const { toast } = useToast();

  const [view, setView] = useState<"log" | "templates" | "history">("log");
  const [pastSessions, setPastSessions] = useState<WorkoutSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [bodyWeightEntries, setBodyWeightEntries] = useState<BodyWeightEntry[]>([]);
  const bodyWeightEntriesRef = useRef<BodyWeightEntry[]>(bodyWeightEntries);

  useEffect(() => {
    bodyWeightEntriesRef.current = bodyWeightEntries;
  }, [bodyWeightEntries]);

  // Templates & Routine
  const [userTemplates, setUserTemplates] = useState<WorkoutTemplate[]>([]);
  const [assignedRoutine, setAssignedRoutine] = useState<{
    planName: string;
    templateIds: string[];
    daysPerWeek: number;
  } | null>(null);

  const { assignedTemplates, starterLibrary, customTemplates } = useMemo(() => {
    return partitionWorkoutTemplates({
      userTemplates,
      systemPresets: WORKOUT_PRESETS,
      assignedRoutine,
      userId,
    });
  }, [userTemplates, assignedRoutine, userId]);

  // Active session logging state
  const [exercises, setExercises] = useState<ExerciseLog[]>([]);
  const [cardioLogs, setCardioLogs] = useState<CardioLog[]>([]);
  const [duration, setDuration] = useState<number>(DEFAULT_DURATION);
  // False while the duration is still the 45 min default (never shown as measured).
  const [durationSet, setDurationSet] = useState(false);
  const [date, setDateRaw] = useState(todayString());
  // Blank input is ignored; future days snap back to today.
  const setDate = (value: string) => {
    const next = sanitizeSessionDate(value, todayString());
    if (next) setDateRaw(next);
  };
  const [bodyWeight, setBodyWeight] = useState<string>("");
  const [activeSessionTitle, setActiveSessionTitle] = useState<string>("");
  const [isEditingSession, setIsEditingSession] = useState<boolean>(false);
  // The saved session the logger is editing. Saving updates only this record;
  // null means saving creates a new session for the chosen date.
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);

  // Load failures are shown as errors with Retry, never as empty states.
  const [loadErrors, setLoadErrors] = useState({ sessions: false, templates: false, bodyWeight: false });
  const [reloadKey, setReloadKey] = useState(0);
  const anyLoadError = loadErrors.sessions || loadErrors.templates || loadErrors.bodyWeight;

  // Finish confirm (unticked sets) and replace confirm (loading over logged sets)
  const [finishConfirm, setFinishConfirm] = useState<SetCounts | null>(null);
  const [pendingLoad, setPendingLoad] = useState<{ name: string; apply: () => void } | null>(null);

  // True while the open logger holds sets/cardio that are not saved yet.
  // Background refreshes must not overwrite them. Assigned each render below.
  const hasUnsavedWorkRef = useRef(false);

  const applySessionDuration = (s: WorkoutSession) => {
    const d = (s as any).duration || s.durationMinutes;
    if (d) {
      setDuration(clampDuration(d));
      setDurationSet(!(s as any).durationIsDefault);
    } else {
      setDuration(DEFAULT_DURATION);
      setDurationSet(false);
    }
  };

  // Strength editing modals
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [newExerciseName, setNewExerciseName] = useState("");
  const [showVoice, setShowVoice] = useState(false);

  // Cardio state
  const [showAddCardio, setShowAddCardio] = useState(false);

  // Body weight modal
  const [showBodyWeightModal, setShowBodyWeightModal] = useState(false);
  const [newBodyWeight, setNewBodyWeight] = useState("");
  const [savingBodyWeight, setSavingBodyWeight] = useState(false);
  const savingBodyWeightRef = useRef(false);

  // Template builder modal
  const [showCreateTemplate, setShowCreateTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Expanded templates in view 2
  const [expandedTemplateIds, setExpandedTemplateIds] = useState<Record<string, boolean>>({});

  // History filter
  const [historyFilter, setHistoryFilter] = useState<
    "All Sessions" | "Upper Body" | "Lower Body" | "Push / Pull" | "Cardio"
  >("All Sessions");
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});

  // Analysis expand toggle in Session Intelligence
  // The review is shown in full; it can be folded away.
  const [showFullAnalysis, setShowFullAnalysis] = useState(true);

  // AI & Save
  // The saved session Orbit is writing a review for, and why a review is missing (monthly limit).
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState<{ sessionId: string; text: string; upgrade: boolean } | null>(null);
  const [summaryResult, setSummaryResult] = useState<string>("");
  const [caloriesBurned, setCaloriesBurned] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // ── Unsaved workout draft (kept on this device) ──
  // Restored once the saved sessions have loaded, so a draft always wins over
  // the server copy; only after that do we start writing, so the empty initial
  // state can never wipe a draft.
  const draftHydrated = useRef(false);
  useEffect(() => {
    if (loading || !userId || draftHydrated.current) return;
    draftHydrated.current = true;
    try {
      const key = workoutDraftKey(userId);
      const draft = parseWorkoutDraft(window.localStorage.getItem(key), {
        userId,
        today: todayString(),
        now: Date.now(),
      });
      if (!draft) {
        window.localStorage.removeItem(key);
        return;
      }
      setExercises(draft.exercises);
      setCardioLogs(draft.cardioLogs);
      setDuration(draft.duration);
      setDurationSet(Boolean(draft.durationSet));
      setDateRaw(draft.date || todayString());
      setActiveSessionTitle(draft.title);
      // A restored draft is always an open logger: if a session for that day
      // arrived meanwhile (watch sync, another device), the summary must not
      // hide the draft and the persist effect must not delete it.
      setIsEditingSession(true);
      setEditingSessionId(draft.editingSessionId ?? null);
      setView("log");
      toast("Restored your unsaved workout", "info", {
        action: { label: "Discard", onClick: () => discardWorkout() },
        durationMs: 8000,
      });
    } catch {
      /* storage unavailable (private mode); nothing to restore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, userId]);


  // Switching tabs keeps the open logger as it is, so edits in progress are
  // never hidden behind the summary (and its draft is kept).

  // Load database state
  useEffect(() => {
    let isCancelled = false;
    if (!userId || !firebaseUser || !isReady) return;

    getWorkoutSessions(userId)
      .then((sessions) => {
        if (isCancelled) return;
        setLoadErrors((prev) => ({ ...prev, sessions: false }));
        setPastSessions(sessions);
        const todaySess = sessions.find((s) => s.date === todayString());
        // A retry must not replace sets the user has typed meanwhile.
        if (todaySess && canApplyRefreshToLogger({ hasUnsavedWork: hasUnsavedWorkRef.current })) {
          const rawList = (todaySess.exercises && todaySess.exercises.length > 0)
            ? todaySess.exercises
            : ((todaySess as any).movements || []);
          if (rawList.length > 0 && todaySess.status !== "completed") {
            setExercises(normalizeSessionExercises(rawList));
            setIsEditingSession(true);
            setEditingSessionId(todaySess.id);
            if ((todaySess as any).name || (todaySess as any).title || (todaySess as any).routineTitle) {
              setActiveSessionTitle((todaySess as any).name || (todaySess as any).title || (todaySess as any).routineTitle);
            }
            applySessionDuration(todaySess);
          }
        }
        const current = getWorkoutContext();
        setWorkoutContext({
          bodyWeightKg: bodyWeightEntries[0]?.weightKg,
          recentSessions: sessions.slice(0, 5).map((s) => ({
            date: s.date,
            durationMinutes: s.durationMinutes,
            exercises: s.exercises.map((ex) => ({
              name: ex.name,
              sets: ex.sets.length,
              topWeight: ex.sets.reduce((max, set) => Math.max(max, set.weight ?? 0), 0) || undefined,
              unit: ex.sets[0]?.unit,
            })),
            cardio: s.cardioLogs?.map((c) => ({
              activity: c.activity,
              durationMinutes: c.durationMinutes,
              distanceKm: c.distanceKm,
              caloriesBurned: c.caloriesBurned,
            })),
            summary: s.summary,
          })),
        }, userId);
      })
      .catch((err) => {
        console.error("Error loading workout sessions:", err);
        if (!isCancelled) setLoadErrors((prev) => ({ ...prev, sessions: true }));
      })
      .finally(() => {
        if (!isCancelled) setLoading(false);
      });

    getWorkoutTemplates(userId)
      .then((templates) => {
        if (isCancelled) return;
        setUserTemplates(templates);
        setLoadErrors((prev) => ({ ...prev, templates: false }));
      })
      .catch((err) => {
        if (isCancelled) return;
        console.error("Error loading workout templates:", err);
        setLoadErrors((prev) => ({ ...prev, templates: true }));
      });

    getUserProfile(userId)
      .then((profile) => {
        if (!isCancelled && profile?.workoutPlanAssignment) {
          setAssignedRoutine(profile.workoutPlanAssignment);
        }
      })
      .catch((err) => {
        if (!isCancelled) console.error("Error loading profile:", err);
      });

    getBodyWeightEntries(userId)
      .then((entries) => {
        if (isCancelled) return;
        setLoadErrors((prev) => ({ ...prev, bodyWeight: false }));
        bodyWeightEntriesRef.current = entries;
        setBodyWeightEntries(entries);
        if (entries.length > 0) {
          setBodyWeight(String(entries[0].weightKg));
          const current = getWorkoutContext();
          setWorkoutContext({
            bodyWeightKg: entries[0].weightKg,
            recentSessions: [],
          }, userId);
        }
      })
      .catch((err) => {
        if (isCancelled) return;
        console.error("Error loading body weight entries:", err);
        setLoadErrors((prev) => ({ ...prev, bodyWeight: true }));
      });

    return () => {
      isCancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, firebaseUser, isReady, reloadKey]);

  // Listen for real-time Orbit / studio mutations across windows or copilot
  useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    const handleDataRefresh = (e: Event) => {
      const customEvent = e as CustomEvent;
      const domain = customEvent.detail?.domain;
      if (!domain || domain === "workouts" || domain === "workout") {
        getWorkoutSessions(userId)
          .then((sessions) => {
            setPastSessions(sessions);
            setLoadErrors((prev) => ({ ...prev, sessions: false }));
            const todaySess = sessions.find((s) => s.date === todayString());
            // Never overwrite sets the user is typing; the saved copy still
            // shows in History and the summary.
            if (todaySess && canApplyRefreshToLogger({ hasUnsavedWork: hasUnsavedWorkRef.current })) {
              const rawList = (todaySess.exercises && todaySess.exercises.length > 0)
                ? todaySess.exercises
                : ((todaySess as any).movements || []);
              if (rawList.length > 0) {
                setExercises(normalizeSessionExercises(rawList));
                if (todaySess.status !== "completed") {
                  setIsEditingSession(true);
                  setEditingSessionId(todaySess.id);
                }
                if ((todaySess as any).name || (todaySess as any).title || (todaySess as any).routineTitle) {
                  setActiveSessionTitle((todaySess as any).name || (todaySess as any).title || (todaySess as any).routineTitle);
                }
                applySessionDuration(todaySess);
              }
            }
            const current = getWorkoutContext();
            setWorkoutContext({
              bodyWeightKg: current?.bodyWeightKg ?? bodyWeightEntriesRef.current[0]?.weightKg,
              recentSessions: sessions.slice(0, 5).map(formatSessionForOrbit),
            });
          })
          .catch((err) => console.error("Error refreshing workout sessions:", err));
      }
    };

    window.addEventListener("satat:data-refresh", handleDataRefresh);
    return () => window.removeEventListener("satat:data-refresh", handleDataRefresh);
  }, [userId]);

  // Today's session
  const todaySession = pastSessions.find((s) => s.date === todayString()) ?? null;

  // Real athlete body weight
  // Only show a body weight the user actually logged; estimates fall back to 70 kg quietly.
  const latestBodyWeight: number | null =
    bodyWeightEntries[0]?.weightKg || (bodyWeight && parseFloat(bodyWeight) > 0 ? parseFloat(bodyWeight) : null);
  const bwKg = latestBodyWeight ?? FALLBACK_BODY_WEIGHT_KG;
  // Shown next to calorie estimates that use the fallback weight.
  const usingFallbackWeight = latestBodyWeight == null;
  const showingTodaySummary = !!todaySession && todaySession.status !== "in-progress" && !isEditingSession;
  hasUnsavedWorkRef.current = !showingTodaySummary && hasDraftContent({ exercises, cardioLogs });
  // What the user really lifted last time, per exercise (today excluded).
  const lastSetsByExercise = useMemo(() => buildLastSetsByExercise(pastSessions, todayString()), [pastSessions]);

  // Keep the open logger on this device while it has unsaved work.
  useEffect(() => {
    if (!draftHydrated.current || !userId) return;
    try {
      const key = workoutDraftKey(userId);
      // Only an open logger counts as unsaved work. A finished session shown as a
      // summary (even with its exercises still loaded) is not a draft.
      if (showingTodaySummary || !hasDraftContent({ exercises, cardioLogs })) {
        window.localStorage.removeItem(key);
        return;
      }
      const draft: WorkoutDraft = {
        v: 1,
        userId,
        day: todayString(),
        savedAt: Date.now(),
        exercises,
        cardioLogs,
        duration,
        title: activeSessionTitle,
        isEditingSession,
        date,
        durationSet,
        editingSessionId,
      };
      window.localStorage.setItem(key, JSON.stringify(draft));
    } catch {
      /* storage full or unavailable; the in-memory session still works */
    }
  }, [userId, exercises, cardioLogs, duration, durationSet, date, editingSessionId, activeSessionTitle, isEditingSession, todaySession, showingTodaySummary]);

  // Leaving the page writes any pending template deletes.
  useEffect(() => () => flushUndoables(), []);

  /** Clears the open logger and its saved draft. */
  const discardWorkout = () => {
    setExercises([]);
    setCardioLogs([]);
    setDuration(DEFAULT_DURATION);
    setDurationSet(false);
    setDateRaw(todayString());
    setActiveSessionTitle("");
    setIsEditingSession(false);
    setEditingSessionId(null);
    setSummaryResult("");
    setCaloriesBurned(null);
    try {
      if (userId) window.localStorage.removeItem(workoutDraftKey(userId));
    } catch {
      /* storage unavailable */
    }
  };

  const changeDuration = (delta: number) => {
    setDuration((prev) => clampDuration((prev || DEFAULT_DURATION) + delta));
    setDurationSet(true);
  };

  // Active primary session in assigned routine
  const primarySession = useMemo(() => {
    if (assignedTemplates.length > 0) {
      const first = assignedTemplates[0];
      const meta = inferWorkoutSplitMeta({ name: first.name, exercises: first.exercises as any });
      return {
        id: first.id,
        name: first.name,
        muscleSummary: meta.subtitle,
        exercises: first.exercises,
        rawTemplate: first,
      };
    }
    const fallbackPreset = WORKOUT_PRESETS[0];
    return {
      id: fallbackPreset.id,
      name: fallbackPreset.name,
      muscleSummary: "Chest · Shoulders · Triceps",
      exercises: fallbackPreset.exercises,
      rawTemplate: fallbackPreset,
    };
  }, [assignedTemplates]);

  // With no plan assigned, the first starter workout is only a suggestion.
  const hasAssignedPlan = assignedTemplates.length > 0;
  const splitBadge = hasAssignedPlan
    ? `ASSIGNED SPLIT${assignedRoutine?.daysPerWeek ? ` · ${assignedRoutine.daysPerWeek} DAYS / WK` : ""}`
    : "SUGGESTED SPLIT";

  // Active form telemetry calculations
  const totalSets = exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
  const totalReps = exercises.reduce(
    (acc, ex) => acc + ex.sets.reduce((s, set) => s + (set.reps || 0), 0),
    0
  );
  const totalVolumeKg = exercises.reduce(
    (acc, ex) =>
      acc +
      ex.sets.reduce((s, set) => {
        const wt = set.unit === "bodyweight" ? bwKg : set.weight || 0;
        return s + wt * (set.reps || 0);
      }, 0),
    0
  );
  const totalCardioCals = cardioLogs.reduce((sum, c) => sum + (c.caloriesBurned ?? 0), 0);
  const hasAnything = exercises.length > 0 || cardioLogs.length > 0;

  // ── Strength Handlers ──
  const addExercise = () => {
    if (!newExerciseName.trim()) return;
    setExercises((prev) => [
      ...prev,
      { id: generateId(), name: newExerciseName.trim(), sets: [newSet()] },
    ]);
    setNewExerciseName("");
    setShowAddExercise(false);
  };

  const removeExercise = (id: string) => {
    const index = exercises.findIndex((e) => e.id === id);
    if (index < 0) return;
    const removed = exercises[index];
    setExercises((prev) => prev.filter((e) => e.id !== id));
    // Nothing is written until Finish, so commit is a no-op; Undo puts it back.
    const handle = runUndoable({
      delayMs: 5000,
      commit: () => Promise.resolve(),
      restore: () =>
        setExercises((prev) => {
          if (prev.some((e) => e.id === id)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, removed);
          return next;
        }),
    });
    toast(`Removed ${removed.name}`, "info", {
      action: { label: "Undo", onClick: () => handle.undo() },
      durationMs: 5000,
    });
  };

  const addVoiceExercises = (
    newOnes: ExerciseLog[],
    newCardio: { activity: CardioActivity; durationMinutes: number; distanceKm?: number }[]
  ) => {
    if (newOnes.length) setExercises((prev) => [...prev, ...newOnes]);
    if (newCardio.length) {
      const logs: CardioLog[] = newCardio.map((c) => {
        const log: CardioLog = {
          id: generateId(),
          activity: c.activity,
          durationMinutes: c.durationMinutes,
          caloriesBurned: calcCardioCals(c.activity, c.durationMinutes, bwKg),
        };
        if (c.distanceKm != null) log.distanceKm = c.distanceKm;
        return log;
      });
      setCardioLogs((prev) => [...prev, ...logs]);
    }
    setShowVoice(false);
    const n = newOnes.length + newCardio.length;
    if (n) toast(`Added ${plural(n, "movement")} from voice`, "success");
  };

  const addSet = (exId: string) => {
    setExercises((prev) =>
      prev.map((ex) => {
        if (ex.id !== exId) return ex;
        // Copies the last set's weight/reps only if they were really entered.
        const next = nextSetAfter(ex.sets[ex.sets.length - 1]);
        return { ...ex, sets: [...ex.sets, next] };
      })
    );
  };

  const removeSet = (exId: string, setId: string) => {
    setExercises((prev) =>
      prev.map((ex) =>
        ex.id === exId ? { ...ex, sets: ex.sets.filter((s) => s.id !== setId) } : ex
      )
    );
  };

  const updateSet = (exId: string, setId: string, updates: Partial<SetLog>) => {
    setExercises((prev) =>
      prev.map((ex) =>
        ex.id === exId
          ? {
              ...ex,
              sets: ex.sets.map((s) => (s.id === setId ? { ...s, ...updates } : s)),
            }
          : ex
      )
    );
  };

  // ── Cardio Handlers ──
  const addCardioLog = async (log: Omit<CardioLog, "id">) => {
    const newLog: CardioLog = { ...log, id: generateId() };

    // If today's workout is already completed and user is adding additional cardio from summary
    if (todaySession && !isEditingSession) {
      try {
        const updatedCardio = [...(todaySession.cardioLogs || []), newLog];
        const updatedCals = extractOrComputeWorkoutCalories(
          { ...todaySession, cardioLogs: updatedCardio } as any,
          bwKg
        );
        await updateWorkoutSession(todaySession.id, {
          cardioLogs: updatedCardio,
          caloriesBurned: updatedCals,
        } as any);
        setPastSessions((prev) =>
          prev.map((s) =>
            s.id === todaySession.id
              ? { ...s, cardioLogs: updatedCardio, caloriesBurned: updatedCals }
              : s
          )
        );
        toast("Cardio saved", "success");
      } catch (err) {
        console.error("Failed to update cardio on today's session:", err);
        toast("Couldn't save the cardio. Check your connection and try again.", "error");
        // Keep the sheet open with the user's input.
        return;
      }
    } else {
      setCardioLogs((prev) => [...prev, newLog]);
      toast("Cardio added to this workout", "success");
    }
    setShowAddCardio(false);
  };

  const removeCardioLog = (id: string) => {
    setCardioLogs((prev) => prev.filter((c) => c.id !== id));
  };

  // ── Template Actions ──
  /**
   * Loading a template or past session replaces the exercises in the logger.
   * If the user already has exercises in it, ask first.
   */
  const confirmReplace = (name: string, apply: () => void) => {
    if (exercises.length > 0) {
      setPendingLoad({ name, apply });
      return;
    }
    apply();
  };

  const handleLoadTemplate = (tpl: WorkoutTemplate) => {
    confirmReplace(tpl.name, () => {
      const loaded = normalizeTemplateToExercises(tpl, undefined, lastSetsByExercise);
      setExercises(loaded);
      setActiveSessionTitle(tpl.name);
      setIsEditingSession(true);
      setView("log");
      toast(`Loaded ${tpl.name}`, "success");
    });
  };

  /**
   * Repeats a past session as a NEW workout for the selected date: fresh ids,
   * nothing ticked, and not linked to the old record, so saving never
   * overwrites another day.
   */
  const handleRepeatSession = (s: WorkoutSession, title: string) => {
    confirmReplace(title, () => {
      setExercises(cloneExercisesAsDraft(s.exercises));
      setCardioLogs([]);
      setActiveSessionTitle(title);
      setEditingSessionId(null);
      setIsEditingSession(true);
      setSummaryResult("");
      setCaloriesBurned(null);
      setView("log");
      toast(`Loaded ${title} as a new workout`, "success");
    });
  };

  const handleBuildNewTemplate = async () => {
    if (!templateName.trim() || savingTemplate) return;
    // Templates are saved from real exercises only; nothing is invented.
    if (exercises.length === 0) return;
    setSavingTemplate(true);
    try {
      const defaultExercises = normalizeExercisesToTemplateExercises(exercises);

      const tpl: Omit<WorkoutTemplate, "id"> = {
        userId,
        name: templateName.trim(),
        exercises: defaultExercises,
        isPreset: false,
        isOnboarding: false,
        source: "custom",
        createdAt: Date.now(),
      };
      const saved = await saveWorkoutTemplate(tpl);
      setUserTemplates((prev) => [saved, ...prev]);
      setTemplateName("");
      setShowCreateTemplate(false);
      toast(`Template "${saved.name}" saved`, "success");
    } catch (err) {
      console.error("Failed to save template:", err);
      toast("Couldn't save the template. Check your connection and try again.", "error");
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = (id: string) => {
    const index = userTemplates.findIndex((t) => t.id === id);
    if (index < 0) return;
    const tpl = userTemplates[index];
    setUserTemplates((prev) => prev.filter((t) => t.id !== id));
    const handle = runUndoable({
      delayMs: 5000,
      commit: () => deleteWorkoutTemplate(id),
      restore: () =>
        setUserTemplates((prev) => {
          if (prev.some((t) => t.id === id)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, tpl);
          return next;
        }),
      onFailed: (err) => {
        console.error("Failed to delete template:", err);
        toast("Couldn't delete the template. Please try again.", "error");
      },
    });
    toast(`Deleted ${tpl.name}`, "info", {
      action: { label: "Undo", onClick: () => handle.undo() },
      durationMs: 5000,
    });
  };

  // ── Orbit's review ──
  // Written by itself as soon as a workout is saved; nobody has to ask for it.
  // The comparison with last time is worked out here from the log, so the
  // review's numbers are the user's real ones.
  const handleSummarize = async (session: WorkoutSession, history: WorkoutSession[]) => {
    const sessionExercises = session.exercises ?? [];
    if (sessionExercises.length === 0 && (session.cardioLogs ?? []).length === 0) return;
    setReviewingId(session.id);
    setReviewNote(null);
    try {
      const res = await fetch("/api/summarize-workout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          exercises: sessionExercises,
          cardioLogs: session.cardioLogs ?? [],
          durationMinutes: session.durationMinutes || DEFAULT_DURATION,
          bodyWeightKg: bwKg,
          progress: compareWithLastTime(session, history, todayString()).map((p) => `${p.name}: ${p.line}`),
        }),
      });
      if (res.status === 429) {
        // Nobody tapped anything, so no pop-up: a quiet line in the summary card instead.
        const limit = await res.json().catch(() => null);
        if (limit?.code === "AI_LIMIT" && limit.error) {
          setReviewNote({ sessionId: session.id, text: limit.error, upgrade: Boolean(limit.upgrade) });
          return;
        }
      }
      if (!res.ok) throw new Error(`summarize-workout ${res.status}`);
      const data = await res.json();
      if (!data.summary) return;
      await updateWorkoutSession(session.id, { summary: data.summary });
      setPastSessions((prev) => prev.map((s) => (s.id === session.id ? { ...s, summary: data.summary } : s)));
    } catch (err) {
      // The workout is saved and the progress numbers still show; only the written review is missing.
      console.error("Workout review failed:", err);
    } finally {
      setReviewingId((id) => (id === session.id ? null : id));
    }
  };

  // ── Save Completed Workout ──
  // State updates are async, so a fast second tap can still see saving === false.
  const savingRef = useRef(false);
  /**
   * Finish: never drops typed sets silently. If some sets have reps but are
   * not ticked, ask whether to save them too (also makes "1 of 24 ticked"
   * visible before saving).
   */
  const handleSave = () => {
    if (saving || savingRef.current) return;
    if (!hasAnything) {
      toast("Add at least one exercise or cardio activity", "error");
      return;
    }
    const counts = countSets(exercises);
    if (counts.untickedWithReps > 0) {
      setFinishConfirm(counts);
      return;
    }
    if (counts.ticked === 0 && cardioLogs.length === 0) {
      toast("Please mark at least one completed set as Done before finishing your session.", "error");
      return;
    }
    void saveWorkout("ticked");
  };

  const saveWorkout = async (mode: FinishMode) => {
    if (saving || savingRef.current) return;
    const validExercises = selectSetsToSave(exercises, mode);
    if (validExercises.length === 0 && cardioLogs.length === 0) {
      toast("Please mark at least one completed set as Done before finishing your session.", "error");
      return;
    }
    setFinishConfirm(null);

    savingRef.current = true;
    setSaving(true);
    try {
      // Guarantee clean Firestore document (no undefined fields) strictly from completed sets
      const sanitizedExercises = validExercises.map((ex) => ({
        id: ex.id || generateId(),
        name: ex.name,
        sets: ex.sets.map((s) => ({
          id: s.id || generateId(),
          reps: Number(s.reps) || 0,
          weight: s.unit === "bodyweight" ? 0 : Number(s.weight) || 0,
          unit: s.unit || "kg",
          completed: true,
        })),
      }));

      const sessionCalories = extractOrComputeWorkoutCalories(
        {
          durationMinutes: duration || DEFAULT_DURATION,
          exercises: sanitizedExercises,
          cardioLogs,
          summary: summaryResult,
          caloriesBurned: caloriesBurned || undefined,
        } as any,
        bwKg
      );

      const splitMeta = inferWorkoutSplitMeta({
        name: activeSessionTitle,
        exercises: sanitizedExercises,
        cardioLogs,
      });

      const session_data: any = {
        userId,
        date,
        exercises: sanitizedExercises,
        movements: sanitizedExercises.map((ex) => ({
          id: ex.id,
          name: ex.name,
          type: (ex as any).type || "strength",
          sets: ex.sets.map((s, idx) => ({
            setNumber: idx + 1,
            reps: s.reps,
            weight: s.weight,
            unit: s.unit,
            completed: s.completed,
            ...((s as any).durationSeconds ? { duration: (s as any).durationSeconds, durationSeconds: (s as any).durationSeconds } : {}),
          })),
          completed: true,
        })),
        durationMinutes: duration || DEFAULT_DURATION,
        durationIsDefault: !durationSet,
        duration: duration || DEFAULT_DURATION,
        status: "completed",
        createdAt: Date.now(),
        updatedAt: new Date().toISOString(),
        caloriesBurned: sessionCalories,
        name: activeSessionTitle || splitMeta.title,
        title: activeSessionTitle || splitMeta.title,
      };

      if (cardioLogs.length > 0) session_data.cardioLogs = cardioLogs;
      if (bodyWeight) session_data.bodyWeightKg = parseFloat(bodyWeight);
      if (summaryResult) session_data.summary = summaryResult;
      // What was actually done, to tell whether an edit changed it.
      const workOf = (s: { exercises?: ExerciseLog[]; cardioLogs?: CardioLog[] }) =>
        JSON.stringify([
          (s.exercises ?? []).map((e) => [e.name, (e.sets ?? []).map((x) => [Number(x.reps) || 0, Number(x.weight) || 0, x.unit])]),
          (s.cardioLogs ?? []).map((c) => [c.activity, c.durationMinutes, c.distanceKm ?? 0]),
        ]);

      let saved: WorkoutSession;
      let updatedSessions: WorkoutSession[];
      // Only the record the user opened for editing is updated; anything else
      // (templates, repeated past sessions) becomes a new session.
      const targetId = editingSessionId && pastSessions.some((s) => s.id === editingSessionId)
        ? editingSessionId
        : null;
      let needsReview = true;
      if (targetId) {
        const before = pastSessions.find((s) => s.id === targetId);
        if (before?.summary && workOf(before) === workOf(session_data)) {
          // Same work as before: the review already written still fits.
          session_data.summary = before.summary;
          needsReview = false;
        } else {
          // The numbers changed, so the old review no longer matches them.
          session_data.summary = "";
        }
        await updateWorkoutSession(targetId, session_data);
        saved = { ...session_data, id: targetId };
        updatedSessions = pastSessions.map((s) => (s.id === targetId ? saved : s));
        setPastSessions(updatedSessions);
      } else {
        saved = await saveWorkoutSession(session_data);
        updatedSessions = [saved, ...pastSessions];
        setPastSessions(updatedSessions);
      }

      const current = getWorkoutContext();
      setWorkoutContext({
        bodyWeightKg: current?.bodyWeightKg ?? (session_data.bodyWeightKg ?? bodyWeightEntriesRef.current[0]?.weightKg),
        recentSessions: updatedSessions.slice(0, 5).map(formatSessionForOrbit),
      });

      setExercises([]);
      setCardioLogs([]);
      setDuration(DEFAULT_DURATION);
      setDurationSet(false);
      setSummaryResult("");
      setCaloriesBurned(null);
      setIsEditingSession(false);
      setEditingSessionId(null);
      setActiveSessionTitle("");
      toast("Workout saved", "success");
      if (needsReview) void handleSummarize(saved, updatedSessions);
    } catch (err) {
      console.error("Failed to save workout session:", err);
      // Sets stay in the logger (and the on-device draft) so nothing is lost.
      toast("Couldn't save your workout. Your sets are still here; try again.", "error");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleStartEditingToday = () => {
    if (!todaySession) return;
    const sessionExercises = (todaySession.exercises && todaySession.exercises.length > 0)
      ? todaySession.exercises
      : ((todaySession as any).movements || []);
    setExercises(normalizeSessionExercises(sessionExercises));
    setCardioLogs(todaySession.cardioLogs || []);
    applySessionDuration(todaySession);
    setDate(todaySession.date);
    if ((todaySession as any).name || (todaySession as any).title) {
      setActiveSessionTitle((todaySession as any).name || (todaySession as any).title);
    }
    setEditingSessionId(todaySession.id);
    setIsEditingSession(true);
  };

  const parsedNewBodyWeight = parseBodyWeightKg(newBodyWeight);
  const handleLogBodyWeight = async () => {
    if (parsedNewBodyWeight == null || savingBodyWeightRef.current) return;
    savingBodyWeightRef.current = true;
    setSavingBodyWeight(true);
    try {
      const entry = await logBodyWeight({
        userId,
        date: todayString(),
        weightKg: parsedNewBodyWeight,
        createdAt: Date.now(),
      });
      setBodyWeightEntries((prev) => [entry, ...prev]);
      setBodyWeight(String(entry.weightKg));
      setNewBodyWeight("");
      setShowBodyWeightModal(false);
      toast(`Body weight saved: ${entry.weightKg} kg`, "success");
    } catch (err) {
      console.error("Failed to log body weight:", err);
      // Sheet stays open with the typed value.
      toast("Couldn't save your weight. Check your connection and try again.", "error");
    } finally {
      savingBodyWeightRef.current = false;
      setSavingBodyWeight(false);
    }
  };

  // History filtered sessions
  const filteredHistory = useMemo(() => {
    if (historyFilter === "All Sessions") return pastSessions;
    return pastSessions.filter((s) => {
      const meta = inferWorkoutSplitMeta(s);
      if (historyFilter === "Upper Body") return meta.category === "Upper Body" || meta.category === "Push / Pull";
      if (historyFilter === "Lower Body") return meta.category === "Lower Body";
      if (historyFilter === "Push / Pull") return meta.category === "Push / Pull";
      if (historyFilter === "Cardio") return meta.category === "Cardio" || (s.cardioLogs && s.cardioLogs.length > 0);
      return true;
    });
  }, [pastSessions, historyFilter]);

  // History monthly metrics
  const historyArchiveMetrics = useMemo(() => {
    const currentMonth = new Date().toLocaleString("en-US", { month: "long" }).toUpperCase();
    const totalSessionsCount = pastSessions.length;
    const totalVol = pastSessions.reduce(
      (sum, s) =>
        sum +
        s.exercises.reduce(
          (acc, ex) =>
            acc +
            ex.sets.reduce((st, set) => st + (set.weight || 0) * (set.reps || 0), 0),
          0
        ),
      0
    );
    const avgCals =
      totalSessionsCount > 0
        ? Math.round(
            pastSessions.reduce(
              (sum, s) => sum + extractOrComputeWorkoutCalories(s as any, bwKg),
              0
            ) / totalSessionsCount
          )
        : 0;

    const formattedVol =
      totalVol >= 1000 ? `${(totalVol / 1000).toFixed(1)}k kg` : `${totalVol} kg`;

    return {
      month: currentMonth,
      totalSessionsCount,
      formattedTotalVolume: totalVol > 0 ? formattedVol : "0 kg",
      avgCaloriesBurned: avgCals,
    };
  }, [pastSessions, bwKg]);

  // ── Shared pieces of the logger (rendered in both the phone and desktop layouts) ──
  const today = todayString();
  const shiftDate = (days: number) => {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + days);
    setDate(localDateString(d));
  };

  const renderDateCard = (idSuffix: string) => (
    <div className="bg-[#FCFBF9] rounded-[24px] p-3.5 border border-[#1C1917]/[0.06] shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={`train-date-${idSuffix}`}
          className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A]"
        >
          SESSION DATE
        </label>
        {date !== today && (
          <button
            type="button"
            onClick={() => setDate(today)}
            className="min-h-11 px-2 text-xs font-bold text-[#2D6A4F] hover:underline cursor-pointer"
          >
            Today
          </button>
        )}
      </div>
      <div className="flex items-center gap-1 mt-1">
        <button
          type="button"
          onClick={() => shiftDate(-1)}
          aria-label="Previous day"
          className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-[#57534E] hover:text-[#191D1A] hover:bg-[#EFECE4] font-bold cursor-pointer"
        >
          &larr;
        </button>
        <input
          id={`train-date-${idSuffix}`}
          type="date"
          value={date}
          max={today}
          required
          onChange={(e) => setDate(e.target.value)}
          className="min-w-0 flex-1 min-h-11 bg-transparent text-sm font-bold text-[#1C1917] outline-none text-center cursor-pointer"
        />
        <button
          type="button"
          onClick={() => shiftDate(1)}
          disabled={date >= today}
          aria-label="Next day"
          className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-[#57534E] hover:text-[#191D1A] hover:bg-[#EFECE4] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
        >
          &rarr;
        </button>
      </div>
    </div>
  );

  const renderDurationCard = (idSuffix: string) => (
    <div className="bg-[#FCFBF9] rounded-[24px] p-3.5 border border-[#1C1917]/[0.06] shadow-2xs flex flex-col justify-between">
      <div id={`train-duration-${idSuffix}`} className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A]">
        DURATION
      </div>
      <div
        className="flex items-center justify-between gap-1 mt-1"
        role="group"
        aria-labelledby={`train-duration-${idSuffix}`}
      >
        <button
          type="button"
          onClick={() => changeDuration(-5)}
          disabled={duration <= DURATION_MIN}
          aria-label="5 minutes less"
          className="min-h-11 min-w-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] text-sm font-bold flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          −
        </button>
        <span className="flex items-center gap-1.5 text-center" aria-live="polite">
          <Clock className="w-4 h-4 text-[#2D6A4F] shrink-0" aria-hidden="true" />
          <span className="text-sm font-bold text-[#1C1917]">
            {duration} min
            {!durationSet && <span className="block text-xs font-medium text-[#6B645A]">(default)</span>}
          </span>
        </span>
        <button
          type="button"
          onClick={() => changeDuration(5)}
          disabled={duration >= DURATION_MAX}
          aria-label="5 minutes more"
          className="min-h-11 min-w-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] text-sm font-bold flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          +
        </button>
      </div>
    </div>
  );

  const renderCardioCard = () => (
    <div className="bg-[#FCFBF9] rounded-[26px] p-4 border border-[#1C1917]/[0.06] shadow-xs mb-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#E0F2E9] text-[#2D6A4F] flex items-center justify-center shrink-0">
            <PersonStanding className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#1C1917]">Cardio</h3>
            <p className="text-xs text-[#6B645A] truncate">
              {cardioLogs.length > 0
                ? `${plural(cardioLogs.length, "activity", "activities")} · ≈ ${totalCardioCals} kcal`
                : "Optional: add a walk, run or ride"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowAddCardio(true)}
          className="min-h-11 bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] rounded-full px-3.5 py-2 text-xs font-semibold shrink-0 transition-all cursor-pointer whitespace-nowrap"
        >
          + Log cardio
        </button>
      </div>
      {cardioLogs.length > 0 && (
        <ul className="mt-3 space-y-2">
          {cardioLogs.map((c) => {
            const m = CARDIO_META[c.activity];
            const label = m?.label || c.activity;
            return (
              <li key={c.id} className="bg-[#F6F3EC] rounded-2xl pl-3 flex items-center justify-between gap-2">
                <span className="text-xs text-[#1C1917] min-w-0 truncate">
                  <strong>{label}</strong> · {c.durationMinutes} min
                  {c.distanceKm ? ` · ${c.distanceKm} ${m?.unit || "km"}` : ""}
                  {c.caloriesBurned ? ` · ≈ ${c.caloriesBurned} kcal` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => removeCardioLog(c.id)}
                  aria-label={`Remove ${label}, ${c.durationMinutes} min`}
                  className="min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {cardioLogs.length > 0 && usingFallbackWeight && (
        <FallbackWeightNote onAdd={() => setShowBodyWeightModal(true)} />
      )}
    </div>
  );

  const editingSaved = Boolean(editingSessionId);
  const renderFinishBlock = () =>
    hasAnything ? (
      <div className="pt-2">
        <div className="flex gap-2.5 mb-2">
          <button
            type="button"
            onClick={() => setShowCreateTemplate(true)}
            className="min-h-11 bg-[#FCFBF9] hover:bg-[#F6F3EC] border border-[#1C1917]/[0.08] text-[#1C1917] rounded-full py-3 px-4 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-[#2D6A4F]" aria-hidden="true" />
            <span>Save as template</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="w-full bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-4 px-6 text-sm font-semibold shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] disabled:bg-[#D6D1C7] disabled:text-[#6B645A] disabled:cursor-not-allowed"
        >
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{saving ? "Saving..." : editingSaved ? "Save changes" : "Finish workout"}</span>
        </button>

        {isEditingSession && todaySession && (
          <button
            type="button"
            onClick={() => setIsEditingSession(false)}
            className="w-full min-h-11 text-xs font-semibold text-[#57534E] hover:text-[#1C1917] py-2 text-center mt-1 transition-colors cursor-pointer"
          >
            Back to summary
          </button>
        )}

        <p className="text-xs text-[#6B645A] text-center mt-2.5">
          {(() => {
            const c = countSets(exercises);
            return c.total > 0
              ? `${c.ticked} of ${plural(c.total, "set")} ticked. Ticked sets and cardio are saved to your history.`
              : "Saves your cardio to your training history.";
          })()}
        </p>
      </div>
    ) : null;

  if (loading && pastSessions.length === 0) {
    return <TrainPageSkeleton />;
  }

  return (
    <div className="w-full max-w-md mx-auto lg:max-w-none pb-8 animate-fade-in text-[#1C1917] dark:text-[#F4F1EA]">
      {/* ── SHARED TOP HEADER ROW ── */}
      <div className="flex flex-wrap items-start justify-between gap-3 pt-1 pb-3">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl text-[#1C1917] tracking-tight leading-none">
            Your training
          </h1>
          <p className="text-xs text-[#57534E] mt-1.5 font-medium">
            Move with steady, progressive form.
          </p>
        </div>
        <button
          onClick={() => setShowBodyWeightModal(true)}
          type="button"
          aria-label={latestBodyWeight ? `Body weight ${latestBodyWeight} kg. Log body weight` : "Log body weight"}
          className="min-h-11 bg-[#EFECE4] hover:bg-[#E4E0D6] border border-[#1C1917]/[0.06] rounded-full px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C1917] transition-all cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
        >
          <span aria-hidden="true">⚖️</span>
          <span>
            {latestBodyWeight
              ? `${latestBodyWeight} kg`
              : loadErrors.bodyWeight
              ? "Weight —"
              : "Add weight"}
          </span>
        </button>
      </div>

      {/* Load failures: say so, offer Retry; never show them as empty data. */}
      {anyLoadError && (
        <div
          role="alert"
          className="bg-[#FADCD5]/60 border border-[#C94A38]/25 rounded-2xl p-3.5 mb-4 flex items-center justify-between gap-3"
        >
          <p className="text-xs font-semibold text-[#1C1917] leading-relaxed">
            Couldn&apos;t load your{" "}
            {[
              loadErrors.sessions && "workouts",
              loadErrors.templates && "templates",
              loadErrors.bodyWeight && "body weight",
            ]
              .filter(Boolean)
              .join(", ")}
            . Check your connection.
          </p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="min-h-11 shrink-0 bg-[#191D1A] text-white rounded-full px-4 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {/* ── 3-TAB SEGMENTED SWITCHER ── */}
      <div
        className="bg-[#EFECE4] p-1 rounded-full grid grid-cols-3 gap-1 mb-5"
        role="tablist"
        aria-label="Train sections"
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          const order = ["log", "templates", "history"] as const;
          const i = order.indexOf(view);
          const next = order[(i + (e.key === "ArrowRight" ? 1 : order.length - 1)) % order.length];
          e.preventDefault();
          setView(next);
          document.getElementById(`train-tab-${next}`)?.focus();
        }}
      >
        {(
          [
            { key: "log", label: "Log Workout" },
            { key: "templates", label: "Templates" },
            { key: "history", label: "History" },
          ] as const
        ).map(({ key, label }) => {
          const isActive = view === key;
          return (
            <button
              key={key}
              id={`train-tab-${key}`}
              onClick={() => setView(key)}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`train-panel-${key}`}
              tabIndex={isActive ? 0 : -1}
              className={cn(
                "min-h-11 rounded-full py-2 text-xs transition-all text-center whitespace-nowrap cursor-pointer",
                isActive
                  ? "bg-[#191D1A] text-[#FCFBF9] font-semibold shadow-xs"
                  : "text-[#57534E] hover:text-[#1C1917] font-medium"
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* ── TAB 1: LOG WORKOUT VIEW ── */}
      {view === "log" && (
        <div role="tabpanel" id="train-panel-log" aria-labelledby="train-tab-log">
          {showingTodaySummary && todaySession ? (
            /* ════════════════════════════════════════════════════════════════════
               VIEW 1B: COMPLETED SESSION & SESSION INTELLIGENCE STATE (image_793942.jpg)
               ════════════════════════════════════════════════════════════════════ */
            <div className="space-y-4 animate-fade-in">
              {(() => {
                const sessionMeta = inferWorkoutSplitMeta(todaySession);
                const sessionCals = extractOrComputeWorkoutCalories(todaySession as any, bwKg);
                const sessionExercises: ExerciseLog[] = (todaySession.exercises && todaySession.exercises.length > 0)
                  ? todaySession.exercises
                  : normalizeSessionExercises((todaySession as any).movements || []);
                const sSets = sessionExercises.reduce((a: number, e: ExerciseLog) => a + (e.sets?.length || 0), 0);
                const sVol = sessionExercises.reduce(
                  (acc: number, ex: ExerciseLog) =>
                    acc +
                    (ex.sets || []).reduce((s: number, set: SetLog) => s + (set.weight || 0) * (set.reps || 0), 0),
                  0
                );
                const coachIntel = parseCoachReport(todaySession.summary, todaySession);
                const progress: ExerciseProgress[] = compareWithLastTime(todaySession, pastSessions, todayString());
                const reviewing = reviewingId === todaySession.id;
                const note = reviewNote?.sessionId === todaySession.id ? reviewNote : null;

                return (
                  <>
                    {/* 1. Completed Session Hero Card */}
                    <div className="bg-[#191D1A] text-[#FCFBF9] rounded-[28px] p-4 sm:p-5 shadow-xl">
                      <div className="flex items-center justify-between gap-2">
                        <span className="h-7 px-2.5 sm:px-3 bg-[#2D6A4F]/35 border border-[#6EE7B7]/25 text-[#6EE7B7] rounded-full text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 leading-none">
                          <Check className="w-3 h-3 text-[#6EE7B7] shrink-0" />
                          <span><span className="hidden sm:inline">SESSION </span>COMPLETED</span>
                        </span>
                        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                          <button
                            onClick={() => setShowAddCardio(true)}
                            type="button"
                            className="min-h-11 px-3 bg-[#2D6A4F]/25 hover:bg-[#2D6A4F]/35 text-[#6EE7B7] border border-[#6EE7B7]/20 rounded-full text-xs font-semibold leading-none transition-all inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
                          >
                            + Cardio
                          </button>
                          <button
                            onClick={handleStartEditingToday}
                            type="button"
                            className="min-h-11 px-3 bg-white/10 hover:bg-white/15 text-stone-200 border border-white/10 rounded-full text-xs font-medium leading-none transition-all inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
                          >
                            Edit workout
                          </button>
                        </div>
                      </div>

                      <h2 className="font-serif text-2xl sm:text-3xl text-white mt-3.5 leading-tight">
                        {sessionMeta.title}
                      </h2>

                      {/* Muscle Pills */}
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {sessionMeta.muscles.map((muscle) => (
                          <span
                            key={muscle}
                            className="bg-white/[0.08] text-stone-300 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap shrink-0"
                          >
                            {muscle}
                          </span>
                        ))}
                      </div>

                      {/* 4-Column Telemetry Bento Strip */}
                      <div className="bg-white/[0.06] border border-white/[0.06] rounded-2xl p-3 grid grid-cols-4 gap-2 text-center mt-4">
                        <div>
                          <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                            DURATION
                          </div>
                          <div className="text-base font-bold text-white mt-0.5">
                            {todaySession.durationMinutes ? `${todaySession.durationMinutes}m` : "—"}
                          </div>
                          {(todaySession as any).durationIsDefault && (
                            <div className="text-xs text-stone-400">default</div>
                          )}
                        </div>
                        <div>
                          <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                            ENERGY
                          </div>
                          <div className="text-base font-bold text-[#B8432F] mt-0.5">
                            {sessionCals > 0 ? `≈ ${sessionCals}` : "—"}
                          </div>
                          <div className="text-xs text-stone-400">kcal (est.)</div>
                        </div>
                        <div>
                          <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                            VOLUME
                          </div>
                          <div className="text-base font-bold text-white mt-0.5">
                            {formatVolume(sVol)}
                          </div>
                          {sVol > 0 && <div className="text-xs text-stone-400">kg</div>}
                        </div>
                        <div>
                          <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                            SETS
                          </div>
                          <div className="text-base font-bold text-white mt-0.5">
                            {sSets}
                          </div>
                          <div className="text-xs text-stone-400 truncate">
                            {plural(sessionExercises.length, "exercise")}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 2. Movement Breakdown Card */}
                    {sessionExercises.length > 0 && (
                      <div className="bg-[#FCFBF9] rounded-[28px] p-5 border border-[#1C1917]/[0.06] shadow-xs">
                        <div className="flex items-center justify-between mb-3.5">
                          <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                            MOVEMENT BREAKDOWN
                          </span>
                          <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                            {plural(sessionExercises.length, "exercise")}
                          </span>
                        </div>

                        <div className="space-y-3">
                          {sessionExercises.map((ex: ExerciseLog) => {
                            const maxWeight = (ex.sets || []).reduce((max: number, s: SetLog) => Math.max(max, s.weight || 0), 0);
                            const targetMuscle = getExerciseTargetMuscle(ex.name);

                            return (
                              <div
                                key={ex.id}
                                className="bg-[#F6F3EC] rounded-[20px] p-3.5 border border-[#1C1917]/[0.04]"
                              >
                                <div className="flex items-center justify-between">
                                  <h3 className="text-sm font-bold text-[#1C1917]">{ex.name}</h3>
                                  {maxWeight > 0 && (
                                    <span className="bg-[#E0F2E9] text-[#2D6A4F] rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap shrink-0">
                                      Top set: {maxWeight}kg
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-[#6B645A] mt-0.5">{targetMuscle}</p>

                                <div className="flex flex-wrap gap-1.5 mt-2.5">
                                  {(ex.sets || []).map((set: SetLog, idx: number) => (
                                    <span
                                      key={set.id}
                                      className="bg-[#FCFBF9] border border-[#1C1917]/[0.07] text-[#1C1917] rounded-lg px-2.5 py-1 text-xs font-mono font-semibold shadow-2xs whitespace-nowrap shrink-0"
                                    >
                                      <span className="text-[#6B645A] mr-1">{idx + 1}</span>
                                      {set.distance !== undefined || ex.type === "cardio"
                                        ? `${set.distance ?? ex.distance ?? 0} ${set.distanceUnit ?? ex.distanceUnit ?? "km"}`
                                        : set.unit === "bodyweight"
                                        ? `BW × ${set.reps || 0}`
                                        : `${set.weight || 0}kg × ${set.reps || 0}`}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Cardio logs in Completed Session (if any) */}
                    {(todaySession.cardioLogs ?? []).length > 0 && (
                      <div className="bg-[#FCFBF9] rounded-[28px] p-5 border border-[#1C1917]/[0.06] shadow-xs">
                        <div className="flex items-center justify-between mb-3.5">
                          <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                            CARDIO & ZONE 2
                          </span>
                          <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                            {plural(todaySession.cardioLogs!.length, "activity", "activities")}
                          </span>
                        </div>
                        <div className="space-y-2">
                          {todaySession.cardioLogs!.map((c) => {
                            const meta = CARDIO_META[c.activity];
                            const Icon = meta?.icon || PersonStanding;
                            return (
                              <div
                                key={c.id}
                                className="bg-[#F6F3EC] rounded-2xl p-3 flex items-center justify-between"
                              >
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-xl bg-[#E0F2E9] text-[#2D6A4F] flex items-center justify-center">
                                    <Icon className="w-4 h-4" />
                                  </div>
                                  <div>
                                    <p className="text-xs font-bold text-[#1C1917]">{meta?.label || c.activity}</p>
                                    <p className="text-xs text-[#6B645A]">
                                      {c.durationMinutes} min{c.distanceKm ? ` · ${c.distanceKm} ${meta?.unit || "km"}` : ""}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-xs font-bold text-[#B8432F]">
                                  ≈ {c.caloriesBurned || calcCardioCals(c.activity, c.durationMinutes, bwKg)} kcal
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        {usingFallbackWeight && <FallbackWeightNote onAdd={() => setShowBodyWeightModal(true)} />}
                      </div>
                    )}

                    {/* 3. Editorial "Session Intelligence" (Orbit Biomechanical Synthesis) Card */}
                    <div className="bg-[#FCFBF9] dark:bg-[#141916] rounded-[28px] p-5 border border-[#1C1917]/[0.06] dark:border-white/[0.07] shadow-xs">
                      <div className="flex items-start justify-between gap-2 mb-4">
                        <div>
                          <div className="text-xs font-bold tracking-[0.14em] uppercase text-[#2D6A4F] dark:text-[#34D399]">
                            {todaySession.summary ? "ORBIT SUMMARY" : "WHAT YOU LOGGED"}
                          </div>
                          <h3 className="font-serif text-2xl text-[#1C1917] dark:text-[#F4F1EA] mt-0.5 leading-tight">
                            Session summary
                          </h3>
                        </div>
                        {coachIntel.intensityBadge && (
                        <span className="bg-[#FADCD5]/70 dark:bg-[#341B18] text-[#B8432F] dark:text-[#F87171] rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap shrink-0 border border-transparent dark:border-[#E05A47]/30">
                          {coachIntel.intensityBadge}
                        </span>
                        )}
                      </div>

                      <div className="space-y-3">
                        {/* Progress since last time: worked out from the log, always shown */}
                        {progress.length > 0 && (
                        <div className="bg-[#FCFBF9] dark:bg-[#101412] border border-[#1C1917]/[0.08] dark:border-white/[0.08] rounded-[20px] p-4">
                          <div className="text-xs font-bold tracking-wider uppercase text-[#1C1917] dark:text-[#F4F1EA] flex items-center gap-1.5">
                            <TrendingUp className="w-3.5 h-3.5 text-[#2D6A4F] dark:text-[#34D399]" aria-hidden="true" />
                            PROGRESS SINCE LAST TIME
                          </div>
                          <ul className="mt-2.5 space-y-3">
                            {progress.map((p) => (
                              <li key={p.name} className="text-xs leading-relaxed">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EA]">{p.name}</span>
                                  <span
                                    className={cn(
                                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold",
                                      p.trend === "up" && "bg-[#B7F0D0] text-[#1B4332]",
                                      p.trend === "down" && "bg-[#FADCD5] dark:bg-[#341B18] text-[#B8432F] dark:text-[#F87171]",
                                      (p.trend === "same" || p.trend === "new") && "bg-[#F6F3EC] dark:bg-[#181E1A] text-[#57534E] dark:text-[#9CA39E]"
                                    )}
                                  >
                                    {p.trend === "new"
                                      ? "First time"
                                      : p.trend === "same"
                                        ? "Level"
                                        : `${p.trend === "up" ? "▲" : "▼"} ${Math.abs(p.strengthPct ?? p.volumePct ?? 0)}%`}
                                  </span>
                                </div>
                                <p className="text-[#57534E] dark:text-[#9CA39E] mt-1">{p.line}</p>
                                <p className="text-[#2D6A4F] dark:text-[#34D399] font-medium mt-0.5">{p.next}</p>
                              </li>
                            ))}
                          </ul>
                        </div>
                        )}

                        {reviewing && (
                          <p role="status" className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#9CA39E] px-1">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            Orbit is writing your review…
                          </p>
                        )}
                        {note && (
                          <p className="text-xs text-[#57534E] dark:text-[#9CA39E] px-1">
                            {note.text} Your progress numbers above are always worked out for you.
                            {note.upgrade && (
                              <>
                                {" "}
                                <a href="/pricing" className="font-semibold text-[#2D6A4F] dark:text-[#34D399] underline underline-offset-2">
                                  See Pro
                                </a>
                              </>
                            )}
                          </p>
                        )}

                        {/* Sub-Card 1: Mint Sage Highlight */}
                        {coachIntel.volumeHighlight && (
                        <div className="bg-[#F2F9F5] dark:bg-[#13221B] border border-[#2D6A4F]/20 dark:border-[#34D399]/25 text-[#1C1917] dark:text-[#E6F4ED] rounded-[20px] p-4">
                          <div className="text-xs font-bold tracking-wider uppercase text-[#2D6A4F] dark:text-[#34D399] flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 text-[#2D6A4F] dark:text-[#34D399]" />
                            WHAT YOU DID WELL
                          </div>
                          <p
                            className={cn(
                              "text-xs text-[#1C1917] dark:text-[#E6F4ED] leading-relaxed mt-1.5",
                              "whitespace-pre-line",
                              !showFullAnalysis && "line-clamp-3"
                            )}
                          >
                            {coachIntel.volumeHighlight}
                          </p>
                        </div>
                        )}

                        {/* Sub-Card 2: Warm Stone Progression */}
                        {coachIntel.loadProgression && (
                        <div className="bg-[#F6F3EC] dark:bg-[#181E1A] border border-[#1C1917]/[0.06] dark:border-white/[0.08] rounded-[20px] p-4">
                          <div className="text-xs font-bold tracking-wider uppercase text-[#1C1917] dark:text-[#F4F1EA] flex items-center gap-1.5">
                            <TrendingUp className="w-3.5 h-3.5 text-[#1C1917] dark:text-[#34D399]" />
                            WHERE TO IMPROVE
                          </div>
                          <p
                            className={cn(
                              "text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed mt-1.5",
                              "whitespace-pre-line",
                              !showFullAnalysis && "line-clamp-3"
                            )}
                          >
                            {coachIntel.loadProgression}
                          </p>
                        </div>
                        )}

                        {/* Sub-Card 3: Deep Botanical Espresso Next Session Tip */}
                        {coachIntel.nextSessionTip && (
                        <div className="bg-[#191D1A] dark:bg-[#101412] text-[#FCFBF9] rounded-[20px] p-4 shadow-md border border-transparent dark:border-white/[0.08]">
                          <div className="text-xs font-bold tracking-wider uppercase text-[#B8432F] flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#B8432F]" />
                            HOW TO GROW NEXT
                          </div>
                          <p className="text-xs text-stone-200 dark:text-stone-300 leading-relaxed mt-1.5 whitespace-pre-line">
                            {coachIntel.nextSessionTip}
                          </p>
                        </div>
                        )}
                      </div>

                      {/* Interactive Scannable Toggle */}
                      {(coachIntel.loadProgression || coachIntel.volumeHighlight.length > 160) && (
                      <button
                        type="button"
                        onClick={() => setShowFullAnalysis(!showFullAnalysis)}
                        className="w-full mt-3 pt-2.5 border-t border-[#1C1917]/[0.06] text-center text-xs font-semibold text-[#2D6A4F] hover:text-[#191D1A] flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        {showFullAnalysis ? "Show less ⌃" : "Show full review ⌄"}
                      </button>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          ) : (
            /* ════════════════════════════════════════════════════════════════════
               VIEW 1A: ACTIVE LOGGING STATE (image_7939bf.jpg)
               ════════════════════════════════════════════════════════════════════ */
            <div className="space-y-4 animate-fade-in">
        {/* ─── MOBILE VIEW (< 1024px) ─── */}
        <div className="lg:hidden space-y-4">

              {/* 1. Assigned Split Hero Launcher Card OR Editing Status Bar */}
              {isEditingSession && todaySession ? (
                <div className="bg-[#EFECE4] border border-[#1C1917]/[0.08] rounded-2xl p-3.5 mb-4 flex items-center justify-between animate-fade-in">
                  <span className="text-xs font-semibold text-[#1C1917]">
                    {editingSessionId === todaySession.id ? "✎ Editing today's workout" : "New workout"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsEditingSession(false)}
                    className="min-h-11 text-xs font-bold text-[#2D6A4F] hover:underline cursor-pointer"
                  >
                    ← Back to summary
                  </button>
                </div>
              ) : (
                <div className="bg-[#191D1A] text-[#FCFBF9] rounded-[28px] p-5 shadow-[0_18px_38px_-12px_rgba(25,29,26,0.28)] mb-4">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span className="bg-[#2D6A4F]/30 border border-[#6EE7B7]/20 text-[#6EE7B7] rounded-full px-3 py-1 text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#6EE7B7] shrink-0" />
                      {splitBadge}
                    </span>
                    {assignedRoutine?.planName && hasAssignedPlan && (
                      <span className="text-xs text-stone-300 font-medium truncate max-w-[180px]">
                        {assignedRoutine.planName}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3.5 mb-4">
                    <div className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 border border-white/10 relative">
                      <img
                        src="https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=300&q=75"
                        alt="Gym session"
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="font-serif text-2xl text-white leading-tight truncate">
                        {primarySession.name}
                      </h2>
                      <p className="text-xs text-stone-400 mt-0.5 truncate">
                        {primarySession.muscleSummary} · {plural(primarySession.exercises.length, "exercise")}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLoadTemplate(primarySession.rawTemplate)}
                    className="w-full bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98]"
                  >
                    Load {primarySession.name} →
                  </button>

                  {/* Other Split Sessions Strip */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar mt-3.5 pt-3 border-t border-white/[0.08]">
                    {assignedTemplates.slice(1).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleLoadTemplate(tpl)}
                        className="min-h-11 bg-white/[0.07] hover:bg-white/[0.14] text-stone-200 rounded-full px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0 transition-all"
                      >
                        <strong className="text-white">{tpl.name}</strong> · {plural(tpl.exercises.length, "exercise")}
                      </button>
                    ))}
                    {assignedTemplates.length <= 1 &&
                      starterLibrary.slice(1, 4).map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleLoadTemplate(tpl)}
                          className="min-h-11 bg-white/[0.07] hover:bg-white/[0.14] text-stone-200 rounded-full px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0 transition-all"
                        >
                          <strong className="text-white">{tpl.name}</strong>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* 2. Session Date & Duration */}
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 mb-5">
                {renderDateCard("m")}
                {renderDurationCard("m")}
              </div>

              {/* 3. Strength Movements Section */}
              <div className="mb-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                      STRENGTH MOVEMENTS
                    </span>
                    <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                      {plural(exercises.length, "exercise")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setShowAddExercise(true)}
                      className="min-h-11 bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] rounded-full px-3.5 py-1 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      + Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowVoice(true)}
                      className="min-h-11 bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] rounded-full px-3.5 py-1 text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Mic className="w-3 h-3 text-[#B8432F]" /> Voice
                    </button>
                  </div>
                </div>

                {showAddExercise && (
                  <div className="bg-[#FCFBF9] p-3.5 rounded-[22px] border border-[#1C1917]/[0.08] shadow-xs flex items-center gap-2 mb-3 animate-slide-down">
                    <input
                      autoFocus
                      type="text"
                      placeholder="Exercise name"
                      value={newExerciseName}
                      onChange={(e) => setNewExerciseName(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && addExercise()}
                      className="bg-[#F6F3EC] rounded-xl px-3 py-2 text-xs font-semibold text-[#1C1917] flex-1 min-w-0 outline-none border border-[#1C1917]/[0.06]"
                    />
                    <button
                      type="button"
                      onClick={addExercise}
                      className="shrink-0 min-h-11 bg-[#191D1A] hover:bg-[#2D6A4F] text-white rounded-xl px-4 py-2 text-xs font-semibold transition-all"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddExercise(false)}
                      aria-label="Cancel adding an exercise"
                      className="shrink-0 min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#1C1917]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {exercises.length === 0 && !showAddExercise && (
                  <div className="bg-[#FCFBF9] rounded-[26px] p-6 text-center border border-[#1C1917]/[0.06] shadow-xs">
                    <Dumbbell className="w-8 h-8 text-[#6B645A] mx-auto mb-2 opacity-60" />
                    <p className="font-serif text-lg text-[#1C1917]">No exercises yet</p>
                    <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                      Load {primarySession.name} above or add exercises one by one.
                    </p>
                    <div className="flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadTemplate(primarySession.rawTemplate)}
                        className="min-h-11 bg-[#191D1A] text-white rounded-full px-4 py-2 text-xs font-semibold"
                      >
                        {hasAssignedPlan ? "Load assigned workout" : `Load ${primarySession.name}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddExercise(true)}
                        className="min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full px-4 py-2 text-xs font-semibold"
                      >
                        + Add exercise
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-3.5">
                  {exercises.map((ex) => (
                    <div
                      key={ex.id}
                      role="group"
                      aria-label={ex.name}
                      className="bg-[#FCFBF9] rounded-[26px] p-4 border border-[#1C1917]/[0.06] shadow-xs"
                    >
                      {/* Top Row */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-xl bg-[#E0F2E9] text-[#2D6A4F] flex items-center justify-center shrink-0">
                            <Dumbbell className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="font-sans font-bold text-base text-[#1C1917] truncate">
                              {ex.name}
                            </h3>
                            <p className="text-xs text-[#6B645A] truncate">
                              {getExerciseTargetMuscle(ex.name)}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeExercise(ex.id)}
                          aria-label={`Remove ${ex.name}`}
                          className="min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Set Table Header */}
                      <div
                        aria-hidden="true"
                        className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem_2.75rem] gap-2 text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] mt-4 mb-2 px-1"
                      >
                        <div className="text-center">SET</div>
                        <div className="text-center">KG</div>
                        <div className="text-center">REPS</div>
                        <div className="text-center">DONE</div>
                        <div />
                      </div>

                      {/* Set Rows */}
                      <div className="space-y-2">
                        {ex.sets.map((set, setIdx) => {
                          const prevText = formatPreviousSet(previousSetFor(lastSetsByExercise.get(exerciseKey(ex.name)), setIdx));
                          const n = setIdx + 1;

                          return (
                            <div key={set.id}>
                              <div className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem_2.75rem] gap-2 items-center">
                                {/* Set badge */}
                                <div className="flex justify-center">
                                  <span className="w-6 h-6 rounded-full bg-[#EFECE4] text-[#1C1917] text-xs font-bold flex items-center justify-center">
                                    {n}
                                  </span>
                                </div>

                                {/* KG Input or Distance or BW */}
                                <div>
                                  {ex.type === "cardio" || set.distance !== undefined ? (
                                    <div className="min-h-11 bg-[#F6F3EC] border border-[#1C1917]/[0.08] rounded-xl py-1.5 px-2 text-center text-xs font-bold text-[#1C1917] w-full truncate flex items-center justify-center">
                                      {set.distance ?? ex.distance ?? 0} {set.distanceUnit ?? ex.distanceUnit ?? "km"}
                                    </div>
                                  ) : (
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      min={0}
                                      max={WEIGHT_MAX_KG}
                                      step="any"
                                      aria-label={`Set ${n} weight in kg`}
                                      placeholder={set.unit === "bodyweight" ? "BW" : "0"}
                                      value={set.unit === "bodyweight" ? "" : set.weight || ""}
                                      disabled={set.unit === "bodyweight"}
                                      onChange={(e) =>
                                        updateSet(ex.id, set.id, { weight: clampWeight(e.target.value) })
                                      }
                                      className="min-h-11 bg-[#F6F3EC] border border-[#1C1917]/[0.08] rounded-xl py-1.5 px-2 text-center text-xs font-bold text-[#1C1917] w-full outline-none focus:border-[#2D6A4F] disabled:opacity-75 disabled:cursor-not-allowed"
                                    />
                                  )}
                                </div>

                                {/* Reps Input */}
                                <div>
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    max={REPS_MAX}
                                    step={1}
                                    aria-label={`Set ${n} reps`}
                                    placeholder="0"
                                    value={set.reps || ""}
                                    onChange={(e) =>
                                      updateSet(ex.id, set.id, { reps: clampReps(e.target.value) })
                                    }
                                    className="min-h-11 bg-[#F6F3EC] border border-[#1C1917]/[0.08] rounded-xl py-1.5 px-2 text-center text-xs font-bold text-[#1C1917] w-full outline-none focus:border-[#2D6A4F]"
                                  />
                                </div>

                                {/* Done toggle */}
                                <button
                                  type="button"
                                  onClick={() => updateSet(ex.id, set.id, { completed: !set.completed })}
                                  aria-pressed={Boolean(set.completed)}
                                  aria-label={`Mark set ${n} done`}
                                  className={cn(
                                    "min-h-11 w-full rounded-xl flex items-center justify-center gap-0.5 text-xs font-bold transition-all cursor-pointer",
                                    set.completed
                                      ? "bg-[#2D6A4F] text-white border border-[#34D399]/40 shadow-xs"
                                      : "border border-[#1C1917]/20 dark:border-white/25 bg-[#F6F3EC] dark:bg-[#18201C] text-[#57534E] dark:text-[#9CA39E] hover:border-[#2D6A4F] hover:text-[#2D6A4F]"
                                  )}
                                >
                                  {set.completed && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                                  Done
                                </button>

                                {/* Remove set */}
                                <button
                                  type="button"
                                  onClick={() => removeSet(ex.id, set.id)}
                                  aria-label={`Remove set ${n} of ${ex.name}`}
                                  className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-[#6B645A] hover:text-[#B8432F] transition-colors cursor-pointer"
                                >
                                  <X className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                              {prevText !== "—" && (
                                <p className="text-xs text-[#6B645A] font-mono pl-9 mt-0.5">Last time: {prevText}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Add Set Button */}
                      <button
                        type="button"
                        onClick={() => addSet(ex.id)}
                        className="w-full min-h-11 bg-[#F6F3EC] hover:bg-[#EFECE4] text-[#57534E] rounded-2xl py-2.5 text-xs font-semibold mt-3 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        + Add set
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {renderCardioCard()}
              {renderFinishBlock()}
            
        </div>

        {/* ─── DESKTOP VIEW (lg: 1024px+) — 12-Column Responsive Studio Architecture (image_49d467.jpg) ─── */}
        <div className="hidden lg:grid grid-cols-12 gap-6 items-start">
          {/* ── LEFT 5 COLUMNS: Hero Split, Date & Recovery Telemetry ── */}
          <div className="col-span-5 min-w-0 space-y-4">
            {/* 1. Dark Espresso Assigned Split Hero Card */}
            <div className="bg-[#191D1A] text-[#FCFBF9] rounded-[28px] p-5 shadow-xl border border-white/[0.08] relative overflow-hidden">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="bg-[#2D6A4F]/30 border border-[#6EE7B7]/20 text-[#6EE7B7] rounded-full px-3 py-1 text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#6EE7B7]" />
                  {splitBadge}
                </span>
              </div>

              {/* Wide h-40 gym photography banner with badge */}
              <div className="h-40 rounded-2xl overflow-hidden relative border border-white/10 mb-3.5">
                <img
                  src="https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=600&q=75"
                  alt="Dumbbell workout studio"
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent flex items-end p-3.5">
                  <span className="bg-[#C94A38] text-white text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-md shadow-xs">
                    YOUR NEXT WORKOUT
                  </span>
                </div>
              </div>

              <div>
                <h2 className="font-serif text-2xl text-white leading-tight">
                  {primarySession.name}
                </h2>
                <p className="text-xs text-stone-400 mt-1">
                  {primarySession.muscleSummary} · {plural(primarySession.exercises.length, "exercise")}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleLoadTemplate(primarySession.rawTemplate)}
                className="w-full bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-3 px-4 text-xs font-semibold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98] cursor-pointer mt-4"
              >
                Load {primarySession.name} →
              </button>

              {/* Quick Template Switch Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mt-3.5 pt-3 border-t border-white/[0.08]">
                {assignedTemplates.slice(1).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleLoadTemplate(tpl)}
                    className="min-h-11 bg-white/[0.07] hover:bg-white/[0.14] text-stone-200 rounded-full px-3 py-1 text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer"
                  >
                    <strong className="text-white">{tpl.name}</strong> · {plural(tpl.exercises.length, "exercise")}
                  </button>
                ))}
                {assignedTemplates.length <= 1 &&
                  starterLibrary.slice(1, 4).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleLoadTemplate(tpl)}
                      className="min-h-11 bg-white/[0.07] hover:bg-white/[0.14] text-stone-200 rounded-full px-3 py-1 text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer"
                    >
                      <strong className="text-white">{tpl.name}</strong>
                    </button>
                  ))}
              </div>
            </div>

            {/* 2. Session Date & Duration */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {renderDateCard("d")}
              {renderDurationCard("d")}
            </div>

            {/* 3. Weekly Recovery & Volume Telemetry Card */}
            <div className="bg-[#FCFBF9] rounded-[24px] p-5 border border-[#1C1917]/[0.06] shadow-xs space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                  PLAN YOUR RECOVERY
                </span>
                <span className="text-xs font-semibold text-[#2D6A4F] bg-[#E0F2E9] px-2 py-0.5 rounded-full">
                  Training history
                </span>
              </div>

              <p className="text-sm text-[#57534E]">Recovery is not measured here. Review your recent training and how you feel before choosing your next session.</p>

              <div className="pt-2 border-t border-[#1C1917]/[0.06] flex items-center gap-2 text-xs text-[#57534E]">
                <Sparkles className="w-3.5 h-3.5 text-[#B8432F] shrink-0" />
                <span>Your training log helps you plan your next session.</span>
              </div>
            </div>
          </div>

          {/* ── RIGHT 7 COLUMNS: Exercises, Sets Table, and Save Banner ── */}
          <div className="col-span-7 min-w-0 space-y-4">
            {/* 1. Strength Movements Header Row */}
            <div className="flex items-center justify-between gap-2 bg-[#FCFBF9] rounded-[24px] p-4 border border-[#1C1917]/[0.06] shadow-xs">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                  STRENGTH MOVEMENTS
                </span>
                <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                  {plural(exercises.length, "exercise")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddExercise(true)}
                  className="min-h-11 bg-[#EFECE4] hover:bg-[#191D1A] hover:text-white text-[#1C1917] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add exercise
                </button>
                <button
                  type="button"
                  onClick={() => setShowVoice(true)}
                  className="min-h-11 bg-[#EFECE4] hover:bg-[#191D1A] hover:text-white text-[#1C1917] rounded-full px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Mic className="w-3.5 h-3.5 text-[#B8432F]" /> Voice Log
                </button>
              </div>
            </div>

            {/* Exercise Add Prompt Input */}
            {showAddExercise && (
              <div className="bg-[#FCFBF9] p-3.5 rounded-[22px] border border-[#1C1917]/[0.08] shadow-xs flex items-center gap-2 animate-slide-down">
                <input
                  autoFocus
                  type="text"
                  placeholder="Exercise name"
                  value={newExerciseName}
                  onChange={(e) => setNewExerciseName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addExercise()}
                  className="bg-[#F6F3EC] rounded-xl px-3 py-2 text-xs font-semibold text-[#1C1917] flex-1 min-w-0 outline-none border border-[#1C1917]/[0.06]"
                />
                <button
                  type="button"
                  onClick={addExercise}
                  className="shrink-0 min-h-11 bg-[#191D1A] hover:bg-[#2D6A4F] text-white rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddExercise(false)}
                  aria-label="Cancel adding an exercise"
                  className="shrink-0 min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#1C1917] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Empty State */}
            {exercises.length === 0 && !showAddExercise && (
              <div className="bg-[#FCFBF9] rounded-[26px] p-8 text-center border border-[#1C1917]/[0.06] shadow-xs">
                <Dumbbell className="w-10 h-10 text-[#6B645A] mx-auto mb-2 opacity-60" />
                <p className="font-serif text-xl text-[#1C1917]">No exercises yet</p>
                <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                  Load {primarySession.name} on the left or add exercises one by one.
                </p>
                <button
                  type="button"
                  onClick={() => handleLoadTemplate(primarySession.rawTemplate)}
                  className="bg-[#191D1A] hover:bg-[#2D6A4F] text-white rounded-full px-5 py-2 text-xs font-semibold transition-all cursor-pointer"
                >
                  {hasAssignedPlan ? "Load assigned workout" : `Load ${primarySession.name}`}
                </button>
              </div>
            )}

            {/* 2. Tabular Exercise Set Cards */}
            <div className="space-y-4">
              {exercises.map((ex) => (
                <div
                  key={ex.id}
                  role="group"
                  aria-label={ex.name}
                  className="bg-[#FCFBF9] rounded-[26px] p-5 border border-[#1C1917]/[0.06] shadow-xs"
                >
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-[#E0F2E9] text-[#2D6A4F] flex items-center justify-center shrink-0">
                        <Dumbbell className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-sans font-bold text-base text-[#1C1917] truncate">
                          {ex.name}
                        </h3>
                        <p className="text-xs text-[#6B645A] truncate">
                          {getExerciseTargetMuscle(ex.name)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => removeExercise(ex.id)}
                        aria-label={`Remove ${ex.name}`}
                        className="min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Desktop Set Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#1C1917]/[0.06] text-xs font-bold tracking-wider uppercase text-[#6B645A]">
                          <th scope="col" className="py-2 px-2 text-center w-12">SET</th>
                          <th scope="col" className="py-2 px-3 text-center">LAST TIME</th>
                          <th scope="col" className="py-2 px-3 text-center">WEIGHT (KG)</th>
                          <th scope="col" className="py-2 px-3 text-center">REPS</th>
                          <th scope="col" className="py-2 px-2 text-center w-20">DONE</th>
                          <th scope="col" className="py-2 px-2 w-12"><span className="sr-only">Remove</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C1917]/[0.04]">
                        {ex.sets.map((set, setIdx) => {
                          const prevText = formatPreviousSet(previousSetFor(lastSetsByExercise.get(exerciseKey(ex.name)), setIdx));
                          const n = setIdx + 1;
                          return (
                            <tr key={set.id} className="hover:bg-black/[0.01]">
                              <td className="py-1.5 px-2 text-center">
                                <span className="w-6 h-6 rounded-full bg-[#EFECE4] text-[#1C1917] text-xs font-bold inline-flex items-center justify-center">
                                  {n}
                                </span>
                              </td>
                              <td className="py-1.5 px-3 text-center font-mono text-[#6B645A]">
                                {prevText}
                              </td>
                              <td className="py-1.5 px-3 text-center">
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  max={WEIGHT_MAX_KG}
                                  step="any"
                                  aria-label={`Set ${n} weight in kg`}
                                  value={set.unit === "bodyweight" ? "" : set.weight || ""}
                                  disabled={set.unit === "bodyweight"}
                                  onChange={(e) =>
                                    updateSet(ex.id, set.id, { weight: clampWeight(e.target.value) })
                                  }
                                  placeholder={set.unit === "bodyweight" ? "BW" : "0"}
                                  className="w-20 min-h-11 bg-[#F6F3EC] rounded-xl py-1 px-2 text-center font-bold text-[#1C1917] border border-[#1C1917]/[0.06] outline-none focus:border-[#2D6A4F] disabled:opacity-75 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-1.5 px-3 text-center">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  max={REPS_MAX}
                                  step={1}
                                  aria-label={`Set ${n} reps`}
                                  value={set.reps || ""}
                                  onChange={(e) =>
                                    updateSet(ex.id, set.id, { reps: clampReps(e.target.value) })
                                  }
                                  placeholder="0"
                                  className="w-20 min-h-11 bg-[#F6F3EC] rounded-xl py-1 px-2 text-center font-bold text-[#1C1917] border border-[#1C1917]/[0.06] outline-none focus:border-[#2D6A4F]"
                                />
                              </td>
                              <td className="py-1.5 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => updateSet(ex.id, set.id, { completed: !set.completed })}
                                  aria-pressed={Boolean(set.completed)}
                                  aria-label={`Mark set ${n} done`}
                                  className={cn(
                                    "min-h-11 min-w-[64px] px-2.5 rounded-xl flex items-center justify-center gap-1 text-xs font-bold transition-all cursor-pointer mx-auto",
                                    set.completed
                                      ? "bg-[#2D6A4F] text-white border border-[#34D399]/40 shadow-xs"
                                      : "border border-[#1C1917]/20 dark:border-white/25 bg-[#F6F3EC] dark:bg-[#18201C] text-[#57534E] dark:text-[#9CA39E] hover:border-[#2D6A4F] hover:text-[#2D6A4F]"
                                  )}
                                >
                                  {set.completed && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                                  Done
                                </button>
                              </td>
                              <td className="py-1.5 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeSet(ex.id, set.id)}
                                  aria-label={`Remove set ${n} of ${ex.name}`}
                                  className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl text-[#6B645A] hover:text-[#B8432F] transition-colors cursor-pointer"
                                >
                                  <X className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center justify-between pt-3 mt-2 border-t border-[#1C1917]/[0.06]">
                    <button
                      type="button"
                      onClick={() => addSet(ex.id)}
                      className="min-h-11 bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] text-xs font-semibold px-3 py-1.5 rounded-full inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add set
                    </button>
                    <span className="text-xs text-[#6B645A] bg-[#EFECE4] px-2.5 py-0.5 rounded-full">
                      Suggested rest: 90s
                    </span>
                  </div>
                </div>
              ))}
            </div>

              {renderCardioCard()}
              {renderFinishBlock()}
          </div>
        </div>

      </div>
          )}
        </div>
      )}

      {/* ── TAB 2: TEMPLATES VIEW (image_7938fd.jpg) ── */}
      {view === "templates" && (
        <div role="tabpanel" id="train-panel-templates" aria-labelledby="train-tab-templates" className="space-y-6 animate-fade-in">
          {/* Section 1: Assigned (or suggested) workouts */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                {hasAssignedPlan
                  ? `YOUR PLAN${assignedRoutine?.daysPerWeek ? ` · ${assignedRoutine.daysPerWeek} SESSIONS / WK` : ""}`
                  : "SUGGESTED WORKOUTS"}
              </span>
              {hasAssignedPlan && assignedRoutine?.planName && (
                <span className="bg-[#D1FAE5] text-[#1B4332] text-xs font-bold px-2.5 py-0.5 rounded-full truncate max-w-[50%]">
                  {assignedRoutine.planName}
                </span>
              )}
            </div>

            <div className="space-y-3">
              {(assignedTemplates.length > 0 ? assignedTemplates : starterLibrary.slice(0, 3)).map(
                (tpl, idx) => {
                  const isExpanded = Boolean(expandedTemplateIds[tpl.id]);
                  const meta = inferWorkoutSplitMeta({ name: tpl.name, exercises: tpl.exercises as any });
                  const coverPhoto = getTemplateCoverPhoto(tpl.name, meta.category);
                  const totalSetsCount = tpl.exercises.reduce((a, e) => a + e.defaultSets, 0);

                  return (
                    <div
                      key={tpl.id}
                      className="bg-[#FCFBF9] dark:bg-[#141916] rounded-[26px] p-3.5 border border-[#1C1917]/[0.06] dark:border-white/[0.08] shadow-xs"
                    >
                      <div className="flex items-center gap-3">
                        {/* Photo Thumbnail */}
                        <div className="w-16 h-16 rounded-2xl overflow-hidden relative shrink-0 shadow-2xs">
                          <img
                            src={coverPhoto}
                            alt={tpl.name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                          <div className="absolute inset-x-0 bottom-0 bg-[#191D1A]/85 text-white text-xs font-bold text-center py-0.5 tracking-wider uppercase">
                            {meta.badgeLabel}
                          </div>
                        </div>

                        {/* Middle Info */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <span className="bg-[#D1FAE5] dark:bg-[#142B20] text-[#1B4332] dark:text-[#6EE7B7] border border-transparent dark:border-[#34D399]/20 text-xs font-bold px-2 py-0.5 rounded-full">
                              {hasAssignedPlan ? "ASSIGNED" : "SUGGESTED"}
                            </span>
                          </div>
                          <h3 className="font-serif font-bold text-[15px] sm:text-lg text-[#1C1917] dark:text-[#F4F1EA] leading-snug mt-1 whitespace-nowrap truncate">
                            {tpl.name}
                          </h3>
                          <p className="text-xs text-[#6B645A] truncate">
                            {plural(tpl.exercises.length, "exercise")} · {plural(totalSetsCount, "set")}
                          </p>
                        </div>

                        {/* Right Actions */}
                        <div className="flex flex-col items-end justify-between gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleLoadTemplate(tpl)}
                            aria-label={`Load ${tpl.name}`}
                            className="min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all shadow-xs cursor-pointer active:scale-95"
                          >
                            Load →
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTemplateIds((prev) => ({
                                ...prev,
                                [tpl.id]: !prev[tpl.id],
                              }))
                            }
                            aria-expanded={isExpanded}
                            aria-label={`${isExpanded ? "Hide" : "Show"} exercises in ${tpl.name}`}
                            className="min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#1C1917] transition-colors cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Expanded Movement Drawer */}
                      {isExpanded && (
                        <div className="bg-[#F6F3EC] rounded-[20px] p-3.5 mt-3.5 space-y-2 border border-[#1C1917]/[0.05] animate-slide-down">
                          <div className="flex items-center justify-between text-xs font-bold text-[#6B645A] tracking-wider uppercase mb-1">
                            <span>{plural(tpl.exercises.length, "exercise")}</span>
                          </div>
                          {tpl.exercises.map((ex, exIdx) => (
                            <div
                              key={ex.id || exIdx}
                              className="bg-[#FCFBF9] rounded-xl p-2.5 flex items-center justify-between text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <span className="font-semibold text-[#1C1917]">
                                  {exIdx + 1}. {ex.name}
                                </span>
                                <span className="text-xs text-[#6B645A] block">
                                  {getExerciseTargetMuscle(ex.name)}
                                </span>
                              </div>
                              <div className="text-right shrink-0 font-medium text-[#1C1917]">
                                {ex.defaultSets} × {ex.defaultReps}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }
              )}
            </div>
          </div>

          {/* Section 2: Curated Splits by Muscle Group (2x2 Grid) */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]">
                STARTER WORKOUTS
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {starterLibrary.slice(0, 4).map((preset) => {
                const cover = getTemplateCoverPhoto(preset.name);
                return (
                  <div
                    key={preset.id}
                    className="bg-[#FCFBF9] dark:bg-[#141916] rounded-[24px] overflow-hidden border border-[#1C1917]/[0.06] dark:border-white/[0.08] shadow-xs flex flex-col justify-between"
                  >
                    <div className="h-24 w-full relative overflow-hidden">
                      <img
                        src={cover}
                        alt={preset.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      <span className="absolute top-2 left-2 bg-[#191D1A]/85 backdrop-blur-md text-[#F4F1EA] border border-white/15 px-2.5 py-1 rounded-full text-xs font-bold shadow-xs">
                        {plural(preset.exercises.length, "exercise")}
                      </span>
                    </div>
                    <div className="p-3.5 flex-1 flex flex-col justify-between">
                      <div>
                        <h4 className="font-bold text-sm text-[#1C1917] dark:text-[#F4F1EA] leading-tight">
                          {preset.name}
                        </h4>
                        <p className="text-xs text-[#57534E] dark:text-[#9CA39E] mt-1 line-clamp-2 leading-relaxed">
                          {preset.description || "Targeted resistance routine for muscle stimulation."}
                        </p>
                      </div>
                      <div className="flex items-center justify-end mt-3 pt-2 border-t border-[#1C1917]/[0.05] dark:border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => handleLoadTemplate(preset)}
                          aria-label={`Load ${preset.name}`}
                          className="min-h-11 bg-[#EFECE4] dark:bg-[#1C221E] hover:bg-[#191D1A] dark:hover:bg-[#2D6A4F] hover:text-white text-[#1C1917] dark:text-[#F4F1EA] rounded-full px-4 py-1 text-xs font-semibold transition-all cursor-pointer border border-transparent dark:border-white/[0.06]"
                        >
                          Load
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 3: Personal Workout Templates */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]">
                PERSONAL WORKOUT TEMPLATES
              </span>
              <span className="text-xs font-semibold text-[#6B645A]">
                {loadErrors.templates ? "" : plural(customTemplates.length, "template")}
              </span>
            </div>

            {loadErrors.templates && (
              <LoadErrorCard
                message="Couldn't load your templates. Check your connection."
                onRetry={() => setReloadKey((k) => k + 1)}
              />
            )}

            {/* Custom Saved Templates */}
            {customTemplates.length > 0 && (
              <div className="space-y-3 mb-4">
                {customTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="bg-[#FCFBF9] dark:bg-[#141916] rounded-[24px] p-3.5 border border-[#1C1917]/[0.06] dark:border-white/[0.08] shadow-xs flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-sm text-[#1C1917] dark:text-[#F4F1EA] truncate">{tpl.name}</h4>
                      <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] truncate">
                        {plural(tpl.exercises.length, "exercise")} · Created by you
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        aria-label={`Delete template ${tpl.name}`}
                        className="min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadTemplate(tpl)}
                        aria-label={`Load ${tpl.name}`}
                        className="min-h-11 bg-[#191D1A] text-white rounded-full px-4 py-1 text-xs font-semibold cursor-pointer"
                      >
                        Load
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Create Your Own Split Invitation Card */}
            <div className="bg-[#FCFBF9] dark:bg-[#141916] border border-[#1C1917]/[0.08] dark:border-white/[0.08] rounded-[28px] p-8 text-center shadow-xs">
              <div className="w-12 h-12 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] text-[#2D6A4F] dark:text-[#6EE7B7] shadow-xs mx-auto flex items-center justify-center mb-3">
                <Dumbbell className="w-5 h-5 text-[#2D6A4F] dark:text-[#6EE7B7]" />
              </div>
              <h3 className="font-serif text-xl text-[#1C1917] dark:text-[#F4F1EA]">Make your own template</h3>
              <p className="text-xs text-[#57534E] dark:text-[#9CA39E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                Log or load a workout, then save its exercises as a template you can load again.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateTemplate(true)}
                className="bg-[#191D1A] dark:bg-[#1E4D38] hover:bg-[#2D6A4F] dark:hover:bg-[#27664B] text-white rounded-full px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer border border-transparent dark:border-[#34D399]/30"
              >
                + Save workout as template
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 3: HISTORY VIEW (image_7938a1.png) ── */}
      {view === "history" && (
        <div role="tabpanel" id="train-panel-history" aria-labelledby="train-tab-history" className="space-y-4 animate-fade-in">
          {loadErrors.sessions ? (
            <LoadErrorCard
              message="Couldn't load your workouts. Check your connection."
              onRetry={() => setReloadKey((k) => k + 1)}
            />
          ) : (
          <>
          {/* 1. All-time summary banner */}
          <div className="bg-[#191D1A] text-[#FCFBF9] rounded-[26px] p-4 shadow-lg mb-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-stone-400">
                ALL TIME
              </span>
            </div>
            <div className="bg-white/[0.06] rounded-2xl p-3 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                  SESSIONS
                </div>
                <div className="text-sm sm:text-base font-bold text-white mt-0.5">
                  {plural(historyArchiveMetrics.totalSessionsCount, "workout")}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                  TOTAL VOLUME
                </div>
                <div className="text-sm sm:text-base font-bold text-white mt-0.5">
                  {historyArchiveMetrics.formattedTotalVolume}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                  AVG BURN
                </div>
                <div className="text-sm sm:text-base font-bold text-[#B8432F] mt-0.5">
                  {historyArchiveMetrics.avgCaloriesBurned > 0 ? `≈ ${historyArchiveMetrics.avgCaloriesBurned}` : "—"}{" "}
                  <span className="font-serif italic font-normal text-xs text-stone-300">kcal</span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Interactive Muscle Category Filter Strip */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1 mb-4">
            {(["All Sessions", "Upper Body", "Lower Body", "Push / Pull", "Cardio"] as const).map(
              (filter) => {
                const isSelected = historyFilter === filter;
                return (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setHistoryFilter(filter)}
                    aria-pressed={isSelected}
                    className={cn(
                      "min-h-11 rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer",
                      isSelected
                        ? "bg-[#2D6A4F] text-white shadow-2xs"
                        : "bg-[#EFECE4] text-[#57534E] hover:text-[#1C1917]"
                    )}
                  >
                    {filter}
                  </button>
                );
              }
            )}
          </div>

          {/* 3. Chronological Session Log Cards */}
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
              SESSION LOG ({filteredHistory.length})
            </span>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="bg-[#FCFBF9] rounded-[26px] p-8 text-center border border-[#1C1917]/[0.06] shadow-xs">
              <Dumbbell className="w-8 h-8 text-[#6B645A] mx-auto mb-2 opacity-60" />
              <p className="font-serif text-lg text-[#1C1917]">
                {pastSessions.length === 0 ? "No workouts yet" : "No workouts match this filter"}
              </p>
              <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                {pastSessions.length === 0
                  ? "Workouts you finish will show up here."
                  : "Choose “All Sessions” to see every workout."}
              </p>
              <button
                type="button"
                onClick={() => setView("log")}
                className="min-h-11 bg-[#191D1A] text-white rounded-full px-4 py-2 text-xs font-semibold"
              >
                Log Workout
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredHistory.map((s) => {
                const meta = inferWorkoutSplitMeta(s);
                const isExpanded = Boolean(expandedHistoryIds[s.id]);
                const cals = extractOrComputeWorkoutCalories(s as any, bwKg);
                const totalSetsCount = s.exercises.reduce((a, e) => a + e.sets.length, 0);
                const formattedDateStr =
                  s.date === todayString()
                    ? `Today · ${formatDate(s.date)}`
                    : formatDate(s.date);

                // Top sets summary
                const topSetsSummary = s.exercises
                  .slice(0, 3)
                  .map((ex) => {
                    const topSet = ex.sets.reduce((max, set) => (set.weight || 0) > (max.weight || 0) ? set : max, ex.sets[0]);
                    return `${ex.name} (${topSet ? `${topSet.weight || 0}kg × ${topSet.reps || 0}` : "—"})`;
                  })
                  .join(" · ");

                return (
                  <div
                    key={s.id}
                    className="bg-[#FCFBF9] rounded-[26px] p-4 border border-[#1C1917]/[0.06] shadow-xs transition-all"
                  >
                    {/* Header Row */}
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={`history-details-${s.id}`}
                      className="w-full text-left flex items-start justify-between gap-3 cursor-pointer min-h-11"
                      onClick={() =>
                        setExpandedHistoryIds((prev) => ({
                          ...prev,
                          [s.id]: !prev[s.id],
                        }))
                      }
                    >
                      <span className="flex items-start gap-3 min-w-0 flex-1">
                        <span className="w-10 h-10 rounded-full bg-[#D1FAE5] text-[#1B4332] flex items-center justify-center shrink-0" aria-hidden="true">
                          {meta.category === "Cardio" ? (
                            <Footprints className="w-5 h-5 text-[#2D6A4F]" />
                          ) : (
                            <Dumbbell className="w-5 h-5 text-[#2D6A4F]" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 block">
                          <span className="block font-serif font-bold text-lg text-[#1C1917] leading-snug">
                            {meta.title}
                          </span>
                          <span className="block text-xs text-[#57534E] truncate">{meta.subtitle}</span>
                        </span>
                      </span>

                      <span className="bg-[#EFECE4] text-[#1C1917] rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1">
                        {formattedDateStr}
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    {/* Telemetry Pills Row */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-3">
                      <span className="bg-[#EFECE4] text-[#1C1917] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                        {meta.category}
                      </span>
                      {s.exercises.length > 0 && (
                        <span className="bg-[#D1FAE5] text-[#1B4332] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                          {plural(s.exercises.length, "exercise")} · {plural(totalSetsCount, "set")}
                        </span>
                      )}
                      {(s.cardioLogs ?? []).length > 0 && (
                        <span className="bg-[#EFECE4] text-[#1C1917] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                          {plural(s.cardioLogs!.length, "cardio activity", "cardio activities")}
                        </span>
                      )}
                      {s.durationMinutes > 0 && (
                        <span className="bg-[#EFECE4] text-[#1C1917] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                          {s.durationMinutes} min{(s as any).durationIsDefault ? " (default)" : ""}
                        </span>
                      )}
                      {cals > 0 && (
                        <span className="bg-[#FADCD5]/80 text-[#B8432F] rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap shrink-0">
                          ≈ {cals} kcal
                        </span>
                      )}
                    </div>

                    {/* Exercise Summary Box */}
                    {topSetsSummary && (
                      <div className="bg-[#F6F3EC] rounded-2xl p-3 mt-3 text-xs text-[#1C1917] leading-relaxed">
                        <p className="text-stone-700">{topSetsSummary}</p>
                        {s.summary && (
                          <div className="text-xs font-medium text-[#2D6A4F] mt-1.5 flex items-center gap-1.5">
                            <Sparkles className="w-3 h-3 text-[#2D6A4F] shrink-0" />
                            <span className="truncate">
                              {s.summary.replace(/\*\*/g, "").slice(0, 90)}...
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Expand Details Drawer */}
                    {isExpanded && (
                      <div id={`history-details-${s.id}`} className="mt-3 pt-3 border-t border-[#1C1917]/[0.06] space-y-2 animate-slide-down">
                        {s.exercises.map((ex) => (
                          <div key={ex.id} className="text-xs">
                            <span className="font-semibold text-[#1C1917]">{ex.name}:</span>{" "}
                            <span className="text-[#6B645A]">
                              {ex.sets
                                .map((st) => (st.unit === "bodyweight" ? `BW × ${st.reps}` : `${st.weight || 0}kg × ${st.reps}`))
                                .join(", ")}
                            </span>
                          </div>
                        ))}
                        {s.exercises.length > 0 && (
                          <div className="pt-2 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRepeatSession(s, meta.title)}
                              className="min-h-11 bg-[#191D1A] text-white rounded-full px-4 py-1 text-xs font-semibold cursor-pointer"
                            >
                              Do this workout again →
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          </>
          )}
        </div>
      )}

      {/* ── CARDIO MODAL (Always available across views) ── */}
      {showAddCardio && (
        <AddCardioModal
          bodyWeightKg={bwKg}
          usingFallbackWeight={usingFallbackWeight}
          onAdd={addCardioLog}
          onClose={() => setShowAddCardio(false)}
        />
      )}

      {/* ── BODY WEIGHT MODAL ── */}
      {showBodyWeightModal && (
        <Sheet
          title="Log body weight"
          onClose={() => setShowBodyWeightModal(false)}
          size="sm"
          bodyClassName="space-y-4"
          footer={(
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowBodyWeightModal(false)}
                className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-2.5 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleLogBodyWeight}
                disabled={parsedNewBodyWeight == null || savingBodyWeight}
                className="flex-1 min-h-11 bg-[#191D1A] text-white rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:bg-[#D6D1C7] disabled:text-[#6B645A] disabled:cursor-not-allowed"
              >
                {savingBodyWeight ? "Saving..." : "Save weight"}
              </button>
            </div>
          )}
        >
          <div>
            <label
              htmlFor="train-body-weight"
              className="text-xs font-bold text-[#6B645A] uppercase tracking-wider block mb-1.5"
            >
              Body weight (kg)
            </label>
            <input
              id="train-body-weight"
              data-autofocus
              type="number"
              inputMode="decimal"
              step="0.1"
              min={BODY_WEIGHT_MIN_KG}
              max={BODY_WEIGHT_MAX_KG}
              placeholder={bodyWeightEntries[0] ? String(bodyWeightEntries[0].weightKg) : "e.g. 70"}
              value={newBodyWeight}
              onChange={(e) => setNewBodyWeight(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogBodyWeight()}
              aria-invalid={newBodyWeight !== "" && parsedNewBodyWeight == null}
              aria-describedby="train-body-weight-hint"
              className="w-full bg-[#F6F3EC] border border-[#1C1917]/[0.08] rounded-2xl py-3 px-4 text-center text-xl font-bold text-[#1C1917] outline-none focus:border-[#2D6A4F]"
            />
            <p
              id="train-body-weight-hint"
              className={cn(
                "text-xs mt-1.5",
                newBodyWeight !== "" && parsedNewBodyWeight == null ? "text-[#B8432F] font-semibold" : "text-[#6B645A]"
              )}
            >
              Enter a weight between {BODY_WEIGHT_MIN_KG} and {BODY_WEIGHT_MAX_KG} kg.
            </p>
          </div>

          {loadErrors.bodyWeight && (
            <p className="text-xs text-[#B8432F] font-semibold">
              Couldn&apos;t load your past entries. You can still save a new one.
            </p>
          )}

          {bodyWeightEntries.slice(0, 3).length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-[#6B645A]">
                Recent entries
              </span>
              {bodyWeightEntries.slice(0, 3).map((e) => (
                <div
                  key={e.id}
                  className="flex justify-between items-center text-xs px-3 py-2 rounded-xl bg-[#F6F3EC]"
                >
                  <span className="text-[#57534E]">{formatDate(e.date)}</span>
                  <span className="font-bold text-[#1C1917]">{e.weightKg} kg</span>
                </div>
              ))}
            </div>
          )}
        </Sheet>
      )}

      {/* ── SAVE AS TEMPLATE MODAL ── */}
      {showCreateTemplate && (
        <Sheet
          title="Save as template"
          onClose={() => setShowCreateTemplate(false)}
          size="sm"
          bodyClassName="space-y-4"
          footer={(
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCreateTemplate(false)}
                className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-2.5 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              {exercises.length > 0 ? (
                <button
                  type="button"
                  onClick={handleBuildNewTemplate}
                  disabled={!templateName.trim() || savingTemplate}
                  className="flex-1 min-h-11 bg-[#191D1A] text-white rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:bg-[#D6D1C7] disabled:text-[#6B645A] disabled:cursor-not-allowed"
                >
                  {savingTemplate ? "Saving..." : "Save template"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateTemplate(false);
                    setView("log");
                  }}
                  className="flex-1 min-h-11 bg-[#191D1A] text-white rounded-full py-2.5 text-xs font-semibold cursor-pointer"
                >
                  Go to Log Workout
                </button>
              )}
            </div>
          )}
        >
          {exercises.length > 0 ? (
            <>
              <div>
                <label
                  htmlFor="train-template-name"
                  className="text-xs font-bold text-[#6B645A] uppercase tracking-wider block mb-1.5"
                >
                  Template name
                </label>
                <input
                  id="train-template-name"
                  data-autofocus
                  type="text"
                  maxLength={60}
                  enterKeyHint="done"
                  placeholder="e.g. My Push Day Heavy"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleBuildNewTemplate()}
                  className="w-full bg-[#F6F3EC] border border-[#1C1917]/[0.08] rounded-2xl py-3 px-4 text-sm font-semibold text-[#1C1917] outline-none focus:border-[#2D6A4F]"
                />
              </div>
              <p className="text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
                Saves the {plural(exercises.length, "exercise")} in your current workout to your templates.
              </p>
            </>
          ) : (
            <p className="text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
              Your workout has no exercises yet. Load or add exercises in Log Workout first, then save them as a template.
            </p>
          )}
        </Sheet>
      )}

      {/* ── FINISH CONFIRM: some sets have reps but aren't ticked ── */}
      {finishConfirm && (
        <Sheet
          title="Some sets aren't ticked"
          description={untickedMessage(finishConfirm)}
          onClose={() => setFinishConfirm(null)}
          size="sm"
          bodyClassName="space-y-3"
          footer={(
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-autofocus
                onClick={() => void saveWorkout("all-with-reps")}
                disabled={saving}
                className="w-full min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:bg-[#D6D1C7] disabled:text-[#6B645A] disabled:cursor-not-allowed"
              >
                Save all sets with reps
              </button>
              {(finishConfirm.ticked > 0 || cardioLogs.length > 0) && (
                <button
                  type="button"
                  onClick={() => void saveWorkout("ticked")}
                  disabled={saving}
                  className="w-full min-h-11 bg-[#191D1A] text-white rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:bg-[#D6D1C7] disabled:text-[#6B645A] disabled:cursor-not-allowed"
                >
                  Save only ticked{finishConfirm.ticked > 0 ? ` (${plural(finishConfirm.ticked, "set")})` : ""}
                </button>
              )}
              <button
                type="button"
                onClick={() => setFinishConfirm(null)}
                className="w-full min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-2.5 text-xs font-semibold cursor-pointer"
              >
                Keep editing
              </button>
            </div>
          )}
        >
          <p className="text-xs text-[#57534E] leading-relaxed">
            You ticked {finishConfirm.ticked} of {plural(finishConfirm.total, "set")}. Sets with reps typed in can be
            saved too, or you can save only the ones you ticked.
          </p>
        </Sheet>
      )}

      {/* ── REPLACE CONFIRM: loading over exercises already in the logger ── */}
      {pendingLoad && (
        <Sheet
          title={`Load ${pendingLoad.name}?`}
          description={`This replaces the ${plural(exercises.length, "exercise")} in your current workout.`}
          onClose={() => setPendingLoad(null)}
          size="sm"
          footer={(
            <div className="flex gap-2">
              <button
                type="button"
                data-autofocus
                onClick={() => setPendingLoad(null)}
                className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-2.5 text-xs font-semibold cursor-pointer"
              >
                Keep my workout
              </button>
              <button
                type="button"
                onClick={() => {
                  const apply = pendingLoad.apply;
                  setPendingLoad(null);
                  apply();
                }}
                className="flex-1 min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-2.5 text-xs font-semibold cursor-pointer"
              >
                Replace
              </button>
            </div>
          )}
        >
          <p className="text-xs text-[#57534E] leading-relaxed">
            Sets you&apos;ve typed or ticked in the current workout will be removed. Saved workouts are not changed.
          </p>
        </Sheet>
      )}

      {/* ── VOICE LOG MODAL ── */}
      {showVoice && (
        <VoiceLogModal onAdd={addVoiceExercises} onClose={() => setShowVoice(false)} />
      )}
    </div>
  );
}

// ── SMALL SHARED PIECES ─────────────────────────────────────────────────────────
function LoadErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="bg-[#FCFBF9] rounded-[26px] p-6 text-center border border-[#C94A38]/25 shadow-xs mb-4"
    >
      <p className="text-sm font-semibold text-[#1C1917]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 min-h-11 bg-[#191D1A] text-white rounded-full px-5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
      </button>
    </div>
  );
}

/** Shown wherever a calorie estimate uses the 70 kg fallback body weight. */
function FallbackWeightNote({ onAdd }: { onAdd: () => void }) {
  return (
    <p className="text-xs text-[#6B645A] mt-2">
      Calories assume {FALLBACK_BODY_WEIGHT_KG} kg —{" "}
      <button
        type="button"
        onClick={onAdd}
        className="min-h-11 font-semibold text-[#2D6A4F] underline underline-offset-2 cursor-pointer"
      >
        add your weight
      </button>
    </p>
  );
}

// ── ADD CARDIO MODAL COMPONENT ──────────────────────────────────────────────────
function AddCardioModal({
  bodyWeightKg,
  usingFallbackWeight,
  onAdd,
  onClose,
}: {
  bodyWeightKg: number;
  usingFallbackWeight: boolean;
  onAdd: (log: Omit<CardioLog, "id">) => void | Promise<void>;
  onClose: () => void;
}) {
  const [activity, setActivity] = useState<CardioActivity>("walking");
  const [duration, setDuration] = useState("20");
  const [distance, setDistance] = useState("");
  const [adding, setAdding] = useState(false);
  const addingRef = useRef(false);

  const meta = CARDIO_META[activity];
  const durationNum = parseFloat(duration) || 0;
  const durationValid = durationNum > 0 && durationNum <= CARDIO_DURATION_MAX;
  const estCals = durationValid ? calcCardioCals(activity, durationNum, bodyWeightKg) : 0;

  const handleAdd = async () => {
    if (!durationValid || addingRef.current) return;
    const log: Omit<CardioLog, "id"> = {
      activity,
      durationMinutes: Math.round(durationNum),
      caloriesBurned: estCals,
    };
    const parsedDist = parseFloat(distance);
    if (!Number.isNaN(parsedDist) && parsedDist > 0) {
      log.distanceKm = parsedDist;
    }
    addingRef.current = true;
    setAdding(true);
    try {
      await onAdd(log);
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  };

  return (
    <Sheet
      title="Add cardio"
      onClose={onClose}
      size="sm"
      bodyClassName="space-y-4"
      footer={(
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-2.5 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!durationValid || adding}
            className="flex-1 min-h-11 bg-[#2D6A4F] text-white rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:bg-[#D6D1C7] disabled:text-[#6B645A] disabled:cursor-not-allowed"
          >
            {adding ? "Saving..." : "Add cardio"}
          </button>
        </div>
      )}
    >
      {/* Activity picker */}
      <div className="mb-4">
        <span id="cardio-activity-label" className="text-xs font-bold text-[#6B645A] uppercase tracking-wider block mb-2">
          ACTIVITY
        </span>
        <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="cardio-activity-label">
          {(Object.keys(CARDIO_META) as CardioActivity[]).map((act) => {
            const m = CARDIO_META[act];
            const Icon = m.icon;
            const isSelected = activity === act;
            return (
              <button
                key={act}
                type="button"
                onClick={() => setActivity(act)}
                aria-pressed={isSelected}
                className={cn(
                  "min-h-11 flex items-center gap-2 p-2.5 rounded-2xl text-xs font-semibold border transition-all cursor-pointer text-left",
                  isSelected
                    ? "bg-[#2D6A4F] text-white border-[#2D6A4F]"
                    : "bg-[#F6F3EC] text-[#1C1917] border-transparent hover:border-[#1C1917]/10"
                )}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Duration + Distance */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label htmlFor="cardio-duration" className="text-xs font-bold text-[#6B645A] uppercase tracking-wider block mb-1">
            DURATION (MIN)
          </label>
          <input
            id="cardio-duration"
            type="number"
            inputMode="numeric"
            min={1}
            max={CARDIO_DURATION_MAX}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            aria-invalid={duration !== "" && !durationValid}
            className="w-full min-h-11 bg-[#F6F3EC] border border-[#1C1917]/[0.08] rounded-xl py-2 px-3 text-sm font-bold text-[#1C1917] outline-none"
          />
        </div>
        <div>
          <label htmlFor="cardio-distance" className="text-xs font-bold text-[#6B645A] uppercase tracking-wider block mb-1">
            DISTANCE ({meta.unit})
          </label>
          <input
            id="cardio-distance"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={0}
            placeholder="optional"
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
            className="w-full min-h-11 bg-[#F6F3EC] border border-[#1C1917]/[0.08] rounded-xl py-2 px-3 text-sm font-bold text-[#1C1917] outline-none"
          />
        </div>
      </div>
      {duration !== "" && !durationValid && (
        <p className="text-xs font-semibold text-[#B8432F] -mt-2 mb-3">
          Enter between 1 and {CARDIO_DURATION_MAX} minutes.
        </p>
      )}

      {/* Burn preview */}
      {estCals > 0 && (
        <div className="bg-[#FADCD5]/70 border border-[#E05A47]/20 rounded-2xl p-2.5 mb-1 text-xs font-bold text-[#B8432F]">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#B8432F]" aria-hidden="true" />
            <span>≈ {estCals} kcal (estimated)</span>
          </div>
          {usingFallbackWeight && (
            <p className="font-medium text-[#6B645A] mt-1">
              Assumes {FALLBACK_BODY_WEIGHT_KG} kg — add your weight for a closer estimate.
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}
