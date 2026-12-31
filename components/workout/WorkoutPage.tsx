"use client";

import { compareWithLastTime, trendPercent, type ExerciseProgress } from "@/lib/workouts/progress";
import { useState, useEffect, useMemo, useRef } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFirebaseAuth } from "@/components/FirebaseAuthProvider";
import {
  Plus,
  Dumbbell,
  Trash2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Sparkles,
  Scale,
  Clock,
  Save,
  Loader2,
  Flame,
  Activity,
  PersonStanding,
  Bike,
  Mountain,
  Waves,
  Footprints,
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
  SlidersHorizontal,
} from "lucide-react";
import { cn, generateId, todayString, formatDate, localDateString } from "@/lib/utils";
import { OPEN_WORKOUT_LOGGER_EVENT } from "@/lib/workouts/openLogger";
import {
  saveWorkoutSession,
  getWorkoutSessions,
  updateWorkoutSession,
  deleteWorkoutSession,
  getBodyWeightEntries,
  logBodyWeight,
  getWorkoutTemplates,
  saveWorkoutTemplate,
  deleteWorkoutTemplate,
  getUserProfile,
} from "@/lib/firestore";
import { saved } from "@/lib/firestore";
import { invalidateReads, noteChange, readSettled, refreshSavedSoon } from "@/lib/readCache";
import { WORKOUT_PRESETS } from "@/lib/workoutPresets";
import { TrainPageSkeleton } from "@/components/ui/PageSkeletons";
import { isCustomTemplate, isOnboardingTemplate, partitionWorkoutTemplates } from "@/lib/workouts/classification";
import {
  normalizeTemplateToExercises,
  normalizeExercisesToTemplateExercises,
} from "@/lib/workouts/normalization";
import { parseWorkoutDraft, workoutDraftKey, hasDraftContent, type WorkoutDraft } from "@/lib/workouts/draft";
import { buildLastSetsByExercise, exerciseKey } from "@/lib/workouts/history";
import { formatSet, hasWork, isTimedExercise, toSavedExercises, topSetOf, workSignature } from "@/lib/workouts/sets";
import { adaptWorkout, nextPlanWorkout, workoutAdvisor } from "@/lib/workouts/adaptWorkout";
import { startingWeight } from "@/lib/workouts/planBuilder";
import { workoutPhoto } from "@/lib/workouts/workoutPhoto";
import { reviewPreview } from "@/lib/workouts/review";
import {
  inferWorkoutSplitMeta,
  extractOrComputeWorkoutCalories,
  parseCoachReport,
} from "@/lib/workouts/workoutMeta";
import {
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
  BODY_WEIGHT_MIN_KG,
  BODY_WEIGHT_MAX_KG,
  type FinishMode,
  type SetCounts,
} from "@/lib/workouts/logging";
import { plural } from "@/lib/plural";
import { haptic } from "@/lib/ui/haptics";
import { runUndoable, flushUndoables } from "@/lib/undoableAction";
import { setWorkoutContext, getWorkoutContext } from "@/lib/orbitContext";
import { useToast } from "@/components/ui/Toast";
import Sheet from "@/components/ui/Sheet";
import ExerciseCard from "@/components/workout/ExerciseCard";
import WorkoutBar, { type Rest } from "@/components/workout/WorkoutBar";
import FinishMoment from "@/components/workout/FinishMoment";
import PhoneTrain from "@/components/workout/train/PhoneTrain";
import LiveWorkout from "@/components/workout/train/LiveWorkout";
import { lastWorkout, musclesText, shortWorkout, workoutMinutes } from "@/lib/workouts/trainHome";
import { phoneScreenFor, type PhoneMode } from "@/lib/workouts/phoneScreen";
import { weekSteps } from "@/lib/workouts/week";
import { usePhone } from "@/lib/usePhone";
import TemplateCard from "@/components/workout/TemplateCard";
import { finishSummary, type FinishSummary } from "@/lib/workouts/finish";
import { editedWorkout, newestFirst, starterChoices } from "@/lib/workouts/savedWorkouts";
import AddExerciseSheet from "@/components/workout/AddExerciseSheet";
import PlanSheet, { type PlanChoices, type PlanSaved } from "@/components/workout/PlanSheet";
import { OrbitTipPopup } from "@/components/workout/OrbitHint";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { activeSet, workoutProgress } from "@/lib/workouts/activeWorkout";
import { buildExercise, mainMuscle, renameExercise } from "@/lib/workouts/exerciseSearch";
import { normalizeExerciseName } from "@/lib/workouts/exerciseGuides";
import { closeRestSound, readyRestSound } from "@/lib/workouts/restAlert";
import { DEFAULT_REST_SECONDS, REST_CHOICES, finishedMinutes, parseRestSeconds, startAfterFirstTick } from "@/lib/workouts/timers";
import SessionReview from "@/components/workout/SessionReview";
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
  UserProfileDocument,
} from "@/types";
import { cardioDetail } from "@/lib/workouts/cardio";
import { cardClass } from "@/components/ui/Card";
import { buttonClass } from "@/components/ui/Button";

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

