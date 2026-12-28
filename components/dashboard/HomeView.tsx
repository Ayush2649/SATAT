"use client";

import { DEFAULT_MACRO_GOALS } from "@/lib/nutrition/goals";
import { loggedProteinNote, showCalorieTargets } from "@/lib/nutrition/goalDisplay";
import { isHealthSensitive } from "@/lib/health/sensitivity";
import { useRituals } from "@/lib/useRituals";
import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { longestRun, readBestStreak, rememberBestStreak } from "@/lib/bestStreak";
import { fullHistoryBest } from "@/lib/bestStreakBackfill";
import { greetingName, readCachedName, rememberName } from "@/lib/greetingName";
import { useFirebaseAuth } from "@/components/FirebaseAuthProvider";
import Link from "next/link";
import {
  Clock, Flame, Check, Sparkles, CheckCircle2, Utensils,
  ArrowRight, Dumbbell, AlertTriangle, RotateCw
} from "lucide-react";
import { setDietContext, setWorkoutContext, setTaskContext } from "@/lib/orbitContext";
import {
  getAllTasks, getMeals, getMacroGoals,
  getWorkoutSessions, getBodyWeightEntries, getMealsSince, historyStartDate, getUserProfile,
  getWorkoutTemplates, updateTask, saved, savedMealsOn,
} from "@/lib/firestore";
import ProgressTrendChart from "@/components/dashboard/ProgressTrendChart";
import ConsistencyHeatmap from "@/components/dashboard/ConsistencyHeatmap";
import StepsCard from "@/components/dashboard/StepsCard";
import WaterCard from "@/components/dashboard/WaterCard";
import { TodayPageSkeleton } from "@/components/ui/PageSkeletons";
import { useToast } from "@/components/ui/Toast";
import { cn, todayString, localDateString } from "@/lib/utils";
import { cardClass } from "@/components/ui/Card";
import MealPhoto from "@/components/diet/MealPhoto";
import { buttonClass } from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { extractOrComputeWorkoutCalories, inferWorkoutSplitMeta } from "@/lib/workouts/workoutMeta";
import { workoutPhoto } from "@/lib/workouts/workoutPhoto";
import { partitionWorkoutTemplates } from "@/lib/workouts/classification";
import { homeWorkout } from "@/lib/workouts/homeWorkout";
import { hasDraftContent, parseWorkoutDraft, workoutDraftKey, type WorkoutDraft } from "@/lib/workouts/draft";
import {
  settleTodayLoad, mealsWithPhotos, type TodayBefore, todayUnknowns, shownNumber, dailyNote, computeStreak,
  weekDatesFor, formatDayLong, UNKNOWN, type TodaySource,
} from "@/components/dashboard/todayData";
import { readSettled } from "@/lib/readCache";
import type { Task, MealEntry, MacroGoals, WorkoutSession, WorkoutTemplate, BodyWeightEntry, UserProfileDocument } from "@/types";

/* ── Date Helpers ── */
function getGreetingPrefix() {
  const h = new Date().getHours();
  if (h < 5) return "Working late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  if (h < 21) return "Good evening";
  return "Good night";
}

function formatDateEyebrow() {
  return new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).toUpperCase();
}

const DESKTOP_RITUALS = [
  {
    id: "deep_work_90",
    title: "90m Deep Work",
    category: "FOCUS",
    photo: "/photos/task-deep-work.webp",
  },
  {
    id: "creatine_water",
    title: "3g Creatine & 3L Water",
    category: "DAILY HABITS",
    photo: "/photos/ritual-water.webp",
  },
  {
    id: "steps_zone2",
    title: "8,000 Steps & Zone 2",
    category: "MOVEMENT",
    photo: "/photos/ritual-steps.webp",
  },
  {
    id: "evening_journal",
    title: "Evening Journal & Plan",
    category: "RESTORATION",
    photo: "/photos/task-study.webp",
  },
];

const TIMELINE_FILTERS = ["All", "Meals", "Workouts", "Tasks"] as const;
type TimelineFilter = (typeof TIMELINE_FILTERS)[number];

type RhythmItem =
  | { type: "meal"; id: string; name: string; calories: number; protein: number; timeStr: string; photoUrl?: string }
  | { type: "workout"; id: string; title: string; photo: string; subtitle: string; duration?: number; caloriesBurned: number }
  | { type: "task"; id: string; title: string; description?: string; status: string; priority?: any; dueDate?: string };

/** Everything Today needs, if all of it is saved on this device. */
function savedToday(userId: string | undefined): TodayBefore | null {
  if (!userId) return null;
  const goals = saved.macroGoals(userId), tasks = saved.tasks(userId), sessions = saved.workouts(userId);
  const allMeals = saved.recentMeals(userId), weights = saved.bodyWeight(userId), profile = saved.profile(userId);
  if (goals === undefined || !tasks || !sessions || !allMeals || !weights || profile === undefined) return null;
  return { goals, tasks, sessions, allMeals, weights, profile, meals: savedMealsOn(userId, todayString()) ?? [] };
}

/** The name it was saved under, else one read from its exercises. */
const workoutName = (s: { name?: string }) => (s.name || "").trim() || inferWorkoutSplitMeta(s as any).title;

/** The workout's photo behind the card. The dark layer keeps the words readable. */
function WorkoutCover({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <div className="workout-cover" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={src} src={src} alt="" decoding="async" onError={() => setBroken(true)} />
    </div>
  );
}