/** The rest length the user picked, kept on this device. */
const REST_KEY = "satat:rest-seconds";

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
  const { firebaseUser, isReady, knownUid } = useFirebaseAuth();
  const userId = firebaseUser?.uid ?? knownUid ?? (session?.user as any)?.id ?? session?.user?.email ?? "";
  const { toast } = useToast();

  const [view, setView] = useState<"log" | "templates" | "history">("log");
  // Quick Track's "Log a workout" while Train is already open (on History or Templates).
  useEffect(() => {
    const open = () => { setView("log"); pageRef.current?.closest(".app-shell-content")?.scrollTo({ top: 0, behavior: "smooth" }); };
    window.addEventListener(OPEN_WORKOUT_LOGGER_EVENT, open);
    return () => window.removeEventListener(OPEN_WORKOUT_LOGGER_EVENT, open);
  }, []);
  // Opens with what this device already has; the load below replaces it. Not when a
  // workout is in progress today: the logger must start from the server's copy of that.
  const [opening] = useState(() => {
    const sessions = userId ? saved.workouts(userId) : undefined;
    const templates = userId ? saved.workoutTemplates(userId) : undefined;
    if (!sessions || !templates) return null;
    if (sessions.some((s) => s.date === todayString() && s.status !== "completed")) return null;
    return {
      sessions, templates,
      bodyWeight: saved.bodyWeight(userId) ?? [],
      routine: saved.profile(userId)?.workoutPlanAssignment ?? null,
    };
  });
  const [pastSessions, setPastSessions] = useState<WorkoutSession[]>(opening?.sessions ?? []);
  const [loading, setLoading] = useState(!opening);
  const [bodyWeightEntries, setBodyWeightEntries] = useState<BodyWeightEntry[]>(opening?.bodyWeight ?? []);
  const bodyWeightEntriesRef = useRef<BodyWeightEntry[]>(bodyWeightEntries);

  useEffect(() => {
    bodyWeightEntriesRef.current = bodyWeightEntries;
  }, [bodyWeightEntries]);

  // Templates & Routine
  const [userTemplates, setUserTemplates] = useState<WorkoutTemplate[]>(opening?.templates ?? []);
  const [assignedRoutine, setAssignedRoutine] = useState<{
    planName: string;
    templateIds: string[];
    daysPerWeek: number;
  } | null>(opening?.routine ?? null);
  // Age, goal and so on: what the plan and the first weights are based on.
  const [baseline, setBaseline] = useState<Partial<UserProfileDocument["baseline"]>>(() => (userId ? saved.profile(userId)?.baseline : null) ?? {});
  const [showPlan, setShowPlan] = useState(false);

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
    if (!next) return;
    setDateRaw(next);
    // A workout logged for another day was not timed.
    if (next !== todayString()) resetClock();
  };
  // Workout clock and rest timer. Both are kept as clock times, so they stay right
  // while the phone is locked or the app is closed.
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [lastTickAt, setLastTickAt] = useState<number | null>(null);
  const [rest, setRest] = useState<Rest | null>(null);
  const [restSeconds, setRestSeconds] = useState(DEFAULT_REST_SECONDS);
  const resetClock = () => {
    setStartedAt(null);
    setLastTickAt(null);
    setRest(null);
  };
  const [lastUsedExerciseId, setLastUsedExerciseId] = useState<string | null>(null);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  // Date, duration, rest length and the other workouts fold away once a workout is open.
  const [showDetails, setShowDetails] = useState(false);
  // Phones: the Train home, the workout one exercise at a time, the full list, or how today went.
  const isPhone = usePhone();
  const [phoneMode, setPhoneMode] = useState<PhoneMode>("home");
  const [short, setShort] = useState(false);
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

  // History filter
  const [historyFilter, setHistoryFilter] = useState<
    "All" | "Upper Body" | "Lower Body" | "Push / Pull" | "Cardio"
  >("All");
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  // The workout to bring into view when History opens.
  const [shownSessionId, setShownSessionId] = useState<string | null>(null);
  // The exercise whose name is being edited.
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // The screen shown once, right after today's workout is saved.
  const [finished, setFinished] = useState<FinishSummary | null>(null);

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
  const [draftChecked, setDraftChecked] = useState(false);
  useEffect(() => {
    if (loading || !userId || draftHydrated.current) return;
    draftHydrated.current = true;
    setDraftChecked(true);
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
      setStartedAt(draft.startedAt ?? null);
      setLastTickAt(draft.lastTickAt ?? null);
      if (draft.restEndsAt) {
        const left = Math.ceil((draft.restEndsAt - Date.now()) / 1000);
        setRest({ endsAt: draft.restEndsAt, total: Math.max(DEFAULT_REST_SECONDS, left), setId: null });
      }
      setView("log");
      setPhoneMode("live");
      // On a phone it opens where it was left, so there is nothing to announce.
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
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

    readSettled(["workouts"], () => getWorkoutSessions(userId))
      .then((sessions) => {
        if (isCancelled) return;
        setLoadErrors((prev) => ({ ...prev, sessions: false }));
        setPastSessions(newestFirst(sessions));
        const todaySess = sessions.find((s) => s.date === todayString());
        // A retry must not replace sets the user has typed meanwhile.
        if (todaySess && canApplyRefreshToLogger({ hasUnsavedWork: hasUnsavedWorkRef.current })) {
          const rawList = (todaySess.exercises && todaySess.exercises.length > 0)
            ? todaySess.exercises
            : ((todaySess as any).movements || []);
          const cardioInProgress = todaySess.status === "in-progress" && !!todaySess.cardioLogs?.length;
          if ((rawList.length > 0 || cardioInProgress) && todaySess.status !== "completed") {
            setExercises(normalizeSessionExercises(rawList));
            setCardioLogs(todaySess.cardioLogs ?? []);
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

    readSettled(["workoutTemplates"], () => getWorkoutTemplates(userId))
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
        if (isCancelled) return;
        if (profile?.workoutPlanAssignment) setAssignedRoutine(profile.workoutPlanAssignment);
        if (profile?.baseline) setBaseline(profile.baseline);
      })
      .catch((err) => {
        if (!isCancelled) console.error("Error loading profile:", err);
      });

    readSettled(["bodyweight"], () => getBodyWeightEntries(userId))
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
              const cardioInProgress = todaySess.status === "in-progress" && !!todaySess.cardioLogs?.length;
              if (rawList.length > 0 || cardioInProgress) {
                setExercises(normalizeSessionExercises(rawList));
                if (todaySess.status !== "completed") {
                  setCardioLogs(todaySess.cardioLogs ?? []);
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

  const pageRef = useRef<HTMLDivElement>(null);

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
  // A saved workout opened from History. Leaving it goes back there.
  const editingPast = Boolean(editingSessionId) && editingSessionId !== todaySession?.id;
  const phoneScreen = phoneScreenFor(phoneMode, { showingTodaySummary, hasAnything: exercises.length + cardioLogs.length > 0, canLive: exercises.length > 0 && !editingSessionId && (date === todayString() || startedAt !== null) });
  // What the user really lifted last time, per exercise: on days before the one being logged.
  const lastSetsByExercise = useMemo(() => buildLastSetsByExercise(pastSessions, date), [pastSessions, date]);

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
        startedAt,
        lastTickAt,
        restEndsAt: rest?.endsAt ?? null,
      };
      window.localStorage.setItem(key, JSON.stringify(draft));
    } catch {
      /* storage full or unavailable; the in-memory session still works */
    }
  }, [userId, exercises, cardioLogs, duration, durationSet, date, editingSessionId, activeSessionTitle, isEditingSession, todaySession, showingTodaySummary, startedAt, lastTickAt, rest]);

  // Home's "Start workout" names the workout to load: /dashboard/workout?start=<id>.
  // Never over an open workout, and not once today's is finished.
  const router = useRouter();
  const startId = useSearchParams()?.get("start") ?? null;
  useEffect(() => {
    if (!startId || loading || !draftChecked) return;
    const tpl = [...assignedTemplates, ...starterLibrary, ...customTemplates].find((t) => t.id === startId);
    const blocked = hasUnsavedWorkRef.current || showingTodaySummary;
    if (!tpl && !blocked) return; // the plan is still loading
    router.replace("/dashboard/workout", { scroll: false });
    if (tpl && !blocked) handleLoadTemplate(tpl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startId, loading, draftChecked, assignedTemplates, starterLibrary, customTemplates]);

  // Leaving the page writes any pending template deletes.
  useEffect(() => () => { flushUndoables(); closeRestSound(); }, []);

  useEffect(() => {
    try { setRestSeconds(parseRestSeconds(window.localStorage.getItem(REST_KEY))); } catch { /* storage unavailable */ }
  }, []);
  const changeRestSeconds = (seconds: number) => {
    setRestSeconds(seconds);
    if (seconds === 0) setRest(null);
    try { window.localStorage.setItem(REST_KEY, String(seconds)); } catch { /* kept for this visit only */ }
  };

  // Only a new workout for today is timed; editing a saved one or logging a past day is not.
  const live = !editingSessionId && (date === todayString() || startedAt !== null);
  // What the workouts before this one mean for it. Not when a saved workout is being edited.
  const advise = useMemo(() => (editingSessionId && editingPast ? null : workoutAdvisor(pastSessions, date)), [editingSessionId, editingPast, pastSessions, date]);
  const liftProfile = useMemo(() => ({ ...baseline, weightKg: bodyWeightEntries[0]?.weightKg ?? baseline.weightKg } as Parameters<typeof startingWeight>[1]), [baseline, bodyWeightEntries]);
  const startClock = () => {
    if (live) setStartedAt((at) => at ?? Date.now());
  };
  const restartClock = () => {
    resetClock();
    if (editingPast || date === todayString()) setStartedAt(Date.now());
  };
  /** Starting a workout while an old one is open for editing: the old one stays as it was. */
  const leavePastWorkout = () => {
    if (!editingPast) return;
    setEditingSessionId(null);
    setDateRaw(todayString());
    setCardioLogs([]);
    setDuration(DEFAULT_DURATION);
    setDurationSet(false);
  };
  const minutesSoFar = (sets?: number) =>
    live && !durationSet ? finishedMinutes({ startedAt, lastTickAt, now: Date.now(), sets }) : null;

  /** Clears the open logger and its saved draft. */
  const discardWorkout = () => {
    resetClock();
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
    // By hand from here on, starting from what the clock shows.
    const measured = minutesSoFar();
    setDuration((prev) => clampDuration((measured ?? (prev || DEFAULT_DURATION)) + delta));
    setDurationSet(true);
  };

  // The workout to do next: the one after the last plan workout finished.
  const hasAssignedPlan = assignedTemplates.length > 0;
  const starters = starterChoices(assignedTemplates, starterLibrary);
  const primarySession = useMemo(() => {
    const plan = assignedTemplates.length > 0 ? assignedTemplates : WORKOUT_PRESETS;
    const chosen = nextPlanWorkout(plan, pastSessions, todayString());
    const next = chosen?.template ?? plan[0];
    const meta = inferWorkoutSplitMeta({ name: next.name, exercises: next.exercises as any });
    return {
      id: next.id,
      name: next.name,
      muscleSummary: meta.subtitle,
      exercises: next.exercises,
      rawTemplate: next,
      why: assignedTemplates.length > 0 ? chosen?.why ?? null : null,
      photo: workoutPhoto(next).src,
    };
  }, [assignedTemplates, pastSessions]);

  // The rest of the plan, in the order it comes round.
  const otherSessions = useMemo(() => {
    const at = assignedTemplates.findIndex((t) => t.id === primarySession.id);
    return at < 0 ? [] : [...assignedTemplates.slice(at + 1), ...assignedTemplates.slice(0, at)];
  }, [assignedTemplates, primarySession.id]);

  // With no plan assigned, a starter workout is only a suggestion.
  const splitBadge = hasAssignedPlan
    ? `YOUR PLAN${assignedRoutine?.daysPerWeek ? `, ${plural(assignedRoutine.daysPerWeek, "DAY", "DAYS")} A WEEK` : ""}`
    : "SUGGESTED";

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
  // The set to do now, and every exercise the user has logged before (newest first).
  const current = activeSet(exercises, lastUsedExerciseId);
  const ownExercises = useMemo(() => {
    const names = [...pastSessions]
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      .flatMap((s) => (s.exercises ?? []).map((ex) => ex.name))
      .filter(Boolean);
    return Array.from(new Set(names));
  }, [pastSessions]);
  const totalCardioCals = cardioLogs.reduce((sum, c) => sum + (c.caloriesBurned ?? 0), 0);
  const hasAnything = exercises.length > 0 || cardioLogs.length > 0;

  // ── Strength Handlers ──
  /** Something was added from the phone's Train home: show the workout it went into. */
  const openOnPhone = () => {
    setView("log");
    if (isPhone && phoneScreen === "home") { setIsEditingSession(true); setPhoneMode("live"); }
  };
  const addExercise = (name: string) => {
    const typed = name.trim().replace(/\s+/g, " ");
    if (!typed) return;
    // The spelling used before, so last time's numbers are found.
    const known = ownExercises.find((n) => normalizeExerciseName(n) === normalizeExerciseName(typed)) ?? typed;
    const added = buildExercise(known, lastSetsByExercise.get(exerciseKey(known)), generateId);
    setExercises((prev) => [...prev, added]);
    startClock();
    setShowAddExercise(false);
    setJustAddedId(added.id);
    openOnPhone();
    if (isPhone && phoneScreen === "live") toast(`${known} added at the end`, "success");
  };

  // After a tick, or on coming back to an open workout, keep the next set in sight. A finished exercise folds first, which moves it.
  const nextSetId = current?.setId ?? null;
  const nextInSameExercise = current?.exerciseId === lastUsedExerciseId;
  useEffect(() => {
    if (!nextSetId || lastTickAt === null) return;
    const timer = setTimeout(() => {
      const row = Array.from(document.querySelectorAll<HTMLElement>('.set-row[data-active="true"]')).find((r) => r.offsetParent !== null);
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
    }, nextInSameExercise || !lastUsedExerciseId ? 200 : 1400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextSetId, lastTickAt]);

  // Bring a new exercise to the user instead of leaving it below the screen.
  useEffect(() => {
    if (!justAddedId) return;
    const show = setTimeout(() => {
      const cards = Array.from(document.querySelectorAll<HTMLElement>(`[data-exercise="${justAddedId}"]`));
      const card = cards.find((c) => c.offsetParent !== null); // the layout that is not hidden
      if (!card) return;
      card.dataset.justAdded = "true";
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      card.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    }, 120);
    const clear = setTimeout(() => setJustAddedId(null), 1800);
    return () => { clearTimeout(show); clearTimeout(clear); };
  }, [justAddedId]);

  /** Swaps in the harder version, with the same number of sets. */
  const stepUp = (ex: ExerciseLog, name: string) => {
    const next = buildExercise(name, lastSetsByExercise.get(exerciseKey(name)), generateId);
    const sets = ex.sets.map((_, i) => ({ ...(next.sets[i] ?? next.sets[next.sets.length - 1]), id: generateId(), completed: false }));
    setExercises((prev) => prev.map((x) => (x.id === ex.id ? { ...next, id: ex.id, sets } : x)));
    toast(`Changed to ${name}`, "success", { action: { label: "Undo", onClick: () => setExercises((prev) => prev.map((x) => (x.id === ex.id ? ex : x))) } });
  };

  const savePlan = (choices: PlanChoices, result: PlanSaved) => {
    setAssignedRoutine(result.assignment);
    setUserTemplates((prev) => [...result.templates, ...prev.filter((t) => !isOnboardingTemplate(t, null, userId))]);
    setBaseline((prev) => ({ ...prev, ...choices }));
    noteChange(["workoutTemplates"]);
    invalidateReads("workoutTemplates");
    refreshSavedSoon("workoutTemplates");
    getUserProfile(userId).catch(() => { /* the copy on this device is refreshed next time */ });
    setShowPlan(false);
    toast("Your plan is updated", "success");
  };

  const saveExerciseName = (typed: string) => {
    if (!renaming) return;
    const same = normalizeExerciseName(typed) === normalizeExerciseName(renaming.name);
    // Another exercise takes the spelling used before; a fix to this one is kept as typed.
    const name = same ? typed : ownExercises.find((n) => normalizeExerciseName(n) === normalizeExerciseName(typed)) ?? typed;
    setExercises((prev) => prev.map((ex) => (ex.id === renaming.id ? renameExercise(ex, name) : ex)));
    setRenaming(null);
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
    if (newOnes.length) {
      setExercises((prev) => [...prev, ...newOnes]);
      startClock();
      setJustAddedId(newOnes[0].id);
    }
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
    if (isPhone && phoneScreen === "home") { setIsEditingSession(true); setPhoneMode("list"); }
    const n = newOnes.length + newCardio.length;
    if (n) toast(`Added ${plural(n, "exercise")} from voice`, "success");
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
    const ex = exercises.find((e) => e.id === exId);
    const index = ex ? ex.sets.findIndex((s) => s.id === setId) : -1;
    if (!ex || index < 0) return;
    const removed = ex.sets[index];
    const change = (edit: (sets: SetLog[]) => SetLog[]) =>
      setExercises((prev) => prev.map((e) => (e.id === exId ? { ...e, sets: edit(e.sets) } : e)));
    change((sets) => sets.filter((s) => s.id !== setId));
    haptic("warning");
    // Nothing is written until Finish, so commit is a no-op; Undo puts it back.
    const handle = runUndoable({
      delayMs: 5000,
      commit: () => Promise.resolve(),
      restore: () =>
        change((sets) => {
          if (sets.some((s) => s.id === setId)) return sets;
          const next = [...sets];
          next.splice(Math.min(index, next.length), 0, removed);
          return next;
        }),
    });
    toast(`Removed set ${index + 1} of ${ex.name}`, "info", {
      action: { label: "Undo", onClick: () => handle.undo() },
      durationMs: 5000,
    });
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

  /** Ticking a set moves on to the next one and starts the rest before it. */
  const toggleSet = (ex: ExerciseLog, set: SetLog) => {
    const done = !set.completed;
    if (done && !hasWork(set)) {
      toast(`Fill in the ${isTimedExercise(ex) ? "seconds" : "reps"} first, then tick the set.`, "error");
      return;
    }
    updateSet(ex.id, set.id, { completed: done });
    setLastUsedExerciseId(ex.id);
    if (!live) return;
    if (!done) {
      if (rest?.setId === set.id) setRest(null);
      return;
    }
    const now = Date.now();
    if (lastTickAt === null) setStartedAt(startAfterFirstTick(startedAt, now));
    setLastTickAt(now);
    const moreToDo = exercises.some((e) => e.sets.some((s) => !s.completed && s.id !== set.id));
    if (!moreToDo || restSeconds === 0) {
      setRest(null);
      return;
    }
    readyRestSound();
    setRest({ endsAt: now + restSeconds * 1000, total: restSeconds, setId: set.id });
  };

  /** A bodyweight exercise done with added weight gets a kg box. */
  const addWeight = (exId: string) =>
    setExercises((prev) =>
      prev.map((ex) => (ex.id === exId ? { ...ex, sets: ex.sets.map((s) => ({ ...s, unit: "kg" as const, weight: s.weight ?? 0 })) } : ex)),
    );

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
      openOnPhone();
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
  const confirmReplace = (name: string, apply: () => void, needed = exercises.length > 0) => {
    if (needed) {
      setPendingLoad({ name, apply });
      return;
    }
    apply();
  };

  /** A workout that was just loaded opens from its first exercise. */
  const openAtTop = () => {
    setView("log");
    setPhoneMode("live");
    setShowDetails(false);
    setLastUsedExerciseId(null);
    pageRef.current?.closest(".app-shell-content")?.scrollTo({ top: 0 });
  };

  const handleLoadTemplate = (tpl: WorkoutTemplate) => {
    confirmReplace(tpl.name, () => {
      const last = editingPast ? buildLastSetsByExercise(pastSessions, todayString()) : lastSetsByExercise;
      // Plan workouts are fitted to the last few; one the user built keeps its sets.
      const fitted = advise && !isCustomTemplate(tpl, assignedRoutine, userId) ? adaptWorkout(tpl, last, advise) : { template: tpl, lastSets: last, changed: 0 };
      const loaded = normalizeTemplateToExercises(fitted.template, undefined, fitted.lastSets);
      leavePastWorkout();
      setExercises(loaded);
      setActiveSessionTitle(tpl.name);
      setIsEditingSession(true);
      openAtTop();
      if (!editingSessionId || editingPast) restartClock();
      // A phone opens the workout itself, with the reasons on it.
      if (!isPhone) toast(fitted.changed ? `${tpl.name} is ready, adjusted to your last workouts` : `${tpl.name} is ready`, "success");
    });
  };

  /**
   * Repeats a past session as a NEW workout for the selected date: fresh ids,
   * nothing ticked, and not linked to the old record, so saving never
   * overwrites another day.
   */
  const handleRepeatSession = (s: WorkoutSession, title: string) => {
    confirmReplace(title, () => {
      leavePastWorkout();
      setExercises(cloneExercisesAsDraft(s.exercises));
      setCardioLogs([]);
      setActiveSessionTitle(title);
      setEditingSessionId(null);
      setIsEditingSession(true);
      setSummaryResult("");
      setCaloriesBurned(null);
      openAtTop();
      restartClock();
      if (!isPhone) toast(`${title} is ready as a new workout`, "success");
    }, hasAnything);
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

  // Deletes the saved workout being edited. It disappears at once; Undo within 5 seconds keeps it.
  const handleDeleteSession = () => {
    if (!editingSessionId) return;
    const fromHistory = editingPast;
    deleteSession(editingSessionId);
    if (fromHistory) setView("history");
  };
  const deleteSession = (id: string) => {
    const index = pastSessions.findIndex((s) => s.id === id);
    if (index < 0) return;
    const removed = pastSessions[index];
    setPastSessions((prev) => prev.filter((s) => s.id !== id));
    if (editingSessionId === id) {
      discardWorkout();
      setPhoneMode("home");
    }
    const handle = runUndoable({
      delayMs: 5000,
      commit: () => deleteWorkoutSession(id),
      restore: () =>
        setPastSessions((prev) => {
          if (prev.some((s) => s.id === id)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, removed);
          return next;
        }),
      onFailed: (err) => {
        console.error("Failed to delete workout:", err);
        toast("Couldn't delete the workout. Please try again.", "error");
      },
    });
    toast("Workout deleted", "info", {
      action: { label: "Undo", onClick: () => handle.undo() },
      durationMs: 5000,
    });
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
      toast("Fill in at least one set and tick it before finishing.", "error");
      return;
    }
    void saveWorkout("ticked");
  };

  const saveWorkout = async (mode: FinishMode) => {
    if (saving || savingRef.current) return;
    const validExercises = selectSetsToSave(exercises, mode);
    if (validExercises.length === 0 && cardioLogs.length === 0) {
      toast("Tick at least one set you did before finishing.", "error");
      return;
    }
    setFinishConfirm(null);

    savingRef.current = true;
    setSaving(true);
    try {
      const measured = minutesSoFar(validExercises.reduce((n, ex) => n + ex.sets.length, 0));
      const minutes = measured === null ? duration || DEFAULT_DURATION : clampDuration(measured);
      const editedId = editingSessionId;
      const editedBefore = pastSessions.find((s) => s.id === editedId) ?? null;
      // Guarantee clean Firestore document (no undefined fields) strictly from completed sets
      const sanitizedExercises = toSavedExercises(validExercises);

      const sessionCalories = extractOrComputeWorkoutCalories(
        {
          durationMinutes: minutes,
          exercises: sanitizedExercises,
          cardioLogs,
          summary: summaryResult,
          caloriesBurned: caloriesBurned || undefined,
        } as any,
        editedBefore?.bodyWeightKg ?? bwKg
      );

      const splitMeta = inferWorkoutSplitMeta({
        name: activeSessionTitle,
        exercises: sanitizedExercises,
        cardioLogs,
      });

      let session_data: any = {
        userId,
        date,
        exercises: sanitizedExercises,
        movements: sanitizedExercises.map((ex) => ({
          id: ex.id,
          name: ex.name,
          type: ex.type || "strength",
          sets: ex.sets.map((s, idx) => ({
            setNumber: idx + 1,
            reps: s.reps,
            weight: s.weight,
            unit: s.unit,
            completed: s.completed,
            ...(s.durationSeconds ? { duration: s.durationSeconds, durationSeconds: s.durationSeconds } : {}),
            ...(s.distance ? { distance: s.distance, distanceUnit: s.distanceUnit } : {}),
          })),
          completed: true,
        })),
        durationMinutes: minutes,
        durationIsDefault: !durationSet && measured === null,
        duration: minutes,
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
      let saved: WorkoutSession;
      let updatedSessions: WorkoutSession[];
      // Only the record the user opened for editing is updated; anything else
      // (templates, repeated past sessions) becomes a new session.
      const targetId = editingSessionId && pastSessions.some((s) => s.id === editingSessionId)
        ? editingSessionId
        : null;
      let needsReview = true;
      if (targetId) {
        const before = editedBefore;
        if (before) session_data = editedWorkout(before, session_data);
        if (before?.summary && workSignature(before) === workSignature(session_data)) {
          // Same work as before: the review already written still fits.
          session_data.summary = before.summary;
          needsReview = false;
        } else {
          // The numbers changed, so the old review no longer matches them.
          session_data.summary = "";
        }
        await updateWorkoutSession(targetId, session_data);
        saved = { ...session_data, id: targetId };
        updatedSessions = newestFirst(pastSessions.map((s) => (s.id === targetId ? saved : s)));
        setPastSessions(updatedSessions);
      } else {
        saved = await saveWorkoutSession(session_data);
        updatedSessions = newestFirst([saved, ...pastSessions]);
        setPastSessions(updatedSessions);
      }

      const current = getWorkoutContext();
      setWorkoutContext({
        bodyWeightKg: current?.bodyWeightKg ?? (session_data.bodyWeightKg ?? bodyWeightEntriesRef.current[0]?.weightKg),
        recentSessions: updatedSessions.slice(0, 5).map(formatSessionForOrbit),
      });

      resetClock();
      setExercises([]);
      setCardioLogs([]);
      setDuration(DEFAULT_DURATION);
      setDurationSet(false);
      setSummaryResult("");
      setCaloriesBurned(null);
      setIsEditingSession(false);
      setEditingSessionId(null);
      setActiveSessionTitle("");
      setDateRaw(todayString());
      setPhoneMode(targetId && !editingPast ? "summary" : "home");
      setShort(false);
      if (targetId ? !editingPast : saved.date === todayString()) {
        pageRef.current?.closest(".app-shell-content")?.scrollTo({ top: 0 });
      } else {
        showInHistory(saved.id);
      }
      if (!targetId && saved.date === todayString()) {
        setFinished(finishSummary({
          session: saved,
          history: updatedSessions,
          today: todayString(),
          plan: assignedTemplates,
          daysPerWeek: assignedRoutine?.daysPerWeek,
        }));
      } else {
        toast(targetId ? "Changes saved" : "Workout saved", "success");
      }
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

  /** Opens a saved workout in the logger. Saving changes that workout only. */
  const openForEditing = (s: WorkoutSession) => {
    const saved = s.exercises && s.exercises.length > 0 ? s.exercises : ((s as any).movements || []);
    setExercises(normalizeSessionExercises(saved));
    setCardioLogs(s.cardioLogs || []);
    applySessionDuration(s);
    setDateRaw(s.date);
    setActiveSessionTitle((s as any).name || (s as any).title || "");
    setSummaryResult("");
    setCaloriesBurned(null);
    setEditingSessionId(s.id);
    setIsEditingSession(true);
    resetClock();
  };
  const handleStartEditingToday = () => {
    if (!todaySession) return;
    openForEditing(todaySession);
    setPhoneMode("list");
  };
  const editFromHistory = (s: WorkoutSession, title: string) =>
    confirmReplace(`${title}, ${formatDate(s.date)}`, () => {
      openForEditing(s);
      openAtTop();
    }, hasAnything);

  /** Back to History, at the workout that was being edited. */
  const showInHistory = (id: string) => {
    setHistoryFilter("All");
    setExpandedHistoryIds((prev) => ({ ...prev, [id]: true }));
    setView("history");
    setShownSessionId(id);
  };
  useEffect(() => {
    if (!shownSessionId || view !== "history") return;
    const timer = setTimeout(() => {
      document.getElementById(`session-${shownSessionId}`)?.scrollIntoView({ block: "start" });
      setShownSessionId(null);
    }, 80);
    return () => clearTimeout(timer);
  }, [shownSessionId, view]);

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
    if (historyFilter === "All") return pastSessions;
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

  const editingBar = isEditingSession && (editingPast || todaySession) ? (
    <div className="bg-[#EFECE4] border border-[#1C1917]/[0.08] rounded-2xl py-1.5 pl-4 pr-1.5 mb-4 flex items-center justify-between gap-3 animate-fade-in">
      <span className="text-xs font-semibold text-[#1C1917] min-w-0">
        {editingPast ? `Editing ${formatDate(date)}` : editingSessionId ? "Editing today's workout" : "New workout"}
      </span>
      <button
        type="button"
        onClick={() => {
          if (!editingSessionId) return setIsEditingSession(false);
          // The changes are dropped, so nothing else can be saved over today's workout.
          if (!editingPast) return discardWorkout();
          const id = editingSessionId;
          discardWorkout();
          showInHistory(id);
        }}
        className="press min-h-11 px-3 text-xs font-bold text-[#2D6A4F] whitespace-nowrap shrink-0 cursor-pointer"
      >
        {editingPast ? "Cancel changes" : "Back to summary"}
      </button>
    </div>
  ) : null;

  // Plans saved before they were built around the person offer the update by name.
  const oldPlan = hasAssignedPlan && assignedTemplates.some((t) => !t.planVersion);
  const renderPlanButton = () => hasAssignedPlan && (
    <button type="button" onClick={() => setShowPlan(true)} className="plan-button press">
      <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
      {oldPlan ? "Make this plan fit me" : "Change my plan"}
    </button>
  );

  // Same card in the phone and desktop layouts.
  const renderExercise = (ex: ExerciseLog) => (
    <ExerciseCard
      key={ex.id}
      exercise={ex}
      lastSets={lastSetsByExercise.get(exerciseKey(ex.name))}
      activeSetId={current?.exerciseId === ex.id ? current.setId : null}
      autoFold={!editingSessionId}
      onChangeSet={(setId, updates) => updateSet(ex.id, setId, updates)}
      onToggleSet={(set) => toggleSet(ex, set)}
      onAddSet={() => addSet(ex.id)}
      onRemoveSet={(setId) => removeSet(ex.id, setId)}
      onAddWeight={() => addWeight(ex.id)}
      advice={advise ? advise(ex.name) : null}
      firstWeight={advise ? startingWeight(ex.name, liftProfile) : null}
      onStepUp={(name) => stepUp(ex, name)}
      onRename={() => setRenaming({ id: ex.id, name: ex.name })}
      onRemove={() => removeExercise(ex.id)}
    />
  );

  const timedByClock = live && !durationSet && startedAt !== null;
  const renderRestCard = () => (
    <div className={cn(cardClass({ size: "md" }), "p-3.5")}>
      <div className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] mb-2">REST TIMER</div>
      <SegmentedControl
        label="Rest after each set"
        value={String(restSeconds)}
        onChange={(v) => changeRestSeconds(Number(v))}
        options={REST_CHOICES.map(String)}
        format={(v) => (v === "0" ? "Off" : Number(v) < 120 ? `${v}s` : `${Number(v) / 60} min`)}
      />
    </div>
  );

  const renderDateCard = (idSuffix: string) => (
    <div className={cn(cardClass({ size: "md" }), "p-3.5")}>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={`train-date-${idSuffix}`}
          className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A]"
        >
          DATE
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
          className="press min-h-11 min-w-11 flex items-center justify-center rounded-full text-[#57534E] hover:text-[#191D1A] hover:bg-[#EFECE4] font-bold cursor-pointer"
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
          className="press min-h-11 min-w-11 flex items-center justify-center rounded-full text-[#57534E] hover:text-[#191D1A] hover:bg-[#EFECE4] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
        >
          &rarr;
        </button>
      </div>
    </div>
  );

  const renderDurationCard = (idSuffix: string) => (
    <div className={cn(cardClass({ size: "md" }), "p-3.5 flex flex-col justify-between")}>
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
          disabled={!timedByClock && duration <= DURATION_MIN}
          aria-label="5 minutes less"
          className="press min-h-11 min-w-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] text-sm font-bold flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          −
        </button>
        <span className="flex items-center gap-1.5 text-center" aria-live="polite">
          <Clock className="w-4 h-4 text-[#2D6A4F] shrink-0" aria-hidden="true" />
          <span className="text-sm font-bold text-[#1C1917]">
            {timedByClock ? "Timed" : `${duration} min`}
            {!durationSet && <span className="block text-xs font-medium text-[#6B645A]">{timedByClock ? "(auto)" : "(default)"}</span>}
          </span>
        </span>
        <button
          type="button"
          onClick={() => changeDuration(5)}
          disabled={duration >= DURATION_MAX}
          aria-label="5 minutes more"
          className="press min-h-11 min-w-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] text-sm font-bold flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          +
        </button>
      </div>
    </div>
  );

  const renderCardioCard = () => (
    <div className={cn(cardClass({ size: "md" }), "p-4 mb-5")}>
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
          className={cn(buttonClass({ variant: "soft" }), "px-3.5 shrink-0 whitespace-nowrap")}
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
                  <strong>{label}</strong> · {cardioDetail(c, m?.unit)}
                  {c.caloriesBurned ? ` · ≈ ${c.caloriesBurned} kcal` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => removeCardioLog(c.id)}
                  aria-label={`Remove ${label}, ${cardioDetail(c, m?.unit)}`}
                  className="press min-h-11 min-w-11 flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] cursor-pointer shrink-0"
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
  const deleteSavedButton = editingSaved ? (
    <button
      type="button"
      onClick={handleDeleteSession}
      disabled={saving}
      className="w-full min-h-11 text-xs font-semibold text-[#B23D2D] hover:text-[#8F2F22] py-2 mt-1 transition-colors cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
    >
      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
      Delete this workout
    </button>
  ) : null;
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

        <p className="text-xs text-[#6B645A] text-center mt-2.5">
          {(() => {
            const c = countSets(exercises);
            return c.total > 0
              ? `${c.ticked} of ${plural(c.total, "set")} ticked. Ticked sets and cardio are saved to your history.`
              : "Saves your cardio to your training history.";
          })()}
        </p>
        {deleteSavedButton}
      </div>
    ) : editingSaved ? (
      <div className="pt-2">
        <p className="text-xs text-[#6B645A] text-center">Nothing left in this workout. Add an exercise, or delete it.</p>
        {deleteSavedButton}
      </div>
    ) : null;

  // ── Phones: the Train home ──
  const canLive = live && exercises.length > 0;
  const openNow = hasAnything && !showingTodaySummary;
  const backToTrain = () => {
    if (view === "log" && !openNow && !showingTodaySummary) discardWorkout(); // an empty past day
    setView("log");
    setPhoneMode("home");
    pageRef.current?.closest(".app-shell-content")?.scrollTo({ top: 0 });
  };
  /** Everything that is not saved goes, and Undo brings it back as it was. */
  const discardWithUndo = () => {
    const before = { exercises, cardioLogs, duration, durationSet, date, activeSessionTitle, isEditingSession, editingSessionId, startedAt, lastTickAt };
    discardWorkout();
    toast("Workout discarded", "info", {
      durationMs: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          setExercises(before.exercises);
          setCardioLogs(before.cardioLogs);
          setDuration(before.duration);
          setDurationSet(before.durationSet);
          setDateRaw(before.date);
          setActiveSessionTitle(before.activeSessionTitle);
          setIsEditingSession(before.isEditingSession);
          setEditingSessionId(before.editingSessionId);
          setStartedAt(before.startedAt);
          setLastTickAt(before.lastTickAt);
        },
      },
    });
  };
  const logPastWorkout = () => {
    const day = new Date();
    day.setDate(day.getDate() - 1);
    discardWorkout();
    setDate(localDateString(day));
    setIsEditingSession(true);
    setPhoneMode("list");
  };
  const renderPhoneHome = () => {
    const doneToday = showingTodaySummary ? todaySession : null;
    const shortTpl = shortWorkout(primarySession.rawTemplate, restSeconds);
    const starting = short && shortTpl ? shortTpl : primarySession.rawTemplate;
    const progress = workoutProgress(exercises);
    const minutes = doneToday && !(doneToday as any).durationIsDefault ? doneToday.durationMinutes : 0;
    const setsDone = doneToday?.exercises?.reduce((n, ex) => n + (ex.sets?.length ?? 0), 0) ?? 0;
    return (
      <PhoneTrain
        today={today}
        weight={latestBodyWeight ? `${latestBodyWeight} kg` : loadErrors.bodyWeight ? "Weight —" : "Add weight"}
        onWeight={() => setShowBodyWeightModal(true)}
        next={{
          name: primarySession.name,
          muscles: musclesText(starting.exercises),
          photo: primarySession.photo,
          why: primarySession.why,
          exercises: starting.exercises.length,
          minutes: workoutMinutes(starting.exercises, restSeconds),
          planned: hasAssignedPlan,
        }}
        open={openNow ? {
          name: activeSessionTitle || "Your workout",
          photo: workoutPhoto({ name: activeSessionTitle, exercises, cardioLogs }).src,
          progress: progress.total ? `${progress.done} of ${plural(progress.total, "set")} done` : `${plural(cardioLogs.length, "activity", "activities")} added`,
          editing: editingSaved,
        } : null}
        finished={doneToday ? {
          name: doneToday.name || inferWorkoutSplitMeta(doneToday).title,
          photo: workoutPhoto(doneToday).src,
          facts: [minutes ? `${minutes} min` : "", setsDone ? plural(setsDone, "set") : ""].filter(Boolean).join(", "),
          muscles: musclesText(doneToday.exercises ?? []),
          next: assignedTemplates.length > 1 ? primarySession.name : null,
        } : null}
        saving={saving}
        short={shortTpl ? { on: short, exercises: shortTpl.exercises, onChange: (on) => { haptic("tap"); setShort(on); } } : null}
        week={loadErrors.sessions ? null : weekSteps({ sessions: pastSessions, plan: assignedTemplates, nextId: primarySession.id, daysPerWeek: hasAssignedPlan ? assignedRoutine?.daysPerWeek : null, today })}
        last={loadErrors.sessions ? null : lastWorkout(pastSessions, today)}
        others={(hasAssignedPlan ? [...otherSessions, ...customTemplates] : [...customTemplates, ...starters.filter((t) => t.id !== primarySession.id)]).slice(0, 4)}
        planButton={hasAssignedPlan ? (oldPlan ? "Make my plan fit me" : "Change my plan") : null}
        onStart={() => handleLoadTemplate(starting)}
        onContinue={() => setPhoneMode("live")}
        onFinish={handleSave}
        onDiscard={discardWithUndo}
        onReview={() => setPhoneMode("summary")}
        onOpenLast={showInHistory}
        onHistory={() => setView("history")}
        onAllWorkouts={() => setView("templates")}
        onPick={handleLoadTemplate}
        onPast={logPastWorkout}
        onWalk={() => setShowAddCardio(true)}
        onBuild={() => setShowAddExercise(true)}
        onSay={() => setShowVoice(true)}
        onPlan={() => setShowPlan(true)}
      />
    );
  };

  if (loading && pastSessions.length === 0) {
    return <TrainPageSkeleton />;
  }

  return (
    <div ref={pageRef} className="workout-page w-full max-w-md mx-auto lg:max-w-none pb-8 animate-fade-in text-[#1C1917] dark:text-[#F4F1EA]">
      {/* ── PHONES: the way back from a screen inside Train ── */}
      {(view !== "log" || phoneScreen === "list" || phoneScreen === "summary") && (
        <div className="td tr-back lg:hidden">
          <button type="button" className="press" onClick={backToTrain} aria-label="Back to Train"><ChevronLeft aria-hidden="true" /></button>
          <h1>{view === "history" ? "History" : view === "templates" ? "All workouts" : phoneScreen === "summary" ? "How it went" : editingSaved ? "Edit workout" : date !== today ? "Past workout" : "All exercises"}</h1>
          {view === "log" && phoneScreen === "list" && canLive && (
            <button type="button" className="tr-one press" onClick={() => setPhoneMode("live")}>One by one</button>
          )}
        </div>
      )}

      {/* ── SHARED TOP HEADER ROW ── */}
      <div className="hidden lg:flex flex-wrap items-start justify-between gap-3 pt-1 pb-3">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl text-[#1C1917] tracking-tight leading-none">
            Your training
          </h1>
          <p className={cn("text-xs text-[#57534E] mt-1.5 font-medium", !showingTodaySummary && hasAnything && "hidden lg:block")}>
            Log each set and see yourself get stronger.
          </p>
        </div>
        <button
          onClick={() => setShowBodyWeightModal(true)}
          type="button"
          aria-label={latestBodyWeight ? `Body weight ${latestBodyWeight} kg. Log body weight` : "Log body weight"}
          className={cn(buttonClass({ variant: "soft" }), "border border-[#1C1917]/[0.06] px-3 gap-1.5 whitespace-nowrap shrink-0")}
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
            className={cn(buttonClass({ variant: "ink" }), "shrink-0 px-4 gap-1.5")}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {/* ── 3-TAB SEGMENTED SWITCHER ── */}
      <div
        className="bg-[#EFECE4] p-1 rounded-full hidden lg:grid grid-cols-3 gap-1 mb-5"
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
          {phoneScreen === "home" && <div className="lg:hidden animate-fade-in">{renderPhoneHome()}</div>}
          <div className={cn(phoneScreen === "home" && "hidden lg:block")}>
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
                    <div className={cn(cardClass({ tone: "ink", size: "lg" }), "text-[#FCFBF9] p-4 sm:p-5")}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="h-7 px-2.5 sm:px-3 bg-[#2D6A4F]/35 border border-[#6EE7B7]/25 text-[#6EE7B7] rounded-full text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 leading-none">
                          <Check className="w-3 h-3 text-[#6EE7B7] shrink-0" />
                          <span>DONE</span>
                        </span>
                        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                          <button
                            onClick={() => setShowAddCardio(true)}
                            type="button"
                            className="press min-h-11 px-3 bg-[#2D6A4F]/25 hover:bg-[#2D6A4F]/35 text-[#6EE7B7] border border-[#6EE7B7]/20 rounded-full text-xs font-semibold leading-none inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            + Cardio
                          </button>
                          <button
                            onClick={handleStartEditingToday}
                            type="button"
                            className="press min-h-11 px-3 bg-white/10 hover:bg-white/15 text-stone-200 border border-white/10 rounded-full text-xs font-medium leading-none inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer"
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
                            TIME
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
                            BURNED
                          </div>
                          <div className="text-base font-bold text-[#B8432F] mt-0.5">
                            {sessionCals > 0 ? `≈ ${sessionCals}` : "—"}
                          </div>
                          <div className="text-xs text-stone-400">kcal (est.)</div>
                        </div>
                        <div>
                          <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                            LIFTED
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

                    {/* 2. What you did */}
                    {sessionExercises.length > 0 && (
                      <div className={cn(cardClass({ size: "lg" }), "p-5")}>
                        <div className="flex items-center justify-between mb-3.5">
                          <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                            WHAT YOU DID
                          </span>
                          <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                            {plural(sessionExercises.length, "exercise")}
                          </span>
                        </div>

                        <div className="space-y-3">
                          {sessionExercises.map((ex: ExerciseLog) => {
                            const maxWeight = (ex.sets || []).reduce((max: number, s: SetLog) => Math.max(max, s.weight || 0), 0);
                            const targetMuscle = mainMuscle(ex.name);

                            return (
                              <div
                                key={ex.id}
                                className="bg-[#F6F3EC] rounded-[20px] p-3.5 border border-[#1C1917]/[0.04]"
                              >
                                <div className="flex items-center justify-between">
                                  <h3 className="text-sm font-bold text-[#1C1917]">{ex.name}</h3>
                                  {maxWeight > 0 && (
                                    <span className="bg-[#E0F2E9] text-[#2D6A4F] rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap shrink-0">
                                      Best set: {maxWeight} kg
                                    </span>
                                  )}
                                </div>
                                {targetMuscle && <p className="text-xs text-[#6B645A] mt-0.5">{targetMuscle}</p>}

                                <div className="flex flex-wrap gap-1.5 mt-2.5">
                                  {(ex.sets || []).map((set: SetLog, idx: number) => (
                                    <span
                                      key={set.id}
                                      className="bg-[#FCFBF9] border border-[#1C1917]/[0.07] text-[#1C1917] rounded-lg px-2.5 py-1 text-xs font-mono font-semibold shadow-2xs whitespace-nowrap shrink-0"
                                    >
                                      <span className="text-[#6B645A] mr-1">{idx + 1}</span>
                                      {formatSet(set, ex)}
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
                      <div className={cn(cardClass({ size: "lg" }), "p-5")}>
                        <div className="flex items-center justify-between mb-3.5">
                          <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                            CARDIO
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
                                      {cardioDetail(c, meta?.unit)}
                                    </p>
                                  </div>
                                </div>
                                {(c.caloriesBurned || c.durationMinutes > 0) && (
                                  <span className="text-xs font-bold text-[#B8432F] whitespace-nowrap shrink-0">
                                    ≈ {c.caloriesBurned || calcCardioCals(c.activity, c.durationMinutes, bwKg)} kcal
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {usingFallbackWeight && <FallbackWeightNote onAdd={() => setShowBodyWeightModal(true)} />}
                      </div>
                    )}

                    {/* 3. Editorial "Session Intelligence" (Orbit Biomechanical Synthesis) Card */}
                    <div className={cn(cardClass({ size: "lg" }), "p-5")}>
                      <div className="flex items-start justify-between gap-2 mb-4">
                        <div>
                          <div className="text-xs font-bold tracking-[0.14em] uppercase text-[#2D6A4F] dark:text-[#34D399]">
                            {todaySession.summary ? "ORBIT'S REVIEW" : "YOUR NUMBERS"}
                          </div>
                          <h3 className="font-serif text-2xl text-[#1C1917] dark:text-[#F4F1EA] mt-0.5 leading-tight">
                            How it went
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
                        <div className={cn(cardClass({ size: "sm" }), "dark:bg-[#101412] p-4")}>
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
                                        : `${p.trend === "up" ? "▲" : "▼"} ${trendPercent(p)}%`}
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
                                <a href="/pricing" className="web-only font-semibold text-[#2D6A4F] dark:text-[#34D399] underline underline-offset-2">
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
                        <div className={cn(cardClass({ tone: "ink", size: "sm" }), "dark:bg-[#101412] text-[#FCFBF9] p-4 border-transparent")}>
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
        {editingBar && <div className={cn(!editingSaved && "hidden lg:block")}>{editingBar}</div>}
        {/* ─── MOBILE VIEW (< 1024px) ─── */}
        <div className="lg:hidden space-y-4">

              {/* An open workout: one slim row; the rest is a tap away. */}
              {hasAnything && (
                <button
                  type="button"
                  aria-expanded={showDetails}
                  onClick={() => setShowDetails(!showDetails)}
                  className={cn(cardClass({ size: "md" }), "press press-soft w-full min-h-14 py-2 pl-4 pr-3 flex items-center gap-3 text-left cursor-pointer")}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-serif text-lg leading-tight text-[#1C1917] truncate">{activeSessionTitle || "Your workout"}</span>
                    <span className="block text-xs text-[#6B645A] truncate">
                      {[date === today ? "Today" : formatDate(date), timedByClock ? null : `${duration} min`, live ? (restSeconds ? `Rest ${restSeconds}s` : "No rest timer") : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-[#57534E] inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                    Details <ChevronDown className={cn("w-4 h-4 transition-transform duration-300", showDetails && "rotate-180")} aria-hidden="true" />
                  </span>
                </button>
              )}

              {/* 2. Session Date & Duration */}
              {(!hasAnything || showDetails) && (
                <div className={cn("space-y-3 mb-5", hasAnything && "animate-slide-down")}>
                  <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                    {renderDateCard("m")}
                    {renderDurationCard("m")}
                  </div>
                  {hasAnything && renderRestCard()}
                  {hasAnything && !editingSessionId && (
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                      <span className="text-xs text-[#6B645A] shrink-0">Switch to</span>
                      {(hasAssignedPlan ? assignedTemplates : starterLibrary).filter((t) => t.name !== activeSessionTitle).map((tpl) => (
                        <button key={tpl.id} type="button" onClick={() => handleLoadTemplate(tpl)} className={cn(buttonClass({ variant: "soft" }), "shrink-0")}>
                          {tpl.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 3. Exercises */}
              <div className="mb-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                      EXERCISES
                    </span>
                    {!hasAnything && (
                      <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                        {plural(exercises.length, "exercise")}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setShowAddExercise(true)}
                      className={cn(buttonClass({ variant: "soft" }), "px-3.5 whitespace-nowrap shrink-0")}
                    >
                      + Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowVoice(true)}
                      className={cn(buttonClass({ variant: "soft" }), "px-3.5 gap-1 whitespace-nowrap shrink-0")}
                    >
                      <Mic className="w-3 h-3 text-[#B8432F]" /> Voice
                    </button>
                  </div>
                </div>

                {exercises.length === 0 && !showAddExercise && (
                  <div className={cn(cardClass({ size: "md" }), "p-6 text-center")}>
                    <Dumbbell className="w-8 h-8 text-[#6B645A] mx-auto mb-2 opacity-60" />
                    <p className="font-serif text-lg text-[#1C1917]">No exercises yet</p>
                    <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                      Start {primarySession.name}, or add exercises one by one.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadTemplate(primarySession.rawTemplate)}
                        className={cn(buttonClass({ variant: "ink" }), "px-4")}
                      >
                        {date === today ? "Start" : "Use"} {primarySession.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddExercise(true)}
                        className={cn(buttonClass({ variant: "soft" }), "px-4")}
                      >
                        + Add exercise
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-3">{exercises.map(renderExercise)}</div>
              </div>

              {renderCardioCard()}
              {renderFinishBlock()}
            
        </div>

        {/* ─── DESKTOP VIEW (lg: 1024px+) — 12-Column Responsive Studio Architecture (image_49d467.jpg) ─── */}
        <div className="hidden lg:grid grid-cols-12 gap-6 items-start">
          {/* ── LEFT 5 COLUMNS: Hero Split, Date & Recovery Telemetry ── */}
          <div className="col-span-5 min-w-0 space-y-4">
            {/* 1. Dark Espresso Assigned Split Hero Card */}
            <div className={cn(cardClass({ tone: "ink", size: "lg" }), "text-[#FCFBF9] p-5 relative overflow-hidden")}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="bg-[#2D6A4F]/30 border border-[#6EE7B7]/20 text-[#6EE7B7] rounded-full px-3 py-1 text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#6EE7B7]" />
                  {splitBadge}
                </span>
              </div>

              {/* Wide h-40 gym photography banner with badge */}
              <div className="h-40 rounded-2xl overflow-hidden relative border border-white/10 mb-3.5">
                <img
                  src={primarySession.photo}
                  alt=""
                  className="reveal-mask w-full h-full object-cover"
                  loading="lazy"
                />
                <div className="absolute inset-0 scrim-up flex items-end p-3.5">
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
                {primarySession.why && <p className="text-sm text-stone-200 leading-snug mt-2">{primarySession.why}</p>}
              </div>

              <button
                type="button"
                onClick={() => handleLoadTemplate(primarySession.rawTemplate)}
                className={cn(buttonClass({ variant: "accent" }), "w-full gap-2 mt-4")}
              >
                Start {primarySession.name}
              </button>
              {renderPlanButton()}

              {/* Quick Template Switch Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mt-3.5 pt-3 border-t border-white/[0.08]">
                {otherSessions.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleLoadTemplate(tpl)}
                    className="press min-h-11 bg-white/[0.07] hover:bg-white/[0.14] text-stone-200 rounded-full px-3 py-1 text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <strong className="text-white">{tpl.name}</strong> · {plural(tpl.exercises.length, "exercise")}
                  </button>
                ))}
                {assignedTemplates.length <= 1 &&
                  starterLibrary.filter((t) => t.id !== primarySession.id).slice(0, 3).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleLoadTemplate(tpl)}
                      className="press min-h-11 bg-white/[0.07] hover:bg-white/[0.14] text-stone-200 rounded-full px-3 py-1 text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <strong className="text-white">{tpl.name}</strong>
                    </button>
                  ))}
              </div>
            </div>

            {/* 2. Session Date & Duration */}
            <div className="grid grid-cols-1 2xl:grid-cols-2 gap-3">
              {renderDateCard("d")}
              {renderDurationCard("d")}
            </div>
            {renderRestCard()}

            {/* 3. Weekly Recovery & Volume Telemetry Card */}
            <div className={cn(cardClass({ size: "md" }), "p-5 space-y-3.5")}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                  PLAN YOUR RECOVERY
                </span>
              </div>

              <p className="text-sm text-[#57534E]">SATAT doesn't measure recovery. Go by how you feel and what you trained last.</p>

            </div>
          </div>

          {/* ── RIGHT 7 COLUMNS: Exercises, Sets Table, and Save Banner ── */}
          <div className="col-span-7 min-w-0 space-y-4">
            {/* 1. Exercises header */}
            <div className={cn(cardClass({ size: "md" }), "flex items-center justify-between gap-2 p-4")}>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                  EXERCISES
                </span>
                <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0">
                  {plural(exercises.length, "exercise")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddExercise(true)}
                  className={cn(buttonClass({ variant: "soft" }), "px-3.5 whitespace-nowrap shrink-0 gap-1")}
                >
                  <Plus className="w-3.5 h-3.5" /> Add exercise
                </button>
                <button
                  type="button"
                  onClick={() => setShowVoice(true)}
                  className={cn(buttonClass({ variant: "soft" }), "px-3.5 gap-1 whitespace-nowrap shrink-0")}
                >
                  <Mic className="w-3.5 h-3.5 text-[#B8432F]" /> Voice Log
                </button>
              </div>
            </div>

            {/* Empty State */}
            {exercises.length === 0 && !showAddExercise && (
              <div className={cn(cardClass({ size: "md" }), "p-8 text-center")}>
                <Dumbbell className="w-10 h-10 text-[#6B645A] mx-auto mb-2 opacity-60" />
                <p className="font-serif text-xl text-[#1C1917]">No exercises yet</p>
                <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                  Start {primarySession.name}, or add exercises one by one.
                </p>
                <button
                  type="button"
                  onClick={() => handleLoadTemplate(primarySession.rawTemplate)}
                  className="bg-[#191D1A] hover:bg-[#2D6A4F] text-white rounded-full px-5 py-2 text-xs font-semibold transition-all cursor-pointer"
                >
                  Start {primarySession.name}
                </button>
              </div>
            )}

            <div className="space-y-4">{exercises.map(renderExercise)}</div>

              {renderCardioCard()}
              {renderFinishBlock()}
          </div>
        </div>

      </div>
          )}
          </div>
        </div>
      )}

      {isPhone && view === "log" && phoneScreen === "live" && !startId && !finished && (
        <LiveWorkout
          title={activeSessionTitle || "Your workout"}
          exercises={exercises}
          current={current}
          lastSetsOf={(name) => lastSetsByExercise.get(exerciseKey(name))}
          adviceFor={(name) => (advise ? advise(name) : null)}
          firstWeightFor={(name) => (advise ? startingWeight(name, liftProfile) : null)}
          rest={rest}
          startedAt={startedAt}
          saving={saving}
          restPicker={renderRestCard()}
          onChangeSet={updateSet}
          onToggleSet={toggleSet}
          onAddSet={addSet}
          onRemoveSet={removeSet}
          onAddWeight={addWeight}
          onStepUp={stepUp}
          onGo={setLastUsedExerciseId}
          onRename={(ex) => setRenaming({ id: ex.id, name: ex.name })}
          onRemove={removeExercise}
          onRestChange={setRest}
          onAddExercise={() => setShowAddExercise(true)}
          onVoice={() => setShowVoice(true)}
          onCardio={() => setShowAddCardio(true)}
          onSeeAll={() => setPhoneMode("list")}
          onFinish={handleSave}
          onLeave={() => setPhoneMode("home")}
        />
      )}

      {!showingTodaySummary && hasAnything && (
        <WorkoutBar
          hidden={isPhone && view === "log" && phoneScreen !== "list"}
          {...workoutProgress(exercises)}
          startedAt={live ? startedAt : null}
          rest={rest}
          next={current ? `${current.exerciseName}, set ${current.number}` : null}
          finishLabel={editingSaved ? "Save changes" : "Finish workout"}
          saving={saving}
          onRestChange={setRest}
          onFinish={handleSave}
        />
      )}

      {/* ── TAB 2: TEMPLATES VIEW (image_7938fd.jpg) ── */}
      {view === "templates" && (
        <div role="tabpanel" id="train-panel-templates" aria-labelledby="train-tab-templates" className="space-y-6 animate-fade-in">
          {hasAssignedPlan && (
            <section aria-label="Your plan">
              <div className="flex items-center justify-between gap-3 mb-3">
                <h2 className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] whitespace-nowrap">YOUR PLAN</h2>
                <button type="button" onClick={() => setShowPlan(true)} className={cn(buttonClass({ variant: "soft" }), "px-4 whitespace-nowrap shrink-0")}>
                  {oldPlan ? "Make it fit me" : "Change plan"}
                </button>
              </div>
              <p className="text-xs text-[#6B645A] -mt-1 mb-3">
                {[assignedRoutine?.planName, assignedRoutine?.daysPerWeek ? `${plural(assignedRoutine.daysPerWeek, "day")} a week` : null].filter(Boolean).join(", ")}
              </p>
              <div className="grid gap-3 lg:grid-cols-2 items-start">
                {assignedTemplates.map((tpl) => (
                  <TemplateCard key={tpl.id} template={tpl} isNext={tpl.id === primarySession.id} onStart={() => handleLoadTemplate(tpl)} />
                ))}
              </div>
            </section>
          )}

          {starters.length > 0 && (
            <section aria-label={hasAssignedPlan ? "More workouts" : "Ready-made workouts"}>
              <h2 className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] mb-3">
                {hasAssignedPlan ? "MORE WORKOUTS" : "READY-MADE WORKOUTS"}
              </h2>
              <div className="grid gap-3 lg:grid-cols-2 items-start">
                {starters.map((tpl) => <TemplateCard key={tpl.id} template={tpl} onStart={() => handleLoadTemplate(tpl)} />)}
              </div>
            </section>
          )}

          {/* Section 3: Personal Workout Templates */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]">
                SAVED BY YOU
              </span>
              <span className="text-xs font-semibold text-[#6B645A]">
                {loadErrors.templates || customTemplates.length === 0 ? "" : plural(customTemplates.length, "template")}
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
              <div className="grid gap-3 lg:grid-cols-2 items-start mb-4">
                {customTemplates.map((tpl) => (
                  <TemplateCard key={tpl.id} template={tpl} onStart={() => handleLoadTemplate(tpl)} onDelete={() => handleDeleteTemplate(tpl.id)} />
                ))}
              </div>
            )}

            {/* Create Your Own Split Invitation Card */}
            <div className={cn(cardClass({ size: "lg" }), "p-8 text-center")}>
              <div className="w-12 h-12 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] text-[#2D6A4F] dark:text-[#6EE7B7] shadow-xs mx-auto flex items-center justify-center mb-3">
                <Dumbbell className="w-5 h-5 text-[#2D6A4F] dark:text-[#6EE7B7]" />
              </div>
              <h3 className="font-serif text-xl text-[#1C1917] dark:text-[#F4F1EA]">Make your own template</h3>
              <p className="text-xs text-[#57534E] dark:text-[#9CA39E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                Log a workout, then save its exercises to use again.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateTemplate(true)}
                className={cn(buttonClass({ variant: "ink" }), "px-5 whitespace-nowrap")}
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
          <div className={cn(cardClass({ tone: "ink", size: "md" }), "text-[#FCFBF9] p-4 mb-4")}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-stone-400">
                ALL TIME
              </span>
            </div>
            <div className="bg-white/[0.06] rounded-2xl p-3 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                  WORKOUTS
                </div>
                <div className="text-sm sm:text-base font-bold text-white mt-0.5">
                  {historyArchiveMetrics.totalSessionsCount}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                  LIFTED
                </div>
                <div className="text-sm sm:text-base font-bold text-white mt-0.5">
                  {historyArchiveMetrics.formattedTotalVolume}
                </div>
              </div>
              <div>
                <div className="text-xs font-bold tracking-wider uppercase text-stone-400">
                  AVG BURNED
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
            {(["All", "Upper Body", "Lower Body", "Push / Pull", "Cardio"] as const).map(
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
              YOUR WORKOUTS ({filteredHistory.length})
            </span>
          </div>

          {filteredHistory.length === 0 ? (
            <div className={cn(cardClass({ size: "md" }), "p-8 text-center")}>
              <Dumbbell className="w-8 h-8 text-[#6B645A] mx-auto mb-2 opacity-60" />
              <p className="font-serif text-lg text-[#1C1917]">
                {pastSessions.length === 0 ? "No workouts yet" : "No workouts match this filter"}
              </p>
              <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                {pastSessions.length === 0
                  ? "Workouts you finish will show up here."
                  : "Choose “All” to see every workout."}
              </p>
              <button
                type="button"
                onClick={() => setView("log")}
                className={cn(buttonClass({ variant: "ink" }), "px-4")}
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

                const preview = reviewPreview(s.summary);

                // Top sets summary
                const topSetsSummary = s.exercises
                  .slice(0, 3)
                  .map((ex) => {
                    const top = topSetOf(ex);
                    return `${ex.name} (${top ? formatSet(top, ex) : "—"})`;
                  })
                  .join(" · ");

                return (
                  <div
                    key={s.id}
                    id={`session-${s.id}`}
                    className={cn(cardClass({ size: "md" }), "p-4 scroll-mt-20")}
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
                          <span className="block text-xs text-[#57534E]">{meta.subtitle}</span>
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

                    {/* Closed card: best sets, and the start of the review */}
                    {!isExpanded && (topSetsSummary || preview) && (
                      <button
                        type="button"
                        onClick={() => setExpandedHistoryIds((prev) => ({ ...prev, [s.id]: true }))}
                        className="press press-soft block w-full text-left bg-[#F6F3EC] rounded-2xl p-3 mt-3 text-xs leading-relaxed cursor-pointer"
                      >
                        {topSetsSummary && <span className="block text-[#57534E]">{topSetsSummary}</span>}
                        {preview && (
                          <span className={cn("flex items-start gap-1.5 text-[#1C1917]", topSetsSummary && "mt-2")}>
                            <Sparkles className="w-3 h-3 mt-1 text-[#2D6A4F] dark:text-[#34D399] shrink-0" aria-hidden="true" />
                            <span className="min-w-0">
                              <span className="line-clamp-2">{preview}</span>
                              <span className="block mt-0.5 font-semibold text-[#2D6A4F] dark:text-[#34D399]">Read full review</span>
                            </span>
                          </span>
                        )}
                      </button>
                    )}

                    {/* Expand Details Drawer */}
                    {isExpanded && (
                      <div id={`history-details-${s.id}`} className="mt-3 pt-3 border-t border-[#1C1917]/[0.06] space-y-2 animate-slide-down">
                        {s.exercises.map((ex) => (
                          <div key={ex.id} className="text-xs">
                            <span className="font-semibold text-[#1C1917]">{ex.name}:</span>{" "}
                            <span className="text-[#6B645A]">
                              {ex.sets
                                .map((st) => formatSet(st, ex))
                                .join(", ")}
                            </span>
                          </div>
                        ))}
                        <div className="pt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => deleteSession(s.id)}
                            aria-label={`Delete ${meta.title}, ${formatDate(s.date)}`}
                            className="press min-h-11 min-w-11 -ml-2 mr-auto flex items-center justify-center rounded-full text-[#6B645A] hover:text-[#B8432F] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => editFromHistory(s, meta.title)}
                            aria-label={`Edit ${meta.title}, ${formatDate(s.date)}`}
                            className={cn(buttonClass({ variant: "soft" }), "px-4 whitespace-nowrap")}
                          >
                            Edit
                          </button>
                          {s.exercises.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleRepeatSession(s, s.name || meta.title)}
                              className={cn(buttonClass({ variant: "ink" }), "px-4 whitespace-nowrap")}
                            >
                              Do it again
                            </button>
                          )}
                        </div>
                        {s.summary && (
                          <div className="pt-2">
                            <SessionReview report={s.summary} />
                          </div>
                        )}
                        {reviewingId === s.id && (
                          <p role="status" className="flex items-center gap-2 text-xs text-[#57534E] pt-1">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            Orbit is writing your review…
                          </p>
                        )}
                        {reviewNote?.sessionId === s.id && <p className="text-xs text-[#57534E] pt-1">{reviewNote.text}</p>}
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
                className={cn(buttonClass({ variant: "soft" }), "flex-1")}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleLogBodyWeight}
                disabled={parsedNewBodyWeight == null || savingBodyWeight}
                className={cn(buttonClass({ variant: "ink" }), "flex-1")}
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
                className={cn(buttonClass({ variant: "soft" }), "flex-1")}
              >
                Cancel
              </button>
              {exercises.length > 0 ? (
                <button
                  type="button"
                  onClick={handleBuildNewTemplate}
                  disabled={!templateName.trim() || savingTemplate}
                  className={cn(buttonClass({ variant: "ink" }), "flex-1")}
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
                  className={cn(buttonClass({ variant: "ink" }), "flex-1")}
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
              Your workout has no exercises yet. Add some in Log Workout first, then save them as a template.
            </p>
          )}
        </Sheet>
      )}

      {/* ── FINISH CONFIRM: some sets have reps but aren't ticked ── */}
      {finishConfirm && (
        <Sheet
          title="Some sets aren't ticked"
          description={untickedMessage({ ...finishConfirm, total: finishConfirm.ticked + finishConfirm.untickedWithReps })}
          onClose={() => setFinishConfirm(null)}
          size="sm"
          bodyClassName="space-y-3"
          footer={(
            <div className="flex flex-col gap-2">
              {finishConfirm.ticked > 0 || cardioLogs.length > 0 ? (
                <button
                  type="button"
                  data-autofocus
                  onClick={() => void saveWorkout("ticked")}
                  disabled={saving}
                  className={cn(buttonClass({ variant: "accent" }), "w-full whitespace-nowrap")}
                >
                  {finishConfirm.ticked > 0 ? `Save ${plural(finishConfirm.ticked, "ticked set")}` : "Save only my cardio"}
                </button>
              ) : (
                <button
                  type="button"
                  data-autofocus
                  onClick={() => setFinishConfirm(null)}
                  className={cn(buttonClass({ variant: "accent" }), "w-full whitespace-nowrap")}
                >
                  Go back and tick my sets
                </button>
              )}
              <button
                type="button"
                onClick={() => void saveWorkout("all-with-reps")}
                disabled={saving}
                className={cn(buttonClass({ variant: "soft" }), "w-full whitespace-nowrap")}
              >
                I did them all, save {plural(finishConfirm.ticked + finishConfirm.untickedWithReps, "set")}
              </button>
              {(finishConfirm.ticked > 0 || cardioLogs.length > 0) && (
                <button
                  type="button"
                  onClick={() => setFinishConfirm(null)}
                  className="press min-h-11 w-full text-xs font-semibold text-[#57534E] whitespace-nowrap cursor-pointer"
                >
                  Keep editing
                </button>
              )}
            </div>
          )}
        >
          <p className="text-xs text-[#57534E] leading-relaxed">
            {finishConfirm.ticked > 0
              ? "Only ticked sets are saved. The rest are left out, so your history shows what you really did."
              : "Tick each set you did, then finish. If you did every one, you can save them all now."}
          </p>
        </Sheet>
      )}

      {/* ── REPLACE CONFIRM: loading over exercises already in the logger ── */}
      {pendingLoad && (
        <Sheet
          title={`Open ${pendingLoad.name}?`}
          description={exercises.length > 0 ? `This replaces the ${plural(exercises.length, "exercise")} in your current workout.` : "This replaces the cardio in your current workout."}
          onClose={() => setPendingLoad(null)}
          size="sm"
          footer={(
            <div className="flex gap-2">
              <button
                type="button"
                data-autofocus
                onClick={() => setPendingLoad(null)}
                className={cn(buttonClass({ variant: "soft" }), "flex-1")}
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
                className={cn(buttonClass({ variant: "accent" }), "flex-1")}
              >
                Replace
              </button>
            </div>
          )}
        >
          <p className="text-xs text-[#57534E] leading-relaxed">
            Anything you haven&apos;t saved in the current workout will be removed. Saved workouts are not changed.
          </p>
        </Sheet>
      )}

      {finished && <FinishMoment summary={finished} onClose={() => setFinished(null)} onReview={() => { setFinished(null); setPhoneMode("summary"); }} />}

      {/* ── VOICE LOG MODAL ── */}
      {showPlan && (
        <PlanSheet baseline={baseline} daysPerWeek={assignedRoutine?.daysPerWeek ?? 3} onSaved={savePlan} onClose={() => setShowPlan(false)} />
      )}
      <OrbitTipPopup
        userId={userId}
        today={todayString()}
        // Phones have Orbit's offer on the screen itself.
        ready={!isPhone && view === "log" && !loading && draftChecked && !hasAnything && !finished && !showPlan && !showAddExercise && !showVoice && !showBodyWeightModal}
      />
      {showAddExercise && <AddExerciseSheet own={ownExercises} onAdd={addExercise} onClose={() => setShowAddExercise(false)} />}
      {renaming && <AddExerciseSheet own={ownExercises} renaming={renaming.name} onAdd={saveExerciseName} onClose={() => setRenaming(null)} />}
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
      className={cn(cardClass({ size: "md" }), "p-6 text-center border-[#C94A38]/25 mb-4")}
    >
      <p className="text-sm font-semibold text-[#1C1917]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className={cn(buttonClass({ variant: "ink" }), "mt-3 px-5 gap-1.5")}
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
            className={cn(buttonClass({ variant: "soft" }), "flex-1")}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!durationValid || adding}
            className={cn(buttonClass(), "flex-1")}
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