export default function HomeView() {
  const { data: session, status: sessionStatus } = useSession();
  const { firebaseUser, isReady, knownUid } = useFirebaseAuth();
  const { toast } = useToast();
  const userId = firebaseUser?.uid ?? knownUid ?? (session?.user as any)?.id as string | undefined;
  // No made-up fallback name: without a name the greeting is just "Good afternoon".
  // The name is remembered per user so the greeting does not appear without it while the session loads.
  const [cachedName, setCachedName] = useState("");
  useEffect(() => { if (userId) setCachedName(readCachedName(userId)); }, [userId]);
  const firstName = greetingName({ status: sessionStatus, sessionName: session?.user?.name, cached: cachedName });
  useEffect(() => {
    if (userId && sessionStatus === "authenticated" && firstName) rememberName(userId, firstName);
  }, [userId, sessionStatus, firstName]);

  // Opens with what this device already has; the load below replaces it.
  const [opening] = useState(() => savedToday(userId));
  const [meals, setMeals] = useState<MealEntry[]>(opening?.meals ?? []);
  const [goals, setGoals] = useState<MacroGoals | null>(opening?.goals ?? null);
  const [tasks, setTasks] = useState<Task[]>(opening?.tasks ?? []);
  const [sessions, setSessions] = useState<WorkoutSession[]>(opening?.sessions ?? []);
  const [weights, setWeights] = useState<BodyWeightEntry[]>(opening?.weights ?? []);
  const [allMeals, setAllMeals] = useState<MealEntry[]>(opening?.allMeals ?? []);
  const [profile, setProfile] = useState<UserProfileDocument | null>(opening?.profile ?? null);
  // The plan's workouts and the workout left open on this device, for the workout card.
  const [templates, setTemplates] = useState<WorkoutTemplate[]>(() => (userId && saved.workoutTemplates(userId)) || []);
  const [openWorkout, setOpenWorkout] = useState<WorkoutDraft | null>(null);
  // What is on screen now, kept if a refresh fails.
  const shown = useRef<TodayBefore>(opening ?? {});
  const [loading, setLoading] = useState(!opening);
  const [outdated, setOutdated] = useState(false);
  // An earlier day's meals in full (with photos), read when that day is opened.
  const [pastDay, setPastDay] = useState<{ date: string; meals: MealEntry[] }>({ date: "", meals: [] });
  // Reads that failed on the last load; their numbers show as "–", never as 0.
  const [failed, setFailed] = useState<TodaySource[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [retrying, setRetrying] = useState(false);

  // "Today" is state so it can roll over at midnight (see the visibility effect below).
  const [today, setToday] = useState<string>(todayString());

  // Sprint 8.3 & 8.4: Reactive date selection across 7-day strip
  const [selectedDate, setSelectedDate] = useState<string>(todayString());
  const { rituals, toggleRitual } = useRituals(userId ?? "", selectedDate);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("All");

  // Recompute "today" when the app comes back to the foreground; refetch if the date changed.
  const todayRef = useRef(today);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "hidden") return;
      const now = todayString();
      if (now === todayRef.current) return;
      const previous = todayRef.current;
      todayRef.current = now;
      setToday(now);
      setSelectedDate((sel) => (sel === previous ? now : sel));
      setReloadKey((k) => k + 1);
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  // Kept apart from the main load: if the plan cannot be read, only the workout's name is missing.
  useEffect(() => {
    if (!userId || !firebaseUser || !isReady) return;
    let cancelled = false;
    getWorkoutTemplates(userId)
      .then((list) => { if (!cancelled) setTemplates(list); })
      .catch((err) => console.error("Couldn't load the workout plan for Today:", err));
    return () => { cancelled = true; };
  }, [userId, firebaseUser, isReady, reloadKey]);

  useEffect(() => {
    if (!userId) return;
    try {
      const draft = parseWorkoutDraft(window.localStorage.getItem(workoutDraftKey(userId)), { userId, today, now: Date.now() });
      setOpenWorkout(draft && hasDraftContent(draft) ? draft : null);
    } catch {
      setOpenWorkout(null); // storage unavailable
    }
  }, [userId, today]);

  // Load production data. allSettled: cards whose data loaded still render.
  useEffect(() => {
    if (!userId || !firebaseUser || !isReady) return;
    let cancelled = false;
    const tDay = todayString();
    if (reloadKey === 0 && !opening) setLoading(true);
    readSettled(["meals", "macroGoals", "tasks", "workouts", "bodyweight"], () => Promise.allSettled([
      getMeals(userId, tDay),
      getMacroGoals(userId),
      getAllTasks(userId),
      getWorkoutSessions(userId),
      getBodyWeightEntries(userId),
      getMealsSince(userId, historyStartDate()),
      getUserProfile(userId),
    ]))
      .then((results) => {
        if (cancelled) return;
        const { meals: m, goals: g, tasks: t, sessions: s, weights: w, allMeals: am, profile: p, failed: bad, outdated: old } =
          settleTodayLoad(results, shown.current);
        if (bad.length + old.length > 0) console.error("Some Today data failed to load:", [...bad, ...old]);
        shown.current = {
          ...(!bad.includes("meals") && { meals: m }), ...(!bad.includes("goals") && { goals: g }),
          ...(!bad.includes("tasks") && { tasks: t }), ...(!bad.includes("sessions") && { sessions: s }),
          ...(!bad.includes("weights") && { weights: w }), ...(!bad.includes("allMeals") && { allMeals: am }),
          ...(!bad.includes("profile") && { profile: p }),
        };
        setOutdated(old.length > 0);
        setMeals(m);
        setGoals(g);
        setTasks(t);
        setSessions(s);
        setWeights(w);
        setAllMeals(am);
        setProfile(p);
        setFailed(bad);

        // Keep Orbit AI context populated with actual user data (only from reads that succeeded)
        if (!bad.includes("tasks")) {
          setTaskContext({
            todayDate: tDay,
            pendingToday: t.filter((x: any) => x.status === "pending" && (!x.dueDate || x.dueDate <= tDay)).map((x: any) => ({ title: x.title, priority: x.priority })),
            completedToday: t.filter((x: any) => x.status === "completed" && x.completedAt && localDateString(new Date(x.completedAt)) === tDay).map((x: any) => ({ title: x.title, completedAt: x.completedAt })),
            overdue: t.filter((x: any) => x.status === "pending" && x.dueDate && x.dueDate < tDay).map((x: any) => ({ title: x.title, dueDate: x.dueDate })),
            totalPending: t.filter((x: any) => x.status === "pending").length,
          }, userId);
        }

        if (!bad.includes("meals") && !bad.includes("goals")) {
          const mealTotals = m.reduce(
            (acc: any, item: any) => ({
              calories: acc.calories + (item.macros?.calories || 0),
              proteinG: acc.proteinG + (item.macros?.proteinG || 0),
              carbsG: acc.carbsG + (item.macros?.carbsG || 0),
              fatG: acc.fatG + (item.macros?.fatG || 0),
            }),
            { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
          );

          setDietContext({
            date: tDay,
            meals: m.map((tm: any) => ({
              name: tm.name,
              calories: tm.macros?.calories || 0,
              proteinG: tm.macros?.proteinG || 0,
              carbsG: tm.macros?.carbsG || 0,
              fatG: tm.macros?.fatG || 0,
              fiberG: tm.macros?.fiberG,
            })),
            totals: mealTotals,
            goals: g ? { calories: g.calories, proteinG: g.proteinG, carbsG: g.carbsG, fatG: g.fatG } : null,
          }, userId);
        }

        if (!bad.includes("sessions") && !bad.includes("weights")) {
          setWorkoutContext({
            bodyWeightKg: w.length > 0 ? w[0].weightKg : undefined,
            recentSessions: s.map((sess: any) => ({
              date: sess.date,
              durationMinutes: sess.durationMinutes || 0,
              exercises: sess.exercises || [],
              cardio: sess.cardio || [],
              summary: sess.summary,
            })),
          }, userId);
        }
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setRetrying(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, firebaseUser, isReady, reloadKey]);

  // Photos for an earlier day. If this fails the dish photo is shown instead.
  useEffect(() => {
    if (!userId || !firebaseUser || !isReady || selectedDate === today) return;
    let cancelled = false;
    getMeals(userId, selectedDate)
      .then((list) => { if (!cancelled) setPastDay({ date: selectedDate, meals: list }); })
      .catch(() => { /* the day is already on screen without them */ });
    return () => { cancelled = true; };
  }, [userId, firebaseUser, isReady, selectedDate, today]);

  const retryLoad = useCallback(() => {
    setRetrying(true);
    setReloadKey((k) => k + 1);
  }, []);

  // Derived metrics for Selected Date (truthful zero-state defaults)
  const isSelectedDateToday = selectedDate === today;
  const unknown = useMemo(() => todayUnknowns(failed, isSelectedDateToday), [failed, isSelectedDateToday]);
  const selectedDayLabel = formatDayLong(selectedDate);

  const displayedMeals = useMemo(() => {
    const list = allMeals.length > 0
      ? mealsWithPhotos(
          allMeals.filter((m) => m.date === selectedDate),
          isSelectedDateToday ? meals : pastDay.date === selectedDate ? pastDay.meals : [],
        )
      : isSelectedDateToday ? meals : [];
    return [...list].sort((a, b) => a.createdAt - b.createdAt);
  }, [allMeals, meals, pastDay, selectedDate, isSelectedDateToday]);

  const displayedSession = useMemo(() => {
    return sessions.find((s) => s.date === selectedDate);
  }, [sessions, selectedDate]);

  const displayedTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (t.dueDate === selectedDate) return true;
      if (t.status === "completed" && t.completedAt && localDateString(new Date(t.completedAt)) === selectedDate) return true;
      if (isSelectedDateToday && (!t.dueDate || t.dueDate < selectedDate) && t.status === "pending") return true;
      return false;
    });
  }, [tasks, selectedDate, isSelectedDateToday]);

  // Active dates lookup set across workouts, meals, and tasks
  const activeDatesSet = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach((s) => {
      if (s.date) set.add(s.date);
    });
    tasks.forEach((t) => {
      if (t.status === "completed" && t.completedAt) {
        set.add(localDateString(new Date(t.completedAt)));
      }
    });
    allMeals.forEach((m) => {
      if (m.date) set.add(m.date);
    });
    return set;
    // `today` is a dependency so the set is rebuilt after a date rollover
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, tasks, allMeals, today]);

  // Real consecutive active streak days ("–" if any history read failed)
  const activeStreakDays = useMemo(() => computeStreak(activeDatesSet), [activeDatesSet]);
  const streakLabel = unknown.history ? UNKNOWN : `${activeStreakDays}d`;

  // All-time best streak. Home loads only recent meals, so the best is remembered on the
  // device and compared once with the full history, a few seconds after the page is up.
  const [bestEver, setBestEver] = useState(0);
  const windowBest = useMemo(() => longestRun(activeDatesSet), [activeDatesSet]);
  useEffect(() => {
    if (!userId || loading) return;
    const stored = readBestStreak(userId);
    const best = Math.max(stored.best, windowBest);
    if (best > stored.best) rememberBestStreak(userId, best, false);
    setBestEver(best);
    if (stored.checked || unknown.history) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fullHistoryBest(userId, Array.from(activeDatesSet))
        .then((n) => {
          rememberBestStreak(userId, n, true);
          if (!cancelled) setBestEver((b) => Math.max(b, n));
        })
        .catch(() => { /* tried again on the next visit */ });
    }, 3000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [userId, loading, windowBest, activeDatesSet, unknown.history]);

  // Real totals computed strictly from displayedMeals for selectedDate
  const totals = useMemo(() => {
    return displayedMeals.reduce(
      (acc, m) => ({
        cal: acc.cal + (m.macros?.calories || 0),
        p: acc.p + (m.macros?.proteinG || 0),
        c: acc.c + (m.macros?.carbsG || 0),
        f: acc.f + (m.macros?.fatG || 0),
      }),
      { cal: 0, p: 0, c: 0, f: 0 }
    );
  }, [displayedMeals]);

  // One shared default (lib/nutrition/goals.ts), labelled as such when the user has no goals.
  const goalIsDefault = !goals && !unknown.goals;
  // Health-sensitive with no saved goals: logged totals only, never the default as a target.
  const showTargets = showCalorieTargets({
    goals, healthSensitive: isHealthSensitive(profile), profileFailed: failed.includes("profile"),
  });
  const loggedWhen = isSelectedDateToday ? "logged today" : "logged that day";
  const calorieGoal = goals?.calories ?? DEFAULT_MACRO_GOALS.calories;
  const loggedCalories = Math.round(totals.cal);
  const remainingCalories = Math.max(0, calorieGoal - loggedCalories);
  const caloriePct = unknown.meals || unknown.goals
    ? 0
    : Math.min(100, Math.round((loggedCalories / Math.max(calorieGoal, 1)) * 100));

  const targetProtein = goals?.proteinG ?? DEFAULT_MACRO_GOALS.proteinG;
  const loggedProtein = Math.round(totals.p);
  const proteinRemaining = Math.max(0, targetProtein - loggedProtein);
  const proteinPct = unknown.meals || unknown.goals
    ? 0
    : Math.min(100, Math.round((loggedProtein / Math.max(targetProtein, 1)) * 100));

  const loggedCarbs = Math.round(totals.c);
  const loggedFat = Math.round(totals.f);

  // Display strings: "–" when the data behind them failed to load
  const caloriesShown = shownNumber(loggedCalories, unknown.meals);
  const calorieGoalShown = shownNumber(calorieGoal, unknown.goals);
  const proteinShown = shownNumber(loggedProtein, unknown.meals);
  const proteinGoalShown = shownNumber(targetProtein, unknown.goals);
  const pctShown = (pct: number) => (unknown.meals || unknown.goals ? UNKNOWN : `${pct}%`);

  const proteinStatusLabel = useMemo(() => {
    if (unknown.meals || unknown.goals) return "Couldn't load";
    if (loggedProtein === 0) return "Log a meal to track protein";
    if (loggedProtein >= targetProtein) return "✓ Daily protein target hit!";
    return `${proteinRemaining}g away from goal`;
  }, [unknown.meals, unknown.goals, loggedProtein, targetProtein, proteinRemaining]);

  // Workout details with strict sanitization
  const isWorkoutCompleted = !!displayedSession;
  const upNext = useMemo(() => {
    if (unknown.sessions || isWorkoutCompleted || !isSelectedDateToday) return null;
    const { assignedTemplates } = partitionWorkoutTemplates({
      userTemplates: templates, systemPresets: [], assignedRoutine: profile?.workoutPlanAssignment, userId,
    });
    return homeWorkout({ plan: assignedTemplates, sessions, draft: openWorkout, today: todayString() });
  }, [unknown.sessions, isWorkoutCompleted, isSelectedDateToday, templates, profile, userId, sessions, openWorkout]);
  // The workout itself in the picture: the one done, or the one to do.
  const workoutCover = useMemo(() => {
    if (displayedSession) return workoutPhoto(displayedSession as any).src;
    return upNext ? workoutPhoto({ name: upNext.title, exercises: upNext.exercises }).src : null;
  }, [displayedSession, upNext]);
  const todayWorkoutTitle = useMemo(() => {
    if (unknown.sessions) return "Workout";
    if (isWorkoutCompleted && displayedSession) {
      return workoutName(displayedSession);
    }
    return upNext?.title ?? "Choose a workout";
  }, [unknown.sessions, isWorkoutCompleted, displayedSession, upNext]);

  const todayWorkoutSubtitle = useMemo(() => {
    if (unknown.sessions) return "Couldn't load your workouts.";
    if (isWorkoutCompleted && displayedSession) {
      const count = displayedSession.exercises?.length || 0;
      const kcal = extractOrComputeWorkoutCalories(displayedSession as any);
      const parts = ["✓ Session complete"];
      if (kcal > 0) parts.push(`≈ ${kcal} kcal`);
      if (count > 0) parts.push(`${count} ${count === 1 ? "exercise" : "exercises"}`);
      return parts.join(" · ");
    }
    return upNext?.subtitle ?? "Choose a saved routine or build your own in Train.";
  }, [unknown.sessions, isWorkoutCompleted, displayedSession, upNext]);

  // Only show a duration that was actually recorded
  const workoutMetaText = unknown.sessions
    ? "WORKOUT"
    : isWorkoutCompleted && displayedSession
    ? (displayedSession.durationMinutes ? `DONE · ${displayedSession.durationMinutes} MIN` : "DONE")
    : upNext?.kind === "continue"
    ? "IN PROGRESS"
    : "UP NEXT";
  const workoutHref = upNext?.href ?? "/dashboard/workout";

  // Daily note: only sentences computed from the user's own log (null hides the card)
  const note = showTargets
    ? dailyNote({
        loggedProtein,
        targetProtein,
        goalIsDefault,
        isToday: isSelectedDateToday,
        mealsUnknown: unknown.meals,
        goalsUnknown: unknown.goals,
      })
    : unknown.meals ? null : loggedProteinNote(loggedProtein, isSelectedDateToday);

  // Rhythm timeline items built strictly from real user data
  const rhythmItems = useMemo<RhythmItem[]>(() => {
    const items: RhythmItem[] = [];

    // Real Meals
    if (timelineFilter === "All" || timelineFilter === "Meals") {
      displayedMeals.forEach((m) => {
        items.push({
          type: "meal",
          id: m.id || `${m.name}_${m.createdAt}`,
          name: m.name,
          calories: m.macros?.calories || 0,
          protein: m.macros?.proteinG || 0,
          timeStr: m.createdAt
            ? new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : "FUEL",
          photoUrl: (m as any).photoUrl || (m as any).imageUrl,
        });
      });
    }

    // Real Workout
    if (timelineFilter === "All" || timelineFilter === "Workouts") {
      if (displayedSession) {
        items.push({
          type: "workout",
          id: displayedSession.id || `session_${displayedSession.date}`,
          title: workoutName(displayedSession),
          photo: workoutPhoto(displayedSession as any).src,
          subtitle: (() => {
            const n = displayedSession.exercises?.length || 0;
            return n > 0 ? `Completed · ${n} ${n === 1 ? "exercise" : "exercises"} logged` : "Completed";
          })(),
          duration: displayedSession.durationMinutes || undefined,
          caloriesBurned: extractOrComputeWorkoutCalories(displayedSession as any),
        });
      }
    }

    // Real Tasks
    if (timelineFilter === "All" || timelineFilter === "Tasks") {
      displayedTasks.forEach((t) => {
        items.push({
          type: "task",
          id: t.id,
          title: t.title,
          description: t.description,
          status: t.status,
          priority: t.priority,
          dueDate: t.dueDate,
        });
      });
    }

    return items;
  }, [displayedMeals, displayedSession, displayedTasks, timelineFilter]);

  // Which of the three daily areas have something logged (shown as Meal · Workout · Task)
  const rhythmAreas = [
    { label: "Meal", done: displayedMeals.length > 0, unknown: unknown.meals },
    { label: "Workout", done: !!displayedSession, unknown: unknown.sessions },
    { label: "Task", done: displayedTasks.some((t) => t.status === "completed"), unknown: unknown.tasks },
  ];
  const rhythmTitle = isSelectedDateToday ? "TODAY'S RHYTHM" : selectedDayLabel.toUpperCase();
  const rhythmUnknown = unknown.meals || unknown.sessions || unknown.tasks;

  // Weekly consistency & dates (rebuilt when the date rolls over)
  const weekDays = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    return weekDatesFor(new Date(y, m - 1, d));
  }, [today]);

  // Toggle task completion inline (optimistic; rolls back with a toast on failure)
  const togglingRef = useRef<Set<string>>(new Set());
  const handleToggleTask = async (taskId: string, currentStatus: string) => {
    if (togglingRef.current.has(taskId)) return;
    togglingRef.current.add(taskId);
    const previous = tasks.find((t) => t.id === taskId);
    const isNowCompleted = currentStatus !== "completed";
    const completedAt = isNowCompleted ? Date.now() : undefined;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: isNowCompleted ? "completed" : "pending",
              completedAt,
            }
          : t
      )
    );
    try {
      await updateTask(taskId, {
        status: isNowCompleted ? "completed" : "pending",
        completedAt,
      });
    } catch {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId && previous ? { ...t, status: previous.status, completedAt: previous.completedAt } : t
        )
      );
      toast(
        `Couldn't update "${previous?.title ?? "task"}". Check your connection and try again.`,
        "error"
      );
    } finally {
      togglingRef.current.delete(taskId);
    }
  };

  const taskToggleLabel = (title: string, status: string) =>
    status === "completed" ? `Mark "${title}" as not done` : `Mark "${title}" as done`;

  if (loading) {
    return <TodayPageSkeleton />;
  }

  return (
    <div className="w-full max-w-none mx-auto px-0 sm:px-2 pt-2 pb-8 animate-fade-in">
      {/* Load failure: say so (with Retry) instead of showing zeros */}
      {(unknown.any || outdated) && (
        <div role="alert" className="max-w-md lg:max-w-none mx-auto mb-4 bg-[#FDF2F0] dark:bg-[#2A1816] border border-[#E05A47]/25 rounded-[20px] p-4 flex items-center gap-3">
          <AlertTriangle aria-hidden="true" className="w-5 h-5 text-[#B8432F] shrink-0" />
          <p className="flex-1 min-w-0 text-sm text-[#1C1917] dark:text-[#F4F1EA]">
            {unknown.any
              ? <>Couldn&apos;t load all of today. Check your connection. Numbers we couldn&apos;t load show as &ldquo;–&rdquo;.</>
              : <>Couldn&apos;t refresh today. This is what was last saved on this device.</>}
          </p>
          <button
            type="button"
            onClick={retryLoad}
            disabled={retrying}
            className={cn(buttonClass({ variant: "accent" }), "shrink-0")}
          >
            <RotateCw aria-hidden="true" className={cn("w-3.5 h-3.5", retrying && "animate-spin")} />
            <span>{retrying ? "Retrying…" : "Retry"}</span>
          </button>
        </div>
      )}
      {/* ──────────────────────────────────────────────────────────────────────────
         MOBILE FLOW (< 1024px) — Clean Responsive Bento with Collapsible Secondary Trends
         ────────────────────────────────────────────────────────────────────────── */}
      <div className="lg:hidden space-y-5 max-w-md mx-auto">
        {/* Section 1: Greeting Header & 7-Day Week Capsule Strip */}
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] font-sans">
                <span className="w-1.5 h-1.5 rounded-full bg-[#2D6A4F]" />
                <span>{formatDateEyebrow()}</span>
              </div>
              <div className="flex items-center gap-2">
                {!isSelectedDateToday && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(todayString())}
                    className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#C94A38]/10 text-[#B8432F] hover:bg-[#C94A38]/20 press cursor-pointer"
                  >
                    Jump to Today
                  </button>
                )}
                <div className="bg-[#EFECE4] dark:bg-[#1C221E] border border-[#1C1917]/[0.06] dark:border-white/[0.08] rounded-full px-2.5 py-0.5 inline-flex items-center gap-1 text-xs font-bold text-[#1C1917] dark:text-[#F4F1EA] shrink-0">
                  <span className="sr-only">Streak:</span>
                  <span aria-hidden="true">🔥</span>
                  <span>{streakLabel}</span>
                </div>
              </div>
            </div>
            <h1 className="font-serif font-normal text-[1.6rem] sm:text-3xl leading-tight tracking-tight text-[#1C1917] dark:text-[#F4F1EA] mt-1">
              {getGreetingPrefix()}
              {firstName && (
                <>
                  ,{" "}
                  <span className="italic text-[#2D6A4F] dark:text-[#6EE7B7] font-normal">{firstName}</span>
                </>
              )}
            </h1>
          </div>

          {/* Interactive 7-Day Week Strip */}
          <div className="grid grid-cols-7 gap-2 mt-4">
            {weekDays.map((day) => {
              const isSelected = day.dateStr === selectedDate;
              const isActive = activeDatesSet.has(day.dateStr);

              return (
                <button
                  key={day.dateStr}
                  type="button"
                  onClick={() => setSelectedDate(day.dateStr)}
                  aria-pressed={isSelected}
                  aria-label={`${day.fullLabel}${day.isToday ? " (today)" : ""}${isActive ? ", activity logged" : ""}`}
                  className={cn(
                    "press rounded-[20px] py-3 flex flex-col items-center justify-between cursor-pointer",
                    isSelected
                      ? "bg-[#191D1A] text-[#FCFBF9] shadow-[0_10px_24px_rgba(25,29,26,0.22)] ring-2 ring-[#2D6A4F]"
                      : "bg-[#FCFBF9] dark:bg-[#141916] text-[#1C1917] dark:text-[#F4F1EA] border border-[#1C1917]/[0.05] dark:border-white/[0.06] shadow-2xs [@media(hover:hover)]:hover:bg-[#F6F3EC] dark:[@media(hover:hover)]:hover:bg-[#1C221E]"
                  )}
                >
                  <span className={cn("text-xs font-semibold uppercase", isSelected ? "text-stone-400" : "text-[#6B645A]")}>
                    {day.label}
                  </span>
                  <span className={cn("text-sm font-bold my-1 tabular-nums", isSelected ? "text-white underline underline-offset-4 decoration-2" : "text-[#1C1917] dark:text-[#F4F1EA]")}>
                    {day.dayNum}
                  </span>
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      day.isToday ? "bg-[#C94A38]" : isActive ? "bg-[#2D6A4F]" : "bg-transparent"
                    )}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: Mobile Bento Grid */}
        <div className="grid grid-cols-12 gap-3 items-stretch">
          {/* Left Column (col-span-7) — Compact Workout Card */}
          <div className={cn(cardClass({ tone: "ink", size: "md" }), "col-span-7 min-h-[244px] flex flex-col justify-between p-4 text-[#FCFBF9] overflow-hidden relative")}>
            {workoutCover && <WorkoutCover src={workoutCover} />}
            <div
              className="absolute -bottom-10 -right-10 w-48 h-48 rounded-full pointer-events-none"
              style={{
                background: "radial-gradient(circle at 85% 85%, rgba(45,106,79,0.28), transparent 65%)",
              }}
            />
            <div className="bg-white/[0.08] border border-white/[0.08] rounded-full px-2.5 py-1 inline-flex items-center gap-1.5 w-fit relative z-10 shrink-0 whitespace-nowrap" data-on-photo={Boolean(workoutCover)}>
              <Clock className="w-3 h-3 text-[#B8432F]" />
              <span className="text-xs font-bold tracking-wider uppercase text-stone-200">
                {workoutMetaText}
              </span>
            </div>
            <div className={cn("relative z-10 py-1", workoutCover ? "mt-auto pt-12 pb-3" : "my-auto")}>
              <h2 className="font-sans font-bold text-lg leading-snug text-white line-clamp-2">
                {todayWorkoutTitle}
              </h2>
              <p className="text-xs text-stone-200 mt-1 line-clamp-2 leading-relaxed">
                {todayWorkoutSubtitle}
              </p>
            </div>
            <Link
              href={workoutHref}
              className="w-full min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shadow-md transition-all relative z-10"
            >
              <span>{isWorkoutCompleted ? "View Summary" : upNext?.cta ?? "Start Session"}</span>
              <span aria-hidden="true" className="text-xs">▷</span>
            </Link>
          </div>

          {/* Right Column (col-span-5) — Calorie Ring + Protein */}
          <div className="col-span-5 flex flex-col gap-3 min-h-[244px]">
            <Link
              href="/dashboard/diet"
              className={cn(cardClass({ size: "md", interactive: true }), "flex-1 p-3 flex flex-col items-center justify-center text-center overflow-hidden group")}
            >
              <div className={cn("w-11 h-11 relative flex items-center justify-center shrink-0", !showTargets && "rounded-full bg-[#EFECE4] dark:bg-[#1E2621]")}>
                {showTargets && <svg className="w-11 h-11 -rotate-90 transform" viewBox="0 0 44 44">
                  <circle cx="22" cy="22" r={17} stroke="#EFECE4" strokeWidth="4" fill="none" className="dark:stroke-[#1E2621]" />
                  <circle
                    cx="22"
                    cy="22"
                    r={17}
                    stroke="#E05A47"
                    strokeWidth="4"
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={2 * Math.PI * 17}
                    strokeDashoffset={2 * Math.PI * 17 * (1 - caloriePct / 100)}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>}
                <div className="absolute inset-0 flex items-center justify-center">
                  <Flame className="w-3.5 h-3.5 text-[#B8432F] fill-[#E05A47]" />
                </div>
              </div>
              <div className="text-xs font-bold text-[#1C1917] dark:text-[#F4F1EA] mt-1.5 whitespace-nowrap">
                {caloriesShown}{" "}
                <span className="font-serif italic font-normal text-xs text-[#6B645A]">kcal</span>
              </div>
              {unknown.meals || (unknown.goals && showTargets) ? (
                <div className="text-xs text-[#6B645A] whitespace-nowrap mt-0.5">Couldn&apos;t load</div>
              ) : loggedCalories === 0 ? (
                <div className="text-xs text-[#6B645A] whitespace-nowrap mt-0.5">No meals yet</div>
              ) : !showTargets ? (
                <div className="text-xs text-[#6B645A] whitespace-nowrap mt-0.5">{loggedWhen}</div>
              ) : (
                <div className="text-xs text-[#6B645A] whitespace-nowrap mt-0.5">{remainingCalories.toLocaleString()} kcal left</div>
              )}
              {showTargets && goalIsDefault && (
                <div className="text-xs text-[#6B645A] whitespace-nowrap">of default {calorieGoal.toLocaleString()}</div>
              )}
            </Link>

            <Link
              href="/dashboard/diet"
              className={cn(cardClass({ size: "md", interactive: true }), "flex-1 p-3 flex flex-col justify-between overflow-hidden")}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider uppercase text-[#6B645A]">PROTEIN</span>
                {showTargets && (
                  <span className="bg-[#E0F2E9] dark:bg-[#132B20] text-[#2D6A4F] dark:text-[#34D399] text-xs font-bold px-1.5 py-0.5 rounded-full">
                    {pctShown(proteinPct)}
                  </span>
                )}
              </div>
              <div className="text-xs font-bold text-[#1C1917] dark:text-[#F4F1EA] whitespace-nowrap mt-1">
                {showTargets ? (
                  <>{proteinShown} <span className="font-normal text-xs text-[#6B645A]">/ {proteinGoalShown}g{goalIsDefault ? " default" : ""}</span></>
                ) : (
                  <>{proteinShown}g</>
                )}
              </div>
              {showTargets && (
                <div className="w-full h-1.5 bg-[#EFECE4] dark:bg-[#1E2621] rounded-full overflow-hidden my-1">
                  <div
                    className="h-full bg-[#2D6A4F] dark:bg-[#34D399] rounded-full transition-all duration-700 ease-out"
                    style={{ width: `${proteinPct}%` }}
                  />
                </div>
              )}
              <div className="text-xs font-medium text-[#2D6A4F] dark:text-[#34D399] truncate">{showTargets ? proteinStatusLabel : unknown.meals ? "Couldn't load" : loggedWhen}</div>
            </Link>
          </div>
        </div>

        {/* Steps for the selected day (watch sync or typed in) */}
        <StepsCard date={selectedDate} isToday={isSelectedDateToday} userId={userId} />

        {/* Water for the selected day (tap to add, or ask Orbit) */}
        <WaterCard date={selectedDate} isToday={isSelectedDateToday} userId={userId} />

        {/* Section 3: Daily note (computed from the user's log only) */}
        {note && (
        <div className={cn(cardClass({ tone: "muted", size: "md" }), "p-4 flex items-center gap-3.5")}>
          <div className="w-10 h-10 rounded-full bg-[#FADCD5]/80 dark:bg-[#C94A38]/20 text-[#B8432F] flex items-center justify-center shrink-0">
            <Sparkles aria-hidden="true" className="w-4 h-4 fill-current" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold tracking-[0.15em] uppercase text-[#6B645A]">DAILY NOTE</div>
            <p className="text-xs text-[#1C1917] dark:text-[#F4F1EA] leading-relaxed mt-0.5">
              {note}
            </p>
          </div>
        </div>
        )}

        {/* Section 4: Today's Rhythm Feed */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-[0.15em] uppercase text-[#6B645A]">{rhythmTitle}</h2>
            <RhythmAreas areas={rhythmAreas} />
          </div>

          {rhythmItems.length === 0 && rhythmUnknown ? (
            <p role="status" className={cn(cardClass({ size: "md" }), "p-5 text-center text-xs text-[#6B645A] dark:text-[#9CA39E]")}>
              Couldn&apos;t load this day&apos;s meals, workouts and tasks. Use Retry above.
            </p>
          ) : rhythmItems.length === 0 ? (
            <div className={cn(cardClass({ tone: "dashed", size: "md" }), "p-5 text-center")}>
              <div className="w-10 h-10 rounded-2xl bg-[#EFECE4] dark:bg-[#1E2621] text-[#2D6A4F] dark:text-[#34D399] flex items-center justify-center mx-auto mb-2.5">
                <Sparkles className="w-5 h-5 fill-current" />
              </div>
              <h4 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA]">
                No activities logged yet for this day
              </h4>
              <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] mt-1 leading-relaxed">
                Set the tone for your day by logging a meal, starting your workout, or scheduling a priority focus block.
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2 mt-4">
                <Link
                  href="/dashboard/diet"
                  className="w-full sm:w-auto px-3.5 py-2 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white font-semibold text-xs text-center shadow-xs inline-flex items-center justify-center gap-1"
                >
                  <Utensils className="w-3.5 h-3.5" />
                  <span>+ Log First Meal</span>
                </Link>
                <Link
                  href="/dashboard/workout"
                  className="w-full sm:w-auto px-3.5 py-2 rounded-full bg-[#191D1A] dark:bg-[#2D6A4F] text-white font-semibold text-xs text-center shadow-xs inline-flex items-center justify-center gap-1"
                >
                  <Dumbbell className="w-3.5 h-3.5" />
                  <span>+ Start Workout</span>
                </Link>
                <Link
                  href="/dashboard/tasks"
                  className="w-full sm:w-auto px-3.5 py-2 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] text-[#1C1917] dark:text-[#F4F1EA] font-semibold text-xs text-center border border-[#1C1917]/10 dark:border-white/10 inline-flex items-center justify-center gap-1"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>+ Add Task</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="relative">
              {/* Dynamic Animated Timeline Beam */}
              <div
                className="absolute left-4 -translate-x-1/2 w-[3px] rounded-full overflow-hidden z-0 pointer-events-none"
                style={{
                  top: "24px",
                  bottom: "24px",
                  background: "linear-gradient(180deg, #2D6A4F 0%, #D97706 45%, #E05A47 100%)",
                  boxShadow: "0 0 8px rgba(45, 106, 79, 0.35)",
                }}
              >
                <div
                  className="w-full h-24 rounded-full animate-timeline-beam"
                  style={{
                    background: "linear-gradient(180deg, transparent 0%, #FFFFFF 50%, #2D6A4F 100%)",
                    opacity: 0.95,
                  }}
                />
              </div>

              <div className="space-y-3">
                {rhythmItems.map((item) => {
                  if (item.type === "meal") {
                    return (
                      <div key={`m_${item.id}`} className="relative z-10 flex items-center gap-3">
                        <div className="w-8 flex items-center justify-center shrink-0">
                          <div className="w-6 h-6 rounded-full bg-[#2D6A4F] text-white ring-4 ring-[#F6F3EC] dark:ring-[#0A0D0B] flex items-center justify-center shadow-xs">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        </div>
                        <div className={cn(cardClass({ size: "sm" }), "flex-1 p-3.5 flex items-center justify-between gap-3 min-w-0 overflow-hidden")}>
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <MealPhoto name={item.name} storedUrl={item.photoUrl} className="w-11 h-11 rounded-2xl" />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-mono uppercase text-[#2D6A4F] dark:text-[#34D399] font-bold truncate">
                                {item.timeStr} · FUEL
                              </div>
                              <h4 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA] truncate mt-0.5">{item.name}</h4>
                              <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] truncate mt-0.5">Logged · {item.calories} kcal · {item.protein}g P</p>
                            </div>
                          </div>
                          <div className="shrink-0 text-[#2D6A4F] dark:text-[#34D399]"><CheckCircle2 className="w-5 h-5" /></div>
                        </div>
                      </div>
                    );
                  }
                  if (item.type === "workout") {
                    return (
                      <div key={`w_${item.id}`} className="relative z-10 flex items-center gap-3">
                        <div className="w-8 flex items-center justify-center shrink-0">
                          <div className="w-6 h-6 rounded-full bg-[#C94A38] text-white ring-4 ring-[#F6F3EC] dark:ring-[#0A0D0B] flex items-center justify-center shadow-xs">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        </div>
                        <div className={cn(cardClass({ size: "sm" }), "flex-1 p-3.5 flex items-center justify-between gap-3 min-w-0 overflow-hidden")}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.photo} alt="" loading="lazy" className="w-11 h-11 rounded-2xl object-cover shrink-0 bg-[#191D1A]" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold tracking-wider uppercase text-[#B8432F] truncate">
                              {item.duration ? `${item.duration} MIN · ` : ""}TRAINING
                            </div>
                            <h4 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA] truncate mt-0.5">{item.title}</h4>
                            <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] truncate mt-0.5">{item.subtitle}{item.caloriesBurned > 0 ? ` · ≈ ${item.caloriesBurned} kcal` : ""}</p>
                          </div>
                          <Link
                            href="/dashboard/workout"
                            aria-label={`Open ${item.title} in Train`}
                            className="shrink-0 min-h-11 min-w-11 -m-3 flex items-center justify-center text-[#2D6A4F] dark:text-[#34D399]"
                          >
                            <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
                          </Link>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={`t_${item.id}`} className="relative z-10 flex items-center gap-3">
                      <div className="w-8 flex items-center justify-center shrink-0">
                        <div className="w-6 h-6 rounded-full bg-[#191D1A] dark:bg-[#2D6A4F] ring-4 ring-[#F6F3EC] dark:ring-[#0A0D0B] flex items-center justify-center shadow-xs">
                          {item.status === "completed" ? (
                            <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                          ) : (
                            <span className="w-2 h-2 rounded-full bg-[#C94A38]" />
                          )}
                        </div>
                      </div>
                      <div className={cn(cardClass({ size: "sm" }), "flex-1 p-3.5 flex items-center justify-between gap-3 min-w-0 overflow-hidden")}>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold tracking-wider uppercase text-[#B8432F] flex items-center gap-1 truncate">
                            <span>TASK</span>
                            <span aria-hidden="true" className="text-xs">●</span>
                          </div>
                          <h4 className={cn("text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA] truncate mt-0.5", item.status === "completed" && "line-through text-stone-400")}>
                            {item.title}
                          </h4>
                          {item.description && (
                            <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] truncate mt-0.5">{item.description}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleTask(item.id, item.status)}
                          aria-label={taskToggleLabel(item.title, item.status)}
                          aria-pressed={item.status === "completed"}
                          className="min-w-11 min-h-11 -m-2 flex items-center justify-center cursor-pointer shrink-0 group/tick"
                        >
                          <span className="w-7 h-7 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] group-hover/tick:bg-[#C94A38]/15 text-[#1C1917] dark:text-[#F4F1EA] flex items-center justify-center transition-colors">
                            {item.status === "completed" ? (
                              <Check aria-hidden="true" className="w-3.5 h-3.5 text-[#2D6A4F] stroke-[3]" />
                            ) : (
                              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-stone-400" />
                            )}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Section 5 & 6: Weekly Momentum & Streak Consistency (Always Visible) */}
        <div className="space-y-4 pt-2">
          <ProgressTrendChart sessions={sessions} tasks={tasks} allMeals={allMeals} goals={goals} showTarget={showTargets} unavailable={unknown.history} />
          <ConsistencyHeatmap sessions={sessions} tasks={tasks} allMeals={allMeals} streakDays={activeStreakDays} bestEver={bestEver} unavailable={unknown.history} />
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────
         DESKTOP FLOW (lg: 1024px+) — 12-Column Responsive Studio Architecture
         ────────────────────────────────────────────────────────────────────────── */}
      <div className="hidden lg:grid grid-cols-12 gap-6 items-start">
        {/* ── LEFT 8 COLUMNS: Main Studio Flow ── */}
        <div className="col-span-8 space-y-6">
          {/* 1. Top Greeting + 7-Day Calendar Row */}
          <div className={cn(cardClass({ size: "lg" }), "p-6")}>
            {/* Dedicated Top Eyebrow Row: Streak Pill Cleanly Positioned in Top-Right */}
            <div className="flex items-center justify-between gap-4 mb-4 pb-3 border-b border-[#1C1917]/[0.05] dark:border-white/[0.06]">
              <span className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase text-[#57534E] dark:text-[#9CA39E] whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-[#2D6A4F] dark:bg-[#34D399]" />
                {formatDateEyebrow()}
              </span>
              <div className="flex items-center gap-2">
                {!isSelectedDateToday && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(todayString())}
                    className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#C94A38]/10 text-[#B8432F] hover:bg-[#C94A38]/20 press cursor-pointer"
                  >
                    Jump to Today
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 bg-[#EFECE4] dark:bg-[#1C221E] text-[#1C1917] dark:text-[#F4F1EA] border border-[#1C1917]/[0.06] dark:border-white/[0.08] shadow-xs">
                  <span aria-hidden="true">🔥</span> {streakLabel} streak
                </span>
              </div>
            </div>

            <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-6">
              <div className="flex-1 min-w-0">
                <h1 className="font-serif font-normal text-3xl leading-tight tracking-tight text-[#1C1917] dark:text-[#F4F1EA]">
                  {getGreetingPrefix()}
                  {firstName && (
                    <>
                      ,{" "}
                      <span className="italic text-[#2D6A4F] dark:text-[#6EE7B7]">{firstName}</span>
                    </>
                  )}
                </h1>
                <p className="text-xs text-[#57534E] dark:text-[#9CA39E] mt-1">
                  Your meals, movement and plans for {isSelectedDateToday ? "today" : selectedDayLabel}
                </p>
              </div>

              {/* Horizontal 7-Day Week Strip */}
              <div className="grid grid-cols-7 gap-2 xl:w-[380px] shrink-0">
                {weekDays.map((day) => {
                  const isSelected = day.dateStr === selectedDate;
                  const isActive = activeDatesSet.has(day.dateStr);

                  return (
                    <button
                      key={day.dateStr}
                      type="button"
                      onClick={() => setSelectedDate(day.dateStr)}
                      aria-pressed={isSelected}
                      aria-label={`${day.fullLabel}${day.isToday ? " (today)" : ""}${isActive ? ", activity logged" : ""}`}
                      className={cn(
                        "rounded-[20px] py-3 flex flex-col items-center justify-between transition-all cursor-pointer",
                        isSelected
                          ? "bg-[#191D1A] text-[#FCFBF9] shadow-[0_8px_20px_rgba(25,29,26,0.25)] ring-2 ring-[#2D6A4F]"
                          : "bg-[#F6F3EC] dark:bg-[#1C221E] text-[#1C1917] dark:text-[#F4F1EA] border border-[#1C1917]/[0.05] dark:border-white/[0.06] [@media(hover:hover)]:hover:bg-[#EFECE4] dark:[@media(hover:hover)]:hover:bg-[#232B26]"
                      )}
                    >
                      <span className={cn("text-xs font-semibold uppercase", isSelected ? "text-stone-400" : "text-[#6B645A]")}>
                        {day.label}
                      </span>
                      <span className={cn("text-sm font-bold my-0.5 tabular-nums", isSelected ? "text-white underline underline-offset-4 decoration-2" : "text-[#1C1917] dark:text-[#F4F1EA]")}>
                        {day.dayNum}
                      </span>
                      <span
                        className={cn(
                          "w-1.5 h-1.5 rounded-full",
                          day.isToday ? "bg-[#C94A38]" : isActive ? "bg-[#2D6A4F]" : "bg-transparent"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. 2-Column Hero Row (Training Split Card + Calorie/Protein Stack) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left Card: Dark #191D1A Training Split Card */}
            <div className={cn(cardClass({ tone: "ink", size: "lg" }), "text-[#FCFBF9] p-6 flex flex-col justify-between relative overflow-hidden min-h-[290px]")}>
              {workoutCover && <WorkoutCover src={workoutCover} />}
              <div
                className="absolute -bottom-12 -right-12 w-56 h-56 rounded-full pointer-events-none"
                style={{
                  background: "radial-gradient(circle at 85% 85%, rgba(45,106,79,0.32), transparent 70%)",
                }}
              />
              <div className="relative z-10 flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <div className="bg-white/[0.08] border border-white/[0.08] rounded-full px-3 py-1 inline-flex items-center gap-1.5 whitespace-nowrap" data-on-photo={Boolean(workoutCover)}>
                    <Clock className="w-3.5 h-3.5 text-[#B8432F]" />
                    <span className="text-xs font-bold tracking-wider uppercase text-stone-200">
                      {workoutMetaText}
                    </span>
                  </div>
                  <span className="text-xs text-stone-200 font-medium truncate" data-on-photo={Boolean(workoutCover)}>{profile?.workoutPlanAssignment?.planName || "Your routine"}</span>
                </div>

                <h2 className={cn("font-serif text-2xl text-white leading-snug", workoutCover ? "mt-auto pt-20" : "mt-4")}>
                  {todayWorkoutTitle}
                </h2>
                <p className="text-xs text-stone-200 mt-1 leading-relaxed">
                  {todayWorkoutSubtitle}
                </p>

                {/* Movement Pills */}
                {isWorkoutCompleted && displayedSession?.exercises && displayedSession.exercises.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-3.5">
                    {displayedSession.exercises.slice(0, 4).map((ex: any, idx: number) => (
                      <span
                        key={idx}
                        className="bg-white/[0.08] text-stone-300 rounded-full px-2.5 py-0.5 text-xs font-medium"
                      >
                        {ex.name || `Movement ${idx + 1}`}
                      </span>
                    ))}
                  </div>
                ) : !upNext ? (
                  <div className="flex flex-wrap gap-1.5 mt-3.5">
                    <span className="text-xs text-stone-300">Your saved routines are available in Train.</span>
                  </div>
                ) : null}
              </div>

              <Link
                href={workoutHref}
                className="w-full min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-3 px-4 text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98] mt-4 relative z-10"
              >
                <span>{isWorkoutCompleted ? "Review Completed Session" : upNext?.cta ?? "Start Session"}</span>
                <span aria-hidden="true" className="text-xs">▷</span>
              </Link>
            </div>

            {/* Right Stack: Calorie Budget & Protein Synthesis */}
            <div className="flex flex-col gap-4">
              {/* Top Alabaster Card: DAILY CALORIE BUDGET */}
              <Link
                href="/dashboard/diet"
                className={cn(cardClass({ size: "md", interactive: true }), "p-5 flex items-center justify-between gap-4 group")}
              >
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] block">
                    {showTargets ? "DAILY CALORIE BUDGET" : "CALORIES"}
                  </span>
                  <div className="text-2xl font-bold text-[#1C1917] dark:text-[#F4F1EA] mt-1">
                    {caloriesShown}{" "}
                    <span className="font-serif italic font-normal text-sm text-[#6B645A]">
                      {showTargets ? <>/ {calorieGoalShown} kcal{goalIsDefault ? " (default goal)" : ""}</> : <>kcal {loggedWhen}</>}
                    </span>
                  </div>
                  {unknown.meals || (unknown.goals && showTargets) ? (
                    <p className="text-xs text-[#6B645A] mt-0.5">Couldn&apos;t load your meals.</p>
                  ) : loggedCalories === 0 ? (
                    <p className="text-xs text-[#6B645A] mt-0.5">No meals logged yet</p>
                  ) : !showTargets ? null : (
                    <p className="text-xs text-[#2D6A4F] dark:text-[#34D399] font-semibold mt-0.5">
                      {remainingCalories.toLocaleString()} kcal remaining
                    </p>
                  )}

                  <div className="flex items-center gap-2 mt-2.5">
                    <span className="bg-[#EFECE4] dark:bg-[#1E2621] text-[#1C1917] dark:text-[#F4F1EA] rounded-md px-2 py-0.5 text-xs font-bold">
                      P: {proteinShown}g
                    </span>
                    <span className="bg-[#EFECE4] dark:bg-[#1E2621] text-[#57534E] dark:text-[#9CA39E] rounded-md px-2 py-0.5 text-xs font-medium">
                      C: {shownNumber(loggedCarbs, unknown.meals)}g
                    </span>
                    <span className="bg-[#EFECE4] dark:bg-[#1E2621] text-[#57534E] dark:text-[#9CA39E] rounded-md px-2 py-0.5 text-xs font-medium">
                      F: {shownNumber(loggedFat, unknown.meals)}g
                    </span>
                  </div>
                </div>

                {/* Progress Ring (only against a target) */}
                {showTargets && <div className="w-16 h-16 relative flex items-center justify-center shrink-0">
                  <svg className="w-16 h-16 -rotate-90 transform" viewBox="0 0 64 64">
                    <circle cx="32" cy="32" r={25} stroke="#EFECE4" strokeWidth="6" fill="none" className="dark:stroke-[#1E2621]" />
                    <circle
                      cx="32"
                      cy="32"
                      r={25}
                      stroke="#E05A47"
                      strokeWidth="6"
                      strokeLinecap="round"
                      fill="none"
                      strokeDasharray={2 * Math.PI * 25}
                      strokeDashoffset={2 * Math.PI * 25 * (1 - caloriePct / 100)}
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xs font-bold text-[#1C1917] dark:text-[#F4F1EA]">{pctShown(caloriePct)}</span>
                  </div>
                </div>}
              </Link>

              {/* Bottom Alabaster Card: PROTEIN */}
              <Link
                href="/dashboard/diet"
                className={cn(cardClass({ size: "md", interactive: true }), "p-5")}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A]">
                    PROTEIN
                  </span>
                  {showTargets && (
                    <span className="bg-[#E0F2E9] dark:bg-[#132B20] text-[#2D6A4F] dark:text-[#34D399] text-xs font-bold px-2 py-0.5 rounded-full">
                      {pctShown(proteinPct)} met
                    </span>
                  )}
                </div>
                <div className="text-xl font-bold text-[#1C1917] dark:text-[#F4F1EA] mt-1.5">
                  {proteinShown}g{" "}
                  <span className="font-normal text-xs text-[#6B645A]">{showTargets ? `/ ${proteinGoalShown}g ${goalIsDefault ? "default target" : "daily target"}` : loggedWhen}</span>
                </div>
                {showTargets && <><div className="w-full h-2 bg-[#EFECE4] dark:bg-[#1E2621] rounded-full overflow-hidden my-2.5">
                  <div
                    className="h-full bg-[#2D6A4F] dark:bg-[#34D399] rounded-full transition-all duration-700 ease-out"
                    style={{ width: `${proteinPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#57534E] dark:text-[#9CA39E] font-medium">{proteinStatusLabel}</span>
                  <span className="text-[#2D6A4F] dark:text-[#34D399] font-semibold">
                    {unknown.meals || unknown.goals ? UNKNOWN : loggedProtein >= targetProtein ? "Target met" : `${proteinRemaining}g to go`}
                  </span>
                </div></>}
              </Link>
            </div>
          </div>

          {/* 3. Today's Rhythm Section with Filter Pills */}
          <div className="space-y-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <div className="min-w-0">
                <div className="flex items-center gap-3">
                  <h2 className="text-xs font-bold tracking-[0.15em] uppercase text-[#6B645A]">
                    {rhythmTitle}
                  </h2>
                  <RhythmAreas areas={rhythmAreas} />
                </div>
                <p className="text-xs text-[#57534E] dark:text-[#9CA39E] mt-0.5">
                  Meals, workouts and tasks in the order they happened
                </p>
              </div>

              {/* Filter Pills */}
              <SegmentedControl label="Show" options={TIMELINE_FILTERS} value={timelineFilter} onChange={setTimelineFilter} className="w-[300px] max-w-full shrink-0" />
            </div>

            {/* Real Items or Empty Day Kickoff Card */}
            {rhythmItems.length === 0 && rhythmUnknown ? (
              <p role="status" className={cn(cardClass({ size: "md" }), "p-8 text-center text-sm text-[#6B645A] dark:text-[#9CA39E]")}>
                Couldn&apos;t load this day&apos;s meals, workouts and tasks. Use Retry above.
              </p>
            ) : rhythmItems.length === 0 ? (
              <div className={cn(cardClass({ tone: "dashed", size: "md" }), "p-8 text-center")}>
                <div className="w-12 h-12 rounded-2xl bg-[#EFECE4] dark:bg-[#1E2621] text-[#2D6A4F] dark:text-[#34D399] flex items-center justify-center mx-auto mb-3">
                  <Sparkles className="w-6 h-6 fill-current" />
                </div>
                <h4 className="text-base font-bold text-[#1C1917] dark:text-[#F4F1EA]">
                  No activities logged yet for this day
                </h4>
                <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] max-w-md mx-auto mt-1 leading-relaxed">
                  Set the tone for your day by logging a meal, starting your workout, or scheduling a priority focus block.
                </p>
                <div className="flex items-center justify-center gap-3 mt-5">
                  <Link
                    href="/dashboard/diet"
                    className="px-4 py-2 rounded-full bg-[#C94A38] hover:bg-[#B23D2D] text-white font-semibold text-xs transition-all shadow-xs inline-flex items-center gap-1.5"
                  >
                    <Utensils className="w-3.5 h-3.5" />
                    <span>+ Log First Meal</span>
                  </Link>
                  <Link
                    href="/dashboard/workout"
                    className="px-4 py-2 rounded-full bg-[#191D1A] dark:bg-[#2D6A4F] hover:opacity-90 text-white font-semibold text-xs transition-all shadow-xs inline-flex items-center gap-1.5"
                  >
                    <Dumbbell className="w-3.5 h-3.5" />
                    <span>+ Start Workout</span>
                  </Link>
                  <Link
                    href="/dashboard/tasks"
                    className="px-4 py-2 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] hover:bg-[#E5E0D5] text-[#1C1917] dark:text-[#F4F1EA] font-semibold text-xs transition-all shadow-xs inline-flex items-center gap-1.5 border border-[#1C1917]/10 dark:border-white/10"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>+ Add Task</span>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {rhythmItems.map((item) => {
                  if (item.type === "meal") {
                    return (
                      <div key={item.id} className={cn(cardClass({ size: "md" }), "p-4 flex items-center justify-between gap-4")}>
                        <div className="flex items-center gap-4 min-w-0 flex-1">
                          <MealPhoto name={item.name} storedUrl={item.photoUrl} className="w-14 h-14 rounded-2xl" iconClassName="w-6 h-6" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-mono uppercase text-[#2D6A4F] dark:text-[#34D399] font-bold">
                              {item.timeStr} · FUEL
                            </div>
                            <h4 className="text-base font-bold text-[#1C1917] dark:text-[#F4F1EA] truncate mt-0.5">
                              {item.name}
                            </h4>
                            <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] mt-0.5">
                              Logged · {item.calories} kcal · {item.protein}g Protein
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="bg-[#E0F2E9] dark:bg-[#132B20] text-[#2D6A4F] dark:text-[#34D399] text-xs font-bold px-3 py-1 rounded-full">
                            Logged <span aria-hidden="true">✓</span>
                          </span>
                        </div>
                      </div>
                    );
                  }
                  if (item.type === "workout") {
                    return (
                      <div key={item.id} className={cn(cardClass({ size: "md" }), "p-4 flex items-center justify-between gap-4")}>
                        <div className="flex items-center gap-4 min-w-0 flex-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.photo} alt="" loading="lazy" className="w-14 h-14 rounded-2xl object-cover shrink-0 bg-[#191D1A]" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-mono uppercase text-[#B8432F] font-bold">
                              {item.duration ? `${item.duration} MIN · ` : ""}TRAINING
                            </div>
                            <h4 className="text-base font-bold text-[#1C1917] dark:text-[#F4F1EA] truncate mt-0.5">
                              {item.title}
                            </h4>
                            <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] mt-0.5">
                              {item.subtitle}{item.caloriesBurned > 0 ? ` · ≈ ${item.caloriesBurned} kcal` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <Link
                            href="/dashboard/workout"
                            className="bg-[#E0F2E9] dark:bg-[#132B20] text-[#2D6A4F] dark:text-[#34D399] text-xs font-bold px-3 py-1 rounded-full hover:opacity-80 transition-opacity"
                          >
                            Completed <span aria-hidden="true">✓</span>
                          </Link>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={item.id} className={cn(cardClass({ size: "md" }), "p-4 flex items-center justify-between gap-4")}>
                      <div className="flex items-center gap-4 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handleToggleTask(item.id, item.status)}
                          aria-label={taskToggleLabel(item.title, item.status)}
                          aria-pressed={item.status === "completed"}
                          className="w-11 h-11 rounded-2xl bg-[#EFECE4] dark:bg-[#1E2621] hover:bg-[#C94A38]/15 flex items-center justify-center cursor-pointer press shrink-0"
                        >
                          {item.status === "completed" ? (
                            <Check className="w-5 h-5 text-[#2D6A4F] stroke-[3]" />
                          ) : (
                            <div className="w-3 h-3 rounded-full bg-stone-400" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold tracking-wider uppercase text-[#B8432F]">
                            TASK
                          </div>
                          <h4 className={cn("text-base font-bold text-[#1C1917] dark:text-[#F4F1EA] truncate mt-0.5", item.status === "completed" && "line-through text-stone-400")}>
                            {item.title}
                          </h4>
                          {item.description && (
                            <p className="text-xs text-[#6B645A] dark:text-[#9CA39E] truncate mt-0.5">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <Link
                          href="/dashboard/tasks"
                          className="bg-[#191D1A] dark:bg-[#2D6A4F] hover:opacity-90 text-white rounded-full px-4 py-1.5 text-xs font-semibold transition-all inline-flex items-center gap-1.5 shadow-2xs"
                        >
                          <span><span aria-hidden="true">▷ </span>Focus</span>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Momentum & Habit Compounding */}
          <div className="space-y-4">
            <ProgressTrendChart sessions={sessions} tasks={tasks} allMeals={allMeals} goals={goals} showTarget={showTargets} unavailable={unknown.history} />
            <ConsistencyHeatmap sessions={sessions} tasks={tasks} allMeals={allMeals} streakDays={activeStreakDays} bestEver={bestEver} unavailable={unknown.history} />
          </div>
        </div>

        {/* ── RIGHT 4 COLUMNS: Sticky Biological Co-pilot Rail ── */}
        <div className="col-span-4 space-y-5 lg:sticky lg:top-20">
          {/* 1. Daily note (computed from the user's log only) */}
          <div className={cn(cardClass({ size: "lg" }), "p-5")}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] dark:text-[#6E7872]">
                Daily note
              </h2>
            </div>

            {note ? (
              <p className="font-serif italic text-lg text-[#1C1917] dark:text-[#F4F1EA] leading-relaxed">
                {note}
              </p>
            ) : (
              <p className="text-sm text-[#6B645A] dark:text-[#9CA39E] leading-relaxed">
                Log a meal and a note about your protein will show here.
              </p>
            )}

            <div className="mt-4 pt-3 border-t border-[#1C1917]/[0.06] dark:border-white/[0.06] flex items-center justify-end">
              <Link
                href="/dashboard/orbit"
                className="text-xs font-semibold text-[#2D6A4F] dark:text-[#34D399] hover:underline inline-flex items-center gap-1 transition-colors"
              >
                <span>Open in Orbit AI</span>
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Steps for the selected day (watch sync or typed in) */}
          <StepsCard date={selectedDate} isToday={isSelectedDateToday} userId={userId} />

          {/* Water for the selected day (tap to add, or ask Orbit) */}
          <WaterCard date={selectedDate} isToday={isSelectedDateToday} userId={userId} />

          {/* 2. Daily Rituals 2×2 Photo-Backed Grid */}
          <div className={cn(cardClass({ size: "lg" }), "p-5")}>
            <div className="flex items-center justify-between mb-3.5">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]">
                DAILY RITUALS · ON THIS DEVICE
              </span>
              <span className="text-xs font-semibold text-[#2D6A4F] dark:text-[#34D399]">
                {DESKTOP_RITUALS.filter(ritual => rituals[ritual.id]).length} / 4 Done
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {DESKTOP_RITUALS.map((ritual) => {
                const isDone = !!rituals[ritual.id];
                return (
                  <div
                    key={ritual.id}
                    role="checkbox"
                    tabIndex={0}
                    aria-label={ritual.title}
                    aria-checked={Boolean(rituals[ritual.id])}
                    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleRitual(ritual.id); } }}
                    onClick={() => toggleRitual(ritual.id)}
                    className={cn(cardClass({ size: "sm", interactive: true }), "p-3.5 flex flex-col justify-between min-h-[118px] group")}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-[#1C1917]/10 dark:border-white/10 bg-stone-100 dark:bg-[#1C221E] shadow-2xs">
                        <img
                          src={ritual.photo}
                          alt={ritual.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          loading="lazy"
                          onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
                        />
                      </div>
                      <div
                        className={cn(
                          "w-5 h-5 rounded-full flex items-center justify-center transition-colors shrink-0",
                          isDone
                            ? "bg-[#2D6A4F] text-white"
                            : "border-2 border-[#1C1917]/20 dark:border-white/20 bg-white dark:bg-[#1C221E]"
                        )}
                      >
                        {isDone && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>

                    <div className="mt-2">
                      <span className="text-xs font-bold tracking-wider uppercase text-[#6B645A] dark:text-[#6E7872] block truncate">
                        {ritual.category}
                      </span>
                      <h5 className="font-bold text-xs text-[#1C1917] dark:text-[#F4F1EA] mt-0.5 leading-snug line-clamp-2">
                        {ritual.title}
                      </h5>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "Meal ✓ · Workout · Task ✓" — which of the three daily areas have something logged. */
function RhythmAreas({ areas }: { areas: { label: string; done: boolean; unknown: boolean }[] }) {
  return (
    <ul className="flex items-center gap-2 text-xs font-semibold" aria-label="Logged on this day">
      {areas.map((a) => (
        <li
          key={a.label}
          className={cn(
            "inline-flex items-center gap-0.5",
            a.done ? "text-[#2D6A4F] dark:text-[#34D399]" : "text-[#6B645A] dark:text-[#9CA39E]"
          )}
        >
          {a.done && <Check aria-hidden="true" className="w-3 h-3 stroke-[3]" />}
          <span>{a.label}</span>
          <span className="sr-only">{a.unknown ? ": couldn't load" : a.done ? ": done" : ": not yet"}</span>
        </li>
      ))}
    </ul>
  );
}
