"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFirebaseAuth } from "@/components/FirebaseAuthProvider";
import {
  Plus,
  FolderOpen,
  Trash2,
  CheckCircle2,
  Circle,
  Palette,
  X,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  CalendarClock,
  History,
  Edit2,
  Flag,
  Play,
  Pause,
  RotateCcw,
  Check,
  CheckSquare,
  Sparkles,
  Sunrise,
  Sun,
  Moon,
  Calendar,
  Clock,
} from "lucide-react";
import { cn, PROJECT_COLORS, todayString, localDateString } from "@/lib/utils";
import {
  getTasks,
  getAllTasks,
  createTask,
  updateTask,
  deleteTask,
  getProjects,
  createProject,
  deleteProject,
  ensureStarterProject,
} from "@/lib/firestore";
import { saved } from "@/lib/firestore";
import { readSettled } from "@/lib/readCache";
import Sheet from "@/components/ui/Sheet";
import { useRituals } from "@/lib/useRituals";
import { taskFocusMinutes, withFocusTarget } from "@/lib/tasks/focus";
import { createTaskActions } from "@/lib/tasks/taskActions";
import { taskHistoryStats } from "@/lib/tasks/historyStats";
import { plural } from "@/lib/plural";
import { flushUndoables } from "@/lib/undoableAction";
import { useFocusTimer } from "@/lib/useFocusTimer";
import { alertFocusComplete } from "@/lib/focus/alert";
import { useToast } from "@/components/ui/Toast";
import { setTaskContext, computeTaskContext } from "@/lib/orbitContext";
import { PlanPageSkeleton } from "@/components/ui/PageSkeletons";
import type { Task, Project, TaskPriority } from "@/types";
import { cardClass } from "@/components/ui/Card";
import { buttonClass } from "@/components/ui/Button";

// ── Types ─────────────────────────────────────────────────────────────────────
type ViewMode = "schedule" | "history";

// ── Deterministic Task Photo Matcher (100% Sharp Aesthetic Imagery) ───────────
export function resolveTaskThumbnail(title: string = "", projectName: string = ""): string {
  const q = `${title} ${projectName}`.toLowerCase();
  if (/code|api|bug|refactor|build|test|sprint|dailyos|system|backend|frontend|dev|git/i.test(q)) {
    return "https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=300&q=75";
  }
  if (/dsa|graph|dp|leetcode|interview|algorithm|study|prep|math|book|read/i.test(q)) {
    return "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=300&q=75";
  }
  if (/design|ui|stitch|token|figma|css|frontend|visual|brand|mockup/i.test(q)) {
    return "https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?auto=format&fit=crop&w=300&q=75";
  }
  if (/video|youtube|record|content|bit by bit|script|audio|podcast|mic/i.test(q)) {
    return "https://images.unsplash.com/photo-1590602847861-f357a9332bbc?auto=format&fit=crop&w=300&q=75";
  }
  if (/workout|gym|run|step|cardio|creatine|health|stretch|lift|walk|jog/i.test(q)) {
    return "https://images.unsplash.com/photo-1517838277536-f5f99be501cd?auto=format&fit=crop&w=300&q=75";
  }
  return "https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=300&q=75";
}

// ── Non-Negotiable Rituals Blueprint (ZERO Emojis, Photo-Backed) ───────────────
interface RitualDef {
  id: string;
  title: string;
  category: string;
  categoryColor: string;
  pendingSubtitle: string;
  doneSubtitle: string;
  photoUrl: string;
}

const RITUAL_DEFS: RitualDef[] = [
  {
    id: "deep_work_90",
    title: "90m Deep Work",
    category: "FOCUS",
    categoryColor: "text-[#2D6A4F]",
    pendingSubtitle: "90m target block",
    doneSubtitle: "Marked done on this device",
    photoUrl: "https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=200&q=75",
  },
  {
    id: "creatine_water",
    title: "3g Creatine & 3L Water",
    category: "DAILY HABITS",
    categoryColor: "text-[#2D6A4F]",
    pendingSubtitle: "Daily supplementation",
    doneSubtitle: "Marked done on this device",
    photoUrl: "https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=200&q=75",
  },
  {
    id: "steps_zone2",
    title: "8,000 Steps & Zone 2",
    category: "MOVEMENT",
    categoryColor: "text-[#57534E]",
    pendingSubtitle: "Active movement",
    doneSubtitle: "Marked done on this device",
    photoUrl: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=200&q=75",
  },
  {
    id: "evening_journal",
    title: "Evening Journal & Plan",
    category: "RESTORATION",
    categoryColor: "text-[#57534E]",
    pendingSubtitle: "Scheduled · 21:30",
    doneSubtitle: "Reflection Complete",
    photoUrl: "https://images.unsplash.com/photo-1517842645767-c639042777db?auto=format&fit=crop&w=200&q=75",
  },
];

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// ── Date Helpers ──────────────────────────────────────────────────────────────
function getWeekDates(anchor: string): string[] {
  const d = new Date(anchor + "T00:00:00");
  const day = d.getDay(); // 0 = Sun
  const monday = new Date(d);
  monday.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  return Array.from({ length: 7 }, (_, i) => {
    const dd = new Date(monday);
    dd.setDate(monday.getDate() + i);
    return localDateString(dd);
  });
}

function weekLabel(weekDates: string[]): string {
  const first = new Date(weekDates[0] + "T00:00:00");
  const last = new Date(weekDates[6] + "T00:00:00");
  const fm = first.toLocaleDateString("en-IN", { month: "short" });
  const lm = last.toLocaleDateString("en-IN", { month: "short" });
  const y = first.getFullYear();
  return fm === lm ? `${fm} ${y}` : `${fm} – ${lm} ${y}`;
}

function shortDay(dateStr: string): number {
  return parseInt(dateStr.split("-")[2], 10);
}

function formatDateLabel(dateStr: string): string {
  const today = todayString();
  const d = new Date();
  const tomorrow = new Date(d);
  tomorrow.setDate(d.getDate() + 1);
  const yesterday = new Date(d);
  yesterday.setDate(d.getDate() - 1);
  if (dateStr === today) return "Today";
  if (dateStr === localDateString(tomorrow)) return "Tomorrow";
  if (dateStr === localDateString(yesterday)) return "Yesterday";
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function formatGroupDate(dateStr: string): string {
  const today = todayString();
  const d = new Date();
  const yesterday = new Date(d);
  yesterday.setDate(d.getDate() - 1);
  if (dateStr === today) return "Today";
  if (dateStr === localDateString(yesterday)) return "Yesterday";
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(ts: number): string {
  return new Date(ts)
    .toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
    .toUpperCase();
}

function formatShortDate(dateStr: string): string {
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
  });
}

function formatFocusTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function groupByCompletionDate(tasks: Task[]): [string, Task[]][] {
  const map: Record<string, Task[]> = {};
  tasks.forEach((t) => {
    if (!t.completedAt) return;
    const date = localDateString(new Date(t.completedAt));
    if (!map[date]) map[date] = [];
    map[date].push(t);
  });
  return Object.entries(map)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, list]) => [
      date,
      list.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
    ]);
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function TaskBoard() {
  const { data: session } = useSession();
  const { firebaseUser, isReady, knownUid } = useFirebaseAuth();
  const userId =
    firebaseUser?.uid ?? knownUid ?? (session?.user as any)?.id ?? session?.user?.email ?? "";
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const router = useRouter();
  const today = todayString();

  // ── State ──
  const [view, setView] = useState<ViewMode>("schedule");
  // Opens with what this device already has; the load below replaces it.
  const [opening] = useState(() => {
    const projects = userId ? saved.projects(userId) : undefined;
    const tasks = userId ? saved.tasks(userId) : undefined;
    return projects && tasks ? { projects, tasks } : null;
  });
  const hasData = useRef(!!opening);
  const [projects, setProjects] = useState<Project[]>(opening?.projects ?? []);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [allTasks, setAllTasks] = useState<Task[]>(opening?.tasks ?? []);
  // The latest list, for code that runs after an await.
  const allTasksRef = useRef<Task[]>([]);
  allTasksRef.current = allTasks;
  // Starts true: until auth is ready and the first read finishes we show the
  // skeleton, never a premature "No tasks scheduled".
  const [loading, setLoading] = useState(!opening);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [timerOpened, setTimerOpened] = useState(false);
  const quickAddingRef = useRef(false);
  const [quickAdding, setQuickAdding] = useState(false);
  const [selectedDate, setSelectedDate] = useState(today);
  const [weekAnchor, setWeekAnchor] = useState(today);

  const [showAddTask, setShowAddTask] = useState(false);
  const [showAddProject, setShowAddProject] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  // Tasks deleted in the last few seconds (Undo still possible). A refetch must
  // not bring them back before the delete is written.
  const pendingDeleteIds = useRef(new Set<string>());
  const withoutPendingDeletes = (list: Task[]) =>
    pendingDeleteIds.current.size ? list.filter((t) => !pendingDeleteIds.current.has(t.id)) : list;
  // Leaving the page writes any pending deletes so other screens agree.
  useEffect(() => () => flushUndoables(), []);

  useEffect(() => {
    const action = searchParams?.get("action");
    if (action === "new") setShowAddTask(true);
    if (action === "new_project") setShowAddProject(true);
    if (action === "new" || action === "new_project") router.replace("/dashboard/tasks", { scroll: false });
    // A sidebar workspace link opens that project.
    const project = searchParams?.get("project");
    if (project) {
      setActiveProjectId(project);
      router.replace("/dashboard/tasks", { scroll: false });
    }
  }, [searchParams, router]);

  const { rituals, toggleRitual } = useRituals(userId, selectedDate);

  const completedRitualsCount = RITUAL_DEFS.filter(ritual => rituals[ritual.id]).length;

  // ── Feature B: Circadian Deep Work Flow Instrument State ──
  const { targetMinutes, secondsRemaining, isTimerRunning,
    selectDuration: handleSelectDuration, toggle: toggleFlowTimer, reset: resetFlowTimer, start: startFlowTimer,
  } = useFocusTimer(userId, () => {
    toast("Focus block completed.", "success");
    void alertFocusComplete(focusAlertRef.current.minutes, focusAlertRef.current.title);
  });
  const [activeFocusTask, setActiveFocusTask] = useState<{ id: string; title: string; project: string } | null>(null);
  // Read when the timer ends, so the alert names the task and length that were running.
  const focusAlertRef = useRef<{ minutes: number; title: string | null }>({ minutes: 25, title: null });
  focusAlertRef.current = { minutes: targetMinutes, title: activeFocusTask?.title ?? null };
  // Changing the length mid-block would silently throw the block away, so it's locked until reset.
  const timerMidBlock = isTimerRunning || (secondsRemaining > 0 && secondsRemaining < targetMinutes * 60);
  const timerTouched = isTimerRunning || secondsRemaining < targetMinutes * 60 || !!activeFocusTask;
  const resetFocus = () => { resetFlowTimer(); setActiveFocusTask(null); };
  const clearFocusIf = (taskId: string) => setActiveFocusTask((f) => (f?.id === taskId ? null : f));
  // New tasks go on the selected day, or today when looking back at a past day.
  const addDate = selectedDate < today ? today : selectedDate;
  // Rituals can be ticked today or for past days, never ahead of time.
  const ritualsLocked = selectedDate > today;

  const startFocusOnTask = (task: Task) => {
    const proj = projects.find((p) => p.id === task.projectId);
    setActiveFocusTask({
      id: task.id,
      title: task.title,
      project: proj?.name || "General",
    });
    startFlowTimer(taskFocusMinutes(task.description) || targetMinutes);
    toast(`Focusing on "${task.title}"`, "info");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // ── Unified Data loading (Single Source of Truth) ──
  useEffect(() => {
    if (!userId || !firebaseUser || !isReady) return;
    if (!hasData.current) setLoading(true);
    setLoadError(false);
    let cancelled = false;

    readSettled(["projects", "tasks"], () => Promise.all([getProjects(userId), getAllTasks(userId)]))
      .then(([ps, loadedTasks]) => {
        if (cancelled) return;
        hasData.current = true;
        setProjects(ps);
        setAllTasks(withoutPendingDeletes(loadedTasks));
        setTaskContext(computeTaskContext(loadedTasks, ps, todayString()), userId);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Error loading task board data:", err);
        if (hasData.current) toast("Couldn't refresh your plan. This is what was last saved on this device.", "error");
        else setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, firebaseUser, isReady, reloadKey]);

  // Listen for real-time Orbit / studio mutations across windows or copilot
  useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    const handleDataRefresh = (e: Event) => {
      const customEvent = e as CustomEvent;
      const domain = customEvent.detail?.domain;
      if (!domain || domain === "tasks") {
        getAllTasks(userId)
          .then((loadedTasks) => {
            setAllTasks(withoutPendingDeletes(loadedTasks));
            setTaskContext(computeTaskContext(loadedTasks, projects, todayString()));
          })
          .catch((err) => console.error("Error refreshing tasks:", err));
      }
    };

    window.addEventListener("satat:data-refresh", handleDataRefresh);
    return () => window.removeEventListener("satat:data-refresh", handleDataRefresh);
  }, [userId, projects]);

  // ── Computed ──
  const weekDates = getWeekDates(weekAnchor);
  const activeProject = activeProjectId
    ? projects.find((p) => p.id === activeProjectId) || null
    : null;

  const projectPendingCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    allTasks.forEach((t) => {
      if (t.status === "pending" && t.projectId) {
        counts[t.projectId] = (counts[t.projectId] || 0) + 1;
      }
    });
    return counts;
  }, [allTasks]);

  const projectCompletedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    allTasks.forEach((t) => {
      if (t.status === "completed" && t.projectId) {
        counts[t.projectId] = (counts[t.projectId] || 0) + 1;
      }
    });
    return counts;
  }, [allTasks]);

  // Tasks for View A (Execution Studio: Today's schedule across all tasks)
  const tasksForDate = allTasks.filter((t) => {
    if (t.status === "completed") return false;
    if (t.dueDate) return t.dueDate === selectedDate;
    return selectedDate === today;
  });

  // The timer hero only suggests a task that is on the selected date.
  const nextPendingTask: Task | undefined = tasksForDate[0];
  const focusTitle = activeFocusTask?.title || nextPendingTask?.title || "Pick a task to focus on";
  const focusProject =
    activeFocusTask?.project ||
    (nextPendingTask
      ? projects.find((p) => p.id === nextPendingTask.projectId)?.name || "General"
      : "No task picked");

  const completedForDate = allTasks.filter((t) => {
    if (t.status !== "completed") return false;
    if (t.dueDate) return t.dueDate === selectedDate;
    if (t.completedAt) return localDateString(new Date(t.completedAt)) === selectedDate;
    return false;
  });

  const overdueTasks =
    selectedDate === today
      ? allTasks.filter(
          (t) => t.dueDate && t.dueDate < today && t.status === "pending"
        )
      : [];

  const pendingByDate: Record<string, number> = {};
  const doneByDate: Record<string, number> = {};
  weekDates.forEach((d) => {
    pendingByDate[d] = allTasks.filter(
      (t) => t.status === "pending" && (t.dueDate ? t.dueDate === d : d === today)
    ).length;
    doneByDate[d] = allTasks.filter((t) => {
      if (t.status !== "completed") return false;
      if (t.dueDate) return t.dueDate === d;
      if (t.completedAt) return localDateString(new Date(t.completedAt)) === d;
      return false;
    }).length;
  });

  const completedAllTime = allTasks.filter(
    (t) => t.status === "completed" && t.completedAt
  );
  const historyGroups = groupByCompletionDate(completedAllTime);

  // History stats: real numbers only; a stat that can't be computed is hidden.
  const { totalCompleted, completionRatePct, streakDays } = taskHistoryStats(allTasks, today);

  // Tasks for View B (Dedicated Project Workspace drill-down)
  const projectTasksPending = activeProjectId
    ? allTasks.filter((t) => t.projectId === activeProjectId && t.status === "pending")
    : [];

  const projectTasksCompleted = activeProjectId
    ? allTasks.filter((t) => t.projectId === activeProjectId && t.status === "completed")
    : [];

  // ── Handlers ──
  const openAddTask = () => setShowAddTask(true);

  const handleAddTask = async (
    title: string,
    desc: string,
    dueDate: string,
    priority: TaskPriority | "none",
    targetProjectId?: string
  ): Promise<boolean> => {
    if (!title.trim()) return false;
    const projId =
      targetProjectId !== undefined
        ? targetProjectId
        : (activeProjectId || "");
    const newTask: Omit<Task, "id"> = {
      title: title.trim(),
      frequency: "daily",
      dueDate,
      status: "pending",
      projectId: projId || "",
      userId,
      createdAt: Date.now(),
    };
    if (desc.trim()) newTask.description = desc.trim();
    if (priority !== "none") newTask.priority = priority;
    let created: Task;
    try {
      created = await createTask(newTask);
    } catch (err) {
      console.error("Failed to create task:", err);
      toast("Couldn't add the task. Check your connection and try again.", "error");
      return false;
    }
    // The saved task is already in hand, so the list is updated in place
    // instead of downloading every task again.
    setAllTasks((prev) => [created, ...prev]);
    setTaskContext(computeTaskContext([created, ...allTasksRef.current], projects, todayString()), userId);
    setShowAddTask(false);
    toast("Task added!", "success");
    return true;
  };

  // Empty-state quick-add chips: a second tap while saving must not add a duplicate.
  const quickAdd = async (title: string, desc: string, priority: TaskPriority | "none") => {
    if (quickAddingRef.current) return;
    quickAddingRef.current = true;
    setQuickAdding(true);
    try {
      await handleAddTask(title, desc, addDate, priority);
    } finally {
      quickAddingRef.current = false;
      setQuickAdding(false);
    }
  };

  const refreshTasks = () => {
    getAllTasks(userId)
      .then((all) => {
        setAllTasks(withoutPendingDeletes(all));
        setTaskContext(computeTaskContext(all, projects, todayString()), userId);
      })
      .catch(console.error);
  };

  const taskActions = createTaskActions({
    persistUpdate: updateTask,
    persistDelete: deleteTask,
    setTasks: setAllTasks,
    toast,
    undoMs: 5000,
    onPersisted: refreshTasks,
  });

  const handleToggleTask = async (task: Task) => {
    if (task.status !== "completed") clearFocusIf(task.id);
    await taskActions.toggle(task);
  };

  const handleDeleteTask = async (taskId: string) => {
    clearFocusIf(taskId);
    const task = allTasks.find((t) => t.id === taskId);
    if (!task) return;
    pendingDeleteIds.current.add(taskId);
    try {
      await taskActions.remove(task);
    } finally {
      pendingDeleteIds.current.delete(taskId);
    }
  };

  // Waits for the write: the edit sheet closes only on success. On failure the
  // sheet stays open with the user's edits and taskActions shows an error toast.
  const handleUpdateTask = async (taskId: string, updates: Partial<Task>): Promise<boolean> => {
    const task = allTasks.find((t) => t.id === taskId);
    if (!task) return false;
    const clean = Object.fromEntries(
      Object.entries(updates).filter(([, v]) => v !== undefined)
    ) as Partial<Task>;
    const ok = await taskActions.update(task, clean);
    if (ok) setEditingTask(null);
    return ok;
  };

  const handleAddProject = async (name: string, color: string): Promise<boolean> => {
    try {
      const p = await createProject(userId, name.trim(), color);
      setProjects((prev) => [...prev, p]);
      setShowAddProject(false);
      toast(`Project "${p.name}" created`, "success");
      return true;
    } catch (err) {
      console.error("Failed to create project:", err);
      toast("Couldn't create the project. Check your connection and try again.", "error");
      return false;
    }
  };

  // Called from the in-app confirm sheet. Tasks in the project are moved to
  // General first and awaited, so a failure is reported rather than lost.
  const handleDeleteProject = async (projectId: string, projectName: string): Promise<boolean> => {
    const tasksToUnlink = allTasks.filter((t) => t.projectId === projectId);
    const results = await Promise.allSettled(
      tasksToUnlink.map((t) => updateTask(t.id, { projectId: "" }))
    );
    const unlinked = new Set(
      tasksToUnlink.filter((_, i) => results[i].status === "fulfilled").map((t) => t.id)
    );
    setAllTasks((prev) =>
      prev.map((t) => (unlinked.has(t.id) ? { ...t, projectId: "" } : t))
    );
    if (unlinked.size < tasksToUnlink.length) {
      console.error("Failed to move some tasks out of project", projectId);
      toast(`Couldn't move ${plural(tasksToUnlink.length - unlinked.size, "task")} out of "${projectName}". The project was kept; try again.`, "error");
      return false;
    }
    try {
      await deleteProject(projectId);
    } catch (err) {
      console.error("Error deleting project:", err);
      toast(`Couldn't delete "${projectName}". Try again.`, "error");
      return false;
    }
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (activeProjectId === projectId) setActiveProjectId(null);
    toast(
      tasksToUnlink.length
        ? `Project "${projectName}" deleted. ${plural(tasksToUnlink.length, "task")} moved to General.`
        : `Project "${projectName}" deleted`,
      "info"
    );
    return true;
  };

  const navigateWeek = (dir: -1 | 1) => {
    const anchor = new Date(weekAnchor + "T00:00:00");
    anchor.setDate(anchor.getDate() + dir * 7);
    const newAnchor = localDateString(anchor);
    setWeekAnchor(newAnchor);
    const newWeek = getWeekDates(newAnchor);
    if (!newWeek.includes(selectedDate)) setSelectedDate(newWeek[0]);
  };

  const jumpToToday = () => {
    setWeekAnchor(today);
    setSelectedDate(today);
  };

  // Flow dial progress
  const flowProgress = (targetMinutes * 60 - secondsRemaining) / (targetMinutes * 60);

  if (loadError) {
    return (
      <div className="w-full max-w-md mx-auto pt-6 animate-fade-in" role="alert">
        <div className={cn(cardClass({ size: "lg" }), "p-8 text-center")}>
          <AlertCircle className="w-7 h-7 text-[#B8432F] mx-auto mb-2" />
          <h1 className="font-serif text-2xl text-[#1C1917]">Couldn&rsquo;t load your tasks</h1>
          <p className="text-sm text-[#57534E] mt-1 mb-5">Check your connection and try again.</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="press bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full px-5 min-h-11 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" /> Retry
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return <PlanPageSkeleton />;
  }

  // Phones: the focus timer is a slim bar until a task is focused, the timer
  // runs or is paused mid-block, or the user opens it.
  const timerExpanded =
    timerOpened || !!activeFocusTask || isTimerRunning || secondsRemaining < targetMinutes * 60;

  return (
    <div className="w-full max-w-md mx-auto lg:max-w-none pb-4 animate-fade-in text-[#1C1917] dark:text-[#F4F1EA]">
      {activeProjectId ? (
        /* ── VIEW B: Dedicated Project Workspace Drill-Down (image_4e69b9.jpg & image_4e699e.jpg) ── */
        <div>
          {/* Top Back Bar */}
          <button
            onClick={() => setActiveProjectId(null)}
            type="button"
            className="text-xs font-bold text-[#2D6A4F] inline-flex items-center gap-1.5 mb-3 min-h-11 hover:underline cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" /> Back to your daily plan
          </button>

          {/* Project Title Row */}
          <div className="flex items-center justify-between gap-3 pt-1 pb-4 border-b border-[#1C1917]/[0.06] mb-5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: activeProject?.color || "#2D6A4F" }}
                />
                <h1 className="font-serif text-3xl sm:text-4xl text-[#1C1917] tracking-tight leading-none truncate">
                  {activeProject?.name || "Project"}
                </h1>
              </div>
              <p className="text-xs text-[#57534E] mt-1.5">
                {projectTasksPending.length} pending · {projectTasksCompleted.length} completed
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  if (activeProject) setProjectToDelete(activeProject);
                }}
                type="button"
                title={`Delete project ${activeProject?.name || ""}`}
                aria-label={`Delete project ${activeProject?.name || ""}`}
                className="press w-11 h-11 rounded-full bg-[#EFECE4] text-[#6B645A] hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              <button
                onClick={() => setShowAddTask(true)}
                type="button"
                className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}
              >
                <Plus className="w-4 h-4" /> Add task
              </button>
            </div>
          </div>

          {/* 1. TO DO IN THIS PROJECT */}
          <div className="mb-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                TO DO IN THIS PROJECT ({projectTasksPending.length})
              </span>
            </div>

            {projectTasksPending.length === 0 ? (
              <div className={cn(cardClass({ size: "sm" }), "p-6 text-center")}>
                <p className="font-serif italic text-lg text-[#1C1917]">All caught up in {activeProject?.name}</p>
                <p className="text-xs text-[#57534E] mt-1 mb-4">Nothing left to do in this project.</p>
                <button
                  onClick={() => setShowAddTask(true)}
                  type="button"
                  className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}
                >
                  <Plus className="w-3.5 h-3.5" /> Add task to {activeProject?.name}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {projectTasksPending.map((t) => (
                  <TaskCardItem
                    key={t.id}
                    task={t}
                    projectName={activeProject?.name}
                    onToggle={handleToggleTask}
                    onDelete={handleDeleteTask}
                    onEdit={setEditingTask}
                    onFocus={(task) => {
                      setActiveProjectId(null);
                      startFocusOnTask(task);
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* 2. COMPLETED IN THIS PROJECT */}
          {projectTasksCompleted.length > 0 && (
            <div className="mt-6">
              <div className="flex items-center gap-3 mb-3">
                <div className="h-px flex-1 bg-[#1C1917]/[0.08]" />
                <p className="text-xs font-bold uppercase tracking-wider text-[#6B645A]">
                  COMPLETED IN THIS PROJECT ({projectTasksCompleted.length})
                </p>
                <div className="h-px flex-1 bg-[#1C1917]/[0.08]" />
              </div>
              <div className="space-y-2.5">
                {projectTasksCompleted.map((t) => (
                  <TaskCardItem
                    key={t.id}
                    task={t}
                    projectName={activeProject?.name}
                    onToggle={handleToggleTask}
                    onDelete={handleDeleteTask}
                    onEdit={setEditingTask}
                    onFocus={(task) => {
                      setActiveProjectId(null);
                      startFocusOnTask(task);
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ── VIEW A: Main Your daily plan (Default View) ── */
        <div>
        {/* ─── MOBILE VIEW (< 1024px) ─── */}
        <div className="lg:hidden space-y-5">

          {/* ── 1. Uncongested Top Editorial Header (image_4e69be.png) ── */}
          <div className="pt-1 pb-4">
            {/* Row 1 (Full-Width Eyebrow Row) */}
            <div className="flex items-center gap-2 text-xs font-bold tracking-[0.16em] uppercase text-[#57534E] whitespace-nowrap">
              <span>DAILY PRACTICE</span>
              <span className="w-1.5 h-1.5 rounded-full bg-[#2D6A4F]" />
              <span>PLAN · {selectedDate === today ? "TODAY" : formatShortDate(selectedDate).toUpperCase()}</span>
            </div>

            {/* Row 2 (Title + Single Action Button Row) */}
            <div className="flex items-center justify-between gap-3 mt-1">
              <h1 className="font-serif text-[28px] sm:text-4xl text-[#1C1917] tracking-tight leading-none whitespace-nowrap">
                Your daily plan
              </h1>
              <button
                onClick={openAddTask}
                type="button"
                className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5 shrink-0")}
              >
                <Plus className="w-4 h-4" /> Add task
              </button>
            </div>

            {/* Row 3 (Full-Width Subtitle) */}
            <p className="text-xs text-[#57534E] mt-1.5 leading-relaxed">
              Design your daily rhythm, rituals, and deep work.
            </p>
          </div>

          {/* ── 2. Focus timer: slim bar until needed, full hero once in use ── */}
          {!timerExpanded ? (
            <div className="flex items-center justify-between gap-3 rounded-full bg-[#191D1A] text-[#FCFBF9] pl-4 pr-1 py-1 mb-6 border border-white/[0.06] shadow-sm">
              <span className="text-xs font-semibold text-stone-200 truncate">
                Focus timer · {targetMinutes}m
              </span>
              <button
                type="button"
                onClick={() => { setTimerOpened(true); toggleFlowTimer(); }}
                aria-label={`Start ${targetMinutes} minute focus timer`}
                className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5 shrink-0")}
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Start
              </button>
            </div>
          ) : (
          <div className={cn(cardClass({ tone: "ink", size: "lg" }), "relative overflow-hidden text-[#FCFBF9] p-5 mb-6")}>
            {/* Subtle Moody Desk Photo Background Overlay */}
            <img
              src="https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=800&q=70"
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-15 mix-blend-luminosity pointer-events-none"
            />

            {/* Top Row: Circadian Deep Work Pill & Duration Selector */}
            <div className="relative z-10 flex items-center justify-between gap-2 mb-4">
              <div className="bg-[#2D6A4F]/40 border border-[#6EE7B7]/25 text-[#6EE7B7] rounded-full px-3 py-1 text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#6EE7B7]" />
                <span>FOCUS TIMER</span>
              </div>

              <div className="bg-white/[0.08] p-0.5 rounded-full inline-flex items-center text-xs" role="group" aria-label="Focus length">
                {([25, 50, 90] as const).map((mins) => (
                  <button
                    key={mins}
                    onClick={() => handleSelectDuration(mins)}
                    disabled={timerMidBlock}
                    title={timerMidBlock ? "Reset the timer to change its length" : undefined}
                    type="button"
                    aria-pressed={targetMinutes === mins}
                    aria-label={`${mins} minutes`}
                    className={cn(
                      "px-2.5 min-h-11 min-w-11 rounded-full font-semibold transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40",
                      targetMinutes === mins
                        ? "bg-[#2D6A4F] text-white shadow-xs"
                        : "text-stone-400 hover:text-white"
                    )}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>

            {/* Main Body: Col 7 Text + Col 5 SVG Flow Dial */}
            <div className="relative z-10 grid grid-cols-12 gap-3 items-center">
              {/* Left Column: Active Task & Controls */}
              <div className="col-span-7 flex flex-col justify-between">
                <div>
                  <h2 className="font-serif text-xl sm:text-2xl text-white leading-snug line-clamp-2">
                    {focusTitle}
                  </h2>
                  <p className="text-xs text-stone-300 mt-1.5 flex items-center gap-1.5">
                    <span>{focusProject}</span>
                    <span className="text-[#2D6A4F]" aria-hidden="true">●</span>
                    <span>Focus</span>
                  </p>
                </div>

                <div className="flex items-center gap-2.5 mt-4">
                  <button
                    onClick={toggleFlowTimer}
                    type="button"
                    className={cn(buttonClass({ variant: "accent" }), "px-4 gap-2")}
                  >
                    {isTimerRunning ? (
                      <>
                        <Pause className="w-3.5 h-3.5 fill-current" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Start focus</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={resetFocus}
                    disabled={!timerTouched}
                    type="button"
                    title="Reset timer"
                    aria-label="Reset focus timer"
                    className="press w-11 h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-stone-200 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Right Column: Circular SVG Flow Dial */}
              <div className="col-span-5 flex items-center justify-end">
                <div className="w-28 h-28 relative flex items-center justify-center">
                  <svg className="w-full h-full" viewBox="0 0 108 108">
                    <circle
                      cx="54"
                      cy="54"
                      r="46"
                      stroke="rgba(255,255,255,0.10)"
                      strokeWidth="7"
                      fill="none"
                    />
                    <circle
                      cx="54"
                      cy="54"
                      r="46"
                      stroke="#6EE7B7"
                      strokeWidth="7"
                      strokeLinecap="round"
                      fill="none"
                      strokeDasharray="289"
                      strokeDashoffset={289 - flowProgress * 289}
                      transform="rotate(-90 54 54)"
                      className="transition-all duration-300"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-lg font-bold text-white leading-none">
                      {formatFocusTime(secondsRemaining)}
                    </span>
                    <span className="text-xs font-bold tracking-[0.18em] uppercase text-stone-400 mt-1">
                      FLOW
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* ── 3. Main Tasks & Schedule Section (Right Below Focus Timer!) ── */}
          <div className="mb-6">
            {/* Switcher + Date Navigator Strip: the date pill wraps to its own row on phones */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div
                className="inline-flex gap-1 p-1 bg-[#EFECE4] rounded-full"
                role="tablist"
                aria-label="Task view"
              >
                {(
                  [
                    { id: "schedule" as ViewMode, icon: CalendarClock, label: "Schedule" },
                    { id: "history" as ViewMode, icon: History, label: "History" },
                  ] as const
                ).map(({ id, icon: Icon, label }) => (
                  <button
                    key={id}
                    onClick={() => setView(id)}
                    type="button"
                    role="tab"
                    aria-selected={view === id}
                    className={cn(
                      "flex items-center gap-1.5 px-4 min-h-11 rounded-full text-xs font-semibold transition-all cursor-pointer",
                      view === id
                        ? "bg-[#191D1A] text-white shadow-xs"
                        : "text-[#57534E] hover:text-[#1C1917]"
                    )}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {/* Date Navigator Pill */}
              <div className="flex w-full sm:w-auto items-center justify-between gap-1 bg-[#FCFBF9] border border-[#1C1917]/[0.06] rounded-full px-0.5 text-xs font-semibold shadow-2xs">
                <button
                  onClick={() => navigateWeek(-1)}
                  type="button"
                  aria-label="Previous week"
                  className="press w-11 h-11 rounded-full hover:bg-[#EFECE4] flex items-center justify-center text-[#57534E] cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const y = new Date();
                    y.setDate(y.getDate() - 1);
                    setSelectedDate(localDateString(y));
                  }}
                  aria-pressed={selectedDate === localDateString(new Date(Date.now() - 86400000))}
                  className="min-h-11 flex items-center cursor-pointer"
                >
                  <span
                    className={cn(
                      "text-xs font-bold px-2.5 py-1 rounded-full transition-all",
                      selectedDate === localDateString(new Date(Date.now() - 86400000))
                        ? "bg-[#191D1A] text-white"
                        : "bg-[#EFECE4] text-[#57534E]"
                    )}
                  >
                    Yesterday
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(today)}
                  aria-pressed={selectedDate === today}
                  className="min-h-11 flex items-center cursor-pointer"
                >
                  <span
                    className={cn(
                      "text-xs font-bold px-2.5 py-1 rounded-full transition-all",
                      selectedDate === today
                        ? "bg-[#2D6A4F] text-white"
                        : "bg-[#EFECE4] text-[#57534E]"
                    )}
                  >
                    Today
                  </span>
                </button>
                <label className="min-h-11 text-xs text-[#1C1917] font-bold px-1.5 tabular-nums cursor-pointer flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#2D6A4F]" aria-hidden="true" />
                  <span>{formatShortDate(selectedDate)}</span>
                  <input
                    type="date"
                    aria-label="Pick a date"
                    value={selectedDate}
                    onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                    className="sr-only"
                  />
                </label>
                <button
                  onClick={() => navigateWeek(1)}
                  type="button"
                  aria-label="Next week"
                  className="press w-11 h-11 rounded-full hover:bg-[#EFECE4] flex items-center justify-center text-[#57534E] cursor-pointer shrink-0"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Sub-view: Schedule vs History */}
            {view === "schedule" ? (
              <>
                {/* 7-Day Week Strip */}
                <div className={cn(cardClass({ size: "md" }), "p-2.5 grid grid-cols-7 gap-1 mb-4")}>
                  {weekDates.map((date, i) => {
                    const isToday = date === today;
                    const isSelected = date === selectedDate;
                    const pending = pendingByDate[date] ?? 0;
                    const done = doneByDate[date] ?? 0;

                    return (
                      <button
                        key={date}
                        onClick={() => setSelectedDate(date)}
                        type="button"
                        aria-pressed={isSelected}
                        className={cn(
                          "py-2.5 rounded-2xl flex flex-col items-center justify-center transition-all cursor-pointer relative",
                          isSelected
                            ? "bg-[#191D1A] text-white shadow-md font-bold"
                            : isToday
                            ? "bg-[#F6F3EC] text-[#1C1917] font-semibold"
                            : "text-[#57534E] hover:bg-[#F6F3EC]"
                        )}
                      >
                        <span className="text-xs font-bold uppercase leading-none opacity-80">
                          {DAY_LABELS[i]}
                        </span>
                        <span className="text-sm font-bold leading-none tabular-nums mt-1.5">
                          {shortDay(date)}
                        </span>
                        <div className="flex gap-1 h-1 mt-1.5">
                          {isSelected && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#C94A38]" />
                          )}
                          {!isSelected && pending > 0 && (
                            <span className="w-1 h-1 rounded-full bg-[#C94A38]" />
                          )}
                          {!isSelected && done > 0 && (
                            <span className="w-1 h-1 rounded-full bg-[#2D6A4F]" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Overdue Tasks Banner (if any) */}
                {overdueTasks.length > 0 && (
                  <div className="mb-4 bg-rose-50/60 dark:bg-[#1F1414]/90 rounded-3xl p-4 border border-rose-200/70 dark:border-[#E05A47]/30">
                    <div className="flex items-center gap-2 mb-3">
                      <AlertCircle className="w-4 h-4 text-[#B8432F] dark:text-[#F87171] shrink-0" />
                      <span className="text-xs font-bold text-[#B8432F] dark:text-[#F87171] uppercase tracking-wider">
                        Overdue · {plural(overdueTasks.length, "task")}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {overdueTasks.map((t) => (
                        <TaskCardItem
                          key={t.id}
                          task={t}
                          projectName={projects.find((p) => p.id === t.projectId)?.name}
                          onToggle={handleToggleTask}
                          onDelete={handleDeleteTask}
                          onEdit={setEditingTask}
                          onFocus={startFocusOnTask}
                          isOverdue
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Scheduled Tasks List */}
                {tasksForDate.length === 0 && overdueTasks.length === 0 ? (
                  <div className={cn(cardClass({ size: "lg" }), "p-8 text-center")}>
                    <Sparkles className="w-7 h-7 text-[#2D6A4F] mx-auto mb-2 opacity-80" />
                    <h3 className="font-serif italic text-2xl text-[#1C1917]">
                      No tasks scheduled for this date
                    </h3>
                    <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-5 leading-relaxed">
                      Add a task or choose a focus block to start your day.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        onClick={openAddTask}
                        type="button"
                        className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}
                      >
                        <Plus className="w-3.5 h-3.5" /> Add task
                      </button>
                      <button
                        onClick={() => quickAdd("Deep Work Sprint (90m)", "Cognitive deep work", "high")}
                        disabled={quickAdding}
                        type="button"
                        className={cn(buttonClass({ variant: "soft" }), "px-3.5")}
                      >
                        + Deep Work Sprint (90m)
                      </button>
                      <button
                        onClick={() => quickAdd("Architecture & System Review", "Code review", "medium")}
                        disabled={quickAdding}
                        type="button"
                        className={cn(buttonClass({ variant: "soft" }), "px-3.5")}
                      >
                        + System Review
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {tasksForDate.map((t) => (
                      <TaskCardItem
                        key={t.id}
                        task={t}
                        projectName={projects.find((p) => p.id === t.projectId)?.name}
                        onToggle={handleToggleTask}
                        onDelete={handleDeleteTask}
                        onEdit={setEditingTask}
                        onFocus={startFocusOnTask}
                      />
                    ))}
                  </div>
                )}

                {/* Completed Tasks For Selected Date */}
                {completedForDate.length > 0 && (
                  <div className="mt-6">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="h-px flex-1 bg-[#1C1917]/[0.08]" />
                      <p className="text-xs font-bold uppercase tracking-wider text-[#6B645A]">
                        Completed · {completedForDate.length}
                      </p>
                      <div className="h-px flex-1 bg-[#1C1917]/[0.08]" />
                    </div>
                    <div className="space-y-2.5">
                      {completedForDate.map((t) => (
                        <TaskCardItem
                          key={t.id}
                          task={t}
                          projectName={projects.find((p) => p.id === t.projectId)?.name}
                          onToggle={handleToggleTask}
                          onDelete={handleDeleteTask}
                          onEdit={setEditingTask}
                          onFocus={startFocusOnTask}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              /* VIEW 2: History Mode ("Execution Archive") */
              <div className="space-y-5">
                {/* Only numbers computed from real tasks; a stat that can't be computed is hidden. */}
                <div className={cn(cardClass({ tone: "ink", size: "lg" }), "text-[#FCFBF9] p-5")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold tracking-[0.14em] uppercase text-stone-300">
                      YOUR HISTORY
                    </span>
                    {completionRatePct !== null && (
                      <span className="bg-[#2D6A4F]/60 text-[#6EE7B7] rounded-full px-2.5 py-0.5 text-xs font-bold">
                        {completionRatePct}% of tasks done
                      </span>
                    )}
                  </div>

                  <div className={cn("grid gap-2.5 text-center mt-4", streakDays !== null ? "grid-cols-2" : "grid-cols-1")}>
                    <div className="bg-white/[0.04] rounded-2xl py-2.5 px-2">
                      <div className="text-xl font-bold text-white mt-1">{totalCompleted}</div>
                      <div className="font-serif italic text-sm text-stone-300">{totalCompleted === 1 ? "task done" : "tasks done"}</div>
                    </div>
                    {streakDays !== null && (
                      <div className="bg-white/[0.04] rounded-2xl py-2.5 px-2">
                        <div className="text-xl font-bold text-[#6EE7B7] mt-1">{streakDays}</div>
                        <div className="font-serif italic text-sm text-stone-300">{streakDays === 1 ? "day streak" : "days in a row"}</div>
                      </div>
                    )}
                  </div>
                </div>

                {historyGroups.length === 0 ? (
                  <div className={cn(cardClass({ size: "lg" }), "p-8 text-center")}>
                    <History className="w-6 h-6 text-[#6B645A] mx-auto mb-2" />
                    <p className="font-serif text-lg text-[#1C1917]">No completed tasks yet</p>
                    <p className="text-xs text-[#57534E] mt-1">
                      Tasks you finish will show up here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {historyGroups.map(([date, taskList]) => (
                      <div key={date}>
                        <div className="flex items-center justify-between mb-2.5 mt-2">
                          <h3 className="font-serif text-xl text-[#1C1917]">
                            {formatGroupDate(date)}
                          </h3>
                          <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-3 py-1 text-xs font-semibold">
                            {plural(taskList.length, "task")} done
                          </span>
                        </div>

                        <div className="space-y-2.5">
                          {taskList.map((task) => {
                            const pName = projects.find((p) => p.id === task.projectId)?.name;
                            const thumb = resolveTaskThumbnail(task.title, pName);
                            return (
                              <div
                                key={task.id}
                                className={cn(cardClass({ size: "md" }), "p-3.5 flex items-center gap-3.5")}
                              >
                                <div className="w-12 h-12 rounded-xl overflow-hidden relative shrink-0 shadow-2xs bg-[#EFECE4]">
                                  <img
                                    src={thumb}
                                    alt=""
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                    onError={(e) => {
                                      (e.currentTarget as HTMLImageElement).src = "https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=300&q=75";
                                    }}
                                  />
                                  <div className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-[#2D6A4F] text-white flex items-center justify-center">
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                  </div>
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-bold text-[#1C1917] truncate leading-tight">
                                      {task.title}
                                    </p>
                                    {task.completedAt && (
                                      <span className="text-xs font-mono text-[#6B645A] shrink-0">
                                        {formatTime(task.completedAt)}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                    <span className="bg-[#EFECE4] text-[#1C1917] rounded-full px-2.5 py-0.5 text-xs font-semibold">
                                      {pName || "General"}
                                    </span>
                                    {task.priority && (
                                      <span className="bg-[#FADCD5]/80 text-[#B8432F] rounded-full px-2 py-0.5 text-xs font-bold">
                                        {PRIORITY_LABEL[task.priority]}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <HistoryRowActions task={task} onToggle={handleToggleTask} onDelete={handleDeleteTask} />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-center py-6 pt-8">
                  <p className="font-serif italic text-base text-[#57534E]">
                    &ldquo;Consistency compounds quietly.&rdquo;
                  </p>
                  <p className="text-xs font-bold tracking-[0.18em] uppercase text-[#6B645A] mt-1">
                    DAILY RITUAL ARCHIVE
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* ── 4. Project Workspaces Section (image_4e69b9.jpg) ── */}
          <div className="mt-8 mb-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                PROJECTS
              </span>
              <button
                onClick={() => setShowAddProject(true)}
                type="button"
                className={cn(buttonClass({ variant: "soft" }), "px-3 gap-1 whitespace-nowrap shrink-0")}
              >
                <Plus className="w-3.5 h-3.5" /> New project
              </button>
            </div>

            {projects.length === 0 ? (
              <div className={cn(cardClass({ size: "sm" }), "p-6 text-center")}>
                <p className="font-serif italic text-base text-[#1C1917]">No projects yet</p>
                <p className="text-xs text-[#57534E] mt-1 mb-3">Keep related tasks together in a project.</p>
                <button
                  onClick={() => setShowAddProject(true)}
                  type="button"
                  className={cn(buttonClass({ variant: "accent" }), "px-4 gap-1.5")}
                >
                  <Plus className="w-3.5 h-3.5" /> Create your first project
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {projects.map((p) => {
                  const pendingCount = projectPendingCounts[p.id] || 0;
                  const completedCount = projectCompletedCounts[p.id] || 0;
                  return (
                    <div
                      key={p.id}
                      className={cn(cardClass({ size: "sm", interactive: true }), "p-3.5 sm:p-4 flex items-center justify-between gap-2 hover:shadow-xs group")}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveProjectId(p.id)}
                        aria-label={`Open project ${p.name}: ${pendingCount} to do, ${completedCount} completed`}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer rounded-xl"
                      >
                        <span
                          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${p.color}15`, color: p.color }}
                        >
                          <FolderOpen className="w-5 h-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold text-sm text-[#1C1917] truncate">{p.name}</span>
                          <span className="block text-xs text-[#57534E] mt-0.5">
                            {pendingCount} to do · {completedCount} completed
                          </span>
                        </span>
                        <span className="bg-[#EFECE4] text-[#1C1917] rounded-full px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1 group-hover:bg-[#2D6A4F] group-hover:text-white transition-all shrink-0">
                          <span>Open</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </button>

                      <button
                        onClick={() => setProjectToDelete(p)}
                        type="button"
                        title={`Delete project ${p.name}`}
                        aria-label={`Delete project ${p.name}`}
                        className="press w-11 h-11 rounded-full text-[#6B645A] hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ── 5. Non-Negotiable Daily Rituals (2×2 Bento Grid) ── */}
          <div className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                NON-NEGOTIABLE RITUALS
              </span>
              <span className="bg-[#D1FAE5] text-[#1B4332] rounded-full px-3 py-0.5 text-xs font-bold">
                {completedRitualsCount} of {RITUAL_DEFS.length} completed · Saved on this device
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {RITUAL_DEFS.map((ritual) => {
                const isDone = !!rituals[ritual.id];
                return (
                  <div
                    key={ritual.id}
                    role="checkbox"
                    tabIndex={0}
                    aria-label={ritual.title}
                    aria-checked={Boolean(rituals[ritual.id])}
                    aria-disabled={ritualsLocked}
                    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!ritualsLocked) toggleRitual(ritual.id); } }}
                    onClick={() => { if (!ritualsLocked) toggleRitual(ritual.id); }}
                    className={cn(cardClass({ size: "md", interactive: true }), "p-3.5 flex flex-col justify-between active:scale-[0.99]", ritualsLocked && "opacity-60 cursor-not-allowed")}
                  >
                    <div className="flex items-start justify-between">
                      <div className="w-11 h-11 rounded-xl overflow-hidden shadow-2xs bg-[#EFECE4] shrink-0">
                        <img
                          src={ritual.photoUrl}
                          alt={ritual.title}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </div>
                      <span aria-hidden="true"
                        className={cn(
                          "w-6 h-6 rounded-full flex items-center justify-center transition-all shrink-0 mt-0.5",
                          isDone
                            ? "bg-[#2D6A4F] text-white"
                            : "border-2 border-stone-300 text-transparent"
                        )}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    </div>

                    <div className="mt-3">
                      <span
                        className={cn(
                          "text-xs font-bold tracking-wider uppercase block",
                          ritual.categoryColor
                        )}
                      >
                        {ritual.category}
                      </span>
                      <h4 className="font-bold text-sm text-[#1C1917] leading-snug mt-0.5">
                        {ritual.title}
                      </h4>
                      <p className="text-xs text-[#6B645A] mt-1 truncate">
                        {isDone ? ritual.doneSubtitle : ritual.pendingSubtitle}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        
        </div>

        {/* ─── DESKTOP VIEW (lg: 1024px+) — 12-Column Responsive Studio Architecture (image_49d72c.jpg) ─── */}
        <div className="hidden lg:grid grid-cols-12 gap-6 items-start">
          {/* ── LEFT 8 COLUMNS: Schedule, Queue, and Workspaces ── */}
          <div className="col-span-8 space-y-5">
            {/* 1. Header & Switcher Row */}
            <div className={cn(cardClass({ size: "lg" }), "flex items-start justify-between gap-4 p-6")}>
              <div>
                <div className="flex items-center gap-2 text-xs font-bold tracking-[0.16em] uppercase text-[#57534E]">
                  <span>DAILY PRACTICE</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2D6A4F]" />
                  <span>PLAN · {selectedDate === today ? "TODAY" : formatShortDate(selectedDate).toUpperCase()}</span>
                  <span className="bg-[#E0F2E9] text-[#2D6A4F] text-xs font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ml-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2D6A4F]" />
                    <span>Ready when you are</span>
                  </span>
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl text-[#1C1917] tracking-tight leading-tight mt-1.5">
                  Your daily plan
                </h1>
                <p className="text-xs text-[#57534E] mt-1">
                  Design your daily rhythm, rituals, and high-impact deep work blocks.
                </p>
              </div>

              {/* Segmented Pill Switcher & Add Task */}
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="bg-[#F6F3EC] p-1 rounded-full flex items-center gap-1 border border-[#1C1917]/[0.06]">
                  <button
                    onClick={() => setView("schedule")}
                    type="button"
                    aria-pressed={view === "schedule"}
                    className={cn(
                      "px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer",
                      view === "schedule"
                        ? "bg-[#191D1A] text-white shadow-xs"
                        : "text-[#57534E] hover:text-[#1C1917]"
                    )}
                  >
                    Schedule
                  </button>
                  <button
                    onClick={() => setView("history")}
                    type="button"
                    aria-pressed={view === "history"}
                    className={cn(
                      "px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer",
                      view === "history"
                        ? "bg-[#191D1A] text-white shadow-xs"
                        : "text-[#57534E] hover:text-[#1C1917]"
                    )}
                  >
                    History
                  </button>
                </div>

                <button
                  onClick={openAddTask}
                  type="button"
                  className="press bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" /> Add task
                </button>
              </div>
            </div>

            {/* 2. Schedule or History View Content */}
            {view === "schedule" ? (
              <div className="space-y-5">
                {/* 7-Day Week Strip & Project Filter Pills Row */}
                <div className={cn(cardClass({ size: "md" }), "p-4 space-y-3")}>
                  {/* Week Navigation & Date Quick Jumps */}
                  <div className="flex items-center justify-between pb-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#191D1A]">
                        {weekLabel(weekDates)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => navigateWeek(-1)}
                          type="button"
                          aria-label="Previous week"
                          className="press w-11 h-11 rounded-full hover:bg-[#EFECE4] flex items-center justify-center text-[#57534E] cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => navigateWeek(1)}
                          type="button"
                          aria-label="Next week"
                          className="press w-11 h-11 rounded-full hover:bg-[#EFECE4] flex items-center justify-center text-[#57534E] cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const y = new Date();
                          y.setDate(y.getDate() - 1);
                          setSelectedDate(localDateString(y));
                        }}
                        aria-pressed={selectedDate === localDateString(new Date(Date.now() - 86400000))}
                        className={cn(
                          "text-xs font-bold px-2.5 py-1 rounded-full transition-all cursor-pointer",
                          selectedDate === localDateString(new Date(Date.now() - 86400000))
                            ? "bg-[#191D1A] text-white"
                            : "bg-[#EFECE4] text-[#57534E] hover:text-[#191D1A]"
                        )}
                      >
                        Yesterday
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedDate(today)}
                        aria-pressed={selectedDate === today}
                        className={cn(
                          "text-xs font-bold px-2.5 py-1 rounded-full transition-all cursor-pointer",
                          selectedDate === today
                            ? "bg-[#2D6A4F] text-white"
                            : "bg-[#EFECE4] text-[#57534E] hover:text-[#191D1A]"
                        )}
                      >
                        Today
                      </button>
                      <label className="text-xs font-bold text-[#1C1917] bg-[#F6F3EC] hover:bg-[#EFECE4] px-2.5 py-1 rounded-full cursor-pointer flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-[#2D6A4F]" />
                        <span>{formatShortDate(selectedDate)}</span>
                        <input
                          type="date"
                          value={selectedDate}
                          onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Week Days Strip */}
                  <div className="grid grid-cols-7 gap-2">
                    {weekDates.map((date: string, i: number) => {
                      const isSelected = date === selectedDate;
                      const isToday = date === today;
                      const pending = pendingByDate[date] ?? 0;
                      const done = doneByDate[date] ?? 0;

                      return (
                        <button
                          key={date}
                          onClick={() => setSelectedDate(date)}
                          type="button"
                          aria-pressed={isSelected}
                          className={cn(
                            "flex flex-col items-center py-2.5 px-1 rounded-2xl transition-all cursor-pointer text-center",
                            isSelected
                              ? "bg-[#191D1A] text-white shadow-md font-bold"
                              : isToday
                              ? "bg-[#F6F3EC] text-[#1C1917] font-semibold"
                              : "text-[#57534E] hover:bg-[#F6F3EC]"
                          )}
                        >
                          <span className="text-xs font-bold uppercase leading-none opacity-80">
                            {DAY_LABELS[i]}
                          </span>
                          <span className="text-sm font-bold leading-none tabular-nums mt-1.5">
                            {shortDay(date)}
                          </span>
                          <div className="flex gap-1 h-1 mt-1.5">
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-[#C94A38]" />}
                            {!isSelected && pending > 0 && <span className="w-1 h-1 rounded-full bg-[#C94A38]" />}
                            {!isSelected && done > 0 && <span className="w-1 h-1 rounded-full bg-[#2D6A4F]" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Project Filter Pills */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-2 border-t border-[#1C1917]/[0.05]">
                    <button
                      onClick={() => setActiveProjectId(null)}
                      className={cn(
                        "rounded-full px-3 py-1 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer",
                        activeProjectId === null
                          ? "bg-[#191D1A] text-white"
                          : "bg-[#EFECE4] text-[#57534E] hover:text-[#1C1917]"
                      )}
                    >
                      All Tasks
                    </button>
                    {projects.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => setActiveProjectId(p.id)}
                        className="press bg-[#EFECE4] text-[#57534E] hover:text-[#1C1917] rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer"
                      >
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
                        <span>{p.name}</span>
                      </button>
                    ))}
                    <button
                      onClick={() => setShowAddProject(true)}
                      type="button"
                      
                      className="press bg-[#EFECE4] hover:bg-[#191D1A] hover:text-white text-[#1C1917] rounded-full px-3 py-1 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ml-auto"
                    >
                      <Plus className="w-3.5 h-3.5" /> New project
                    </button>
                  </div>
                </div>

                {/* 3. Today's Execution Queue (Task Cards) */}
                {overdueTasks.length > 0 && (
                  <div className="bg-rose-50/60 dark:bg-[#1F1414]/90 rounded-3xl p-4 border border-rose-200/70 dark:border-[#E05A47]/30">
                    <div className="flex items-center gap-2 mb-3">
                      <AlertCircle className="w-4 h-4 text-[#B8432F] dark:text-[#F87171] shrink-0" />
                      <span className="text-xs font-bold text-[#B8432F] dark:text-[#F87171] uppercase tracking-wider">
                        Overdue · {plural(overdueTasks.length, "task")}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {overdueTasks.map((t) => (
                        <TaskCardItem
                          key={t.id}
                          task={t}
                          projectName={projects.find((p) => p.id === t.projectId)?.name}
                          onToggle={handleToggleTask}
                          onDelete={handleDeleteTask}
                          onEdit={setEditingTask}
                          onFocus={startFocusOnTask}
                          isOverdue
                        />
                      ))}
                    </div>
                  </div>
                )}

                {tasksForDate.length === 0 && overdueTasks.length === 0 ? (
                  <div className={cn(cardClass({ size: "lg" }), "p-8 text-center")}>
                    <Sparkles className="w-7 h-7 text-[#2D6A4F] mx-auto mb-2 opacity-80" />
                    <h3 className="font-serif italic text-2xl text-[#1C1917]">
                      No tasks scheduled for this date
                    </h3>
                    <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-5 leading-relaxed">
                      Add a task or choose a focus block to start your day.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        onClick={openAddTask}
                        type="button"
                        className="press bg-[#C94A38] hover:bg-[#B23D2D] text-white px-4 py-2 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add task
                      </button>
                      <button
                        onClick={() => quickAdd("Deep Work Sprint (90m)", "Cognitive deep work", "high")}
                        disabled={quickAdding}
                        type="button"
                        className="press bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        + Deep Work Sprint (90m)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {tasksForDate.map((t) => (
                      <TaskCardItem
                        key={t.id}
                        task={t}
                        projectName={projects.find((p) => p.id === t.projectId)?.name}
                        onToggle={handleToggleTask}
                        onDelete={handleDeleteTask}
                        onEdit={setEditingTask}
                        onFocus={startFocusOnTask}
                      />
                    ))}
                  </div>
                )}

                {/* 4. Project Workspace Folder Cards Grid (3 Columns) */}
                <div className="mt-8">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                      PROJECTS
                    </span>
                    <button
                      onClick={() => setShowAddProject(true)}
                      type="button"
                      
                      className="press bg-[#EFECE4] hover:bg-[#191D1A] hover:text-white text-[#1C1917] rounded-full px-3 py-1 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> New project
                    </button>
                  </div>

                  {projects.length === 0 ? (
                    <div className={cn(cardClass({ size: "sm" }), "p-6 text-center")}>
                      <p className="font-serif italic text-base text-[#1C1917]">No projects yet</p>
                      <p className="text-xs text-[#57534E] mt-1 mb-3">Keep related tasks together in a project.</p>
                      <button
                        onClick={() => setShowAddProject(true)}
                        type="button"
                        className="press bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full px-4 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" /> Create your first project
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                      {projects.map((p) => {
                        const pendingCount = projectPendingCounts[p.id] || 0;
                        const completedCount = projectCompletedCounts[p.id] || 0;
                        const total = pendingCount + completedCount;
                        const pct = total > 0 ? Math.round((completedCount / total) * 100) : 0;

                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setActiveProjectId(p.id)}
                            aria-label={`Open project ${p.name}: ${pendingCount} active, ${completedCount} completed`}
                            className={cn(cardClass({ size: "sm", interactive: true }), "w-full text-left p-4 flex flex-col justify-between hover:shadow-xs group")}
                          >
                            <span className="flex items-center gap-3 min-w-0 w-full">
                              <span
                                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                                style={{ backgroundColor: `${p.color}15`, color: p.color }}
                              >
                                <FolderOpen className="w-5 h-5" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block font-bold text-sm text-[#1C1917] truncate group-hover:text-[#2D6A4F] transition-colors">
                                  {p.name}
                                </span>
                                <span className="block text-xs text-[#6B645A] truncate">
                                  {pendingCount} active · {completedCount} completed
                                </span>
                              </span>
                            </span>

                            <span className="block w-full bg-[#EFECE4] rounded-full h-1.5 mt-3.5 overflow-hidden" aria-hidden="true">
                              <span
                                className="block h-full rounded-full transition-all duration-500"
                                style={{ width: `${pct}%`, backgroundColor: p.color || "#2D6A4F" }}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* History Tab Content */
              <div className={cn(cardClass({ size: "lg" }), "p-6")}>
                {historyGroups.length === 0 ? (
                  <div className="text-center py-10">
                    <CheckCircle2 className="w-10 h-10 text-[#2D6A4F] mx-auto mb-2 opacity-60" />
                    <p className="font-serif text-xl text-[#1C1917]">No completed tasks yet</p>
                    <p className="text-xs text-[#57534E] mt-1">
                      Tasks you finish will show up here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {historyGroups.map(([date, taskList]) => (
                      <div key={date}>
                        <div className="flex items-center justify-between mb-2.5">
                          <h3 className="font-serif text-xl text-[#1C1917]">
                            {formatGroupDate(date)}
                          </h3>
                          <span className="bg-[#EFECE4] text-[#57534E] rounded-full px-3 py-1 text-xs font-semibold">
                            {plural(taskList.length, "task")} done
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {taskList.map((task) => {
                            const pName = projects.find((p) => p.id === task.projectId)?.name;
                            const thumb = resolveTaskThumbnail(task.title, pName);
                            return (
                              <div
                                key={task.id}
                                className="bg-[#F6F3EC] rounded-[20px] p-3.5 border border-[#1C1917]/[0.04] flex items-center gap-3.5"
                              >
                                <div className="w-12 h-12 rounded-xl overflow-hidden relative shrink-0 shadow-2xs bg-[#EFECE4]">
                                  <img
                                    src={thumb}
                                    alt=""
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                    onError={(e) => {
                                      (e.currentTarget as HTMLImageElement).src = "https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=300&q=75";
                                    }}
                                  />
                                  <div className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-[#2D6A4F] text-white flex items-center justify-center">
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                  </div>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-bold text-[#1C1917] truncate leading-tight">
                                      {task.title}
                                    </p>
                                    {task.completedAt && (
                                      <span className="text-xs font-mono text-[#6B645A] shrink-0">
                                        {formatTime(task.completedAt)}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-[#6B645A] mt-0.5">
                                    {pName ? pName.toUpperCase() : "GENERAL"} · Completed
                                  </p>
                                </div>
                                <HistoryRowActions task={task} onToggle={handleToggleTask} onDelete={handleDeleteTask} />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── RIGHT 4 COLUMNS: Sticky Focus Engine & Rituals (image_49d72c.jpg) ── */}
          <div className="col-span-4 space-y-5 lg:sticky lg:top-20">
            {/* 1. Vertical Dark Espresso "Circadian Focus Engine" Timer Card */}
            <div className={cn(cardClass({ tone: "ink", size: "lg" }), "text-white p-5 relative overflow-hidden")}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="bg-[#2D6A4F]/40 border border-[#6EE7B7]/25 text-[#6EE7B7] rounded-full px-3 py-1 text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#6EE7B7]" />
                  <span>FOCUS TIMER</span>
                </div>
                <span className="text-xs text-stone-300 font-semibold bg-white/10 px-2 py-0.5 rounded-full">
                  Focus at your own pace
                </span>
              </div>

              {/* 3 Duration Selector Pills */}
              <div className="flex items-center gap-1.5 my-3 bg-white/[0.08] p-1 rounded-full text-xs font-semibold">
                {([25, 50, 90] as const).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleSelectDuration(mins)}
                    disabled={timerMidBlock}
                    title={timerMidBlock ? "Reset the timer to change its length" : undefined}
                    aria-pressed={targetMinutes === mins}
                    className={cn(
                      "flex-1 min-h-11 rounded-full text-center transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40",
                      targetMinutes === mins
                        ? "bg-[#C94A38] text-white shadow-xs"
                        : "text-stone-300 hover:text-white"
                    )}
                  >
                    {mins} min
                  </button>
                ))}
              </div>

              {/* Engaged Task Title */}
              <div className="text-center my-2">
                <h3 className="font-serif italic text-xl text-white line-clamp-2">
                  {focusTitle}
                </h3>
                <p className="text-xs text-stone-300 mt-1">
                  {focusProject} · Focus
                </p>
              </div>

              {/* Large 176x176 (w-44 h-44) Focus Ring */}
              <div className="w-44 h-44 mx-auto my-3 relative flex items-center justify-center">
                <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 176 176">
                  <circle cx="88" cy="88" r="76" stroke="rgba(255,255,255,0.08)" strokeWidth="8" fill="none" />
                  <circle
                    cx="88"
                    cy="88"
                    r="76"
                    stroke="#E05A47"
                    strokeWidth="8"
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={2 * Math.PI * 76}
                    strokeDashoffset={2 * Math.PI * 76 * (1 - flowProgress)}
                    className="transition-all duration-300"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                  <span className="font-mono text-3xl font-bold text-white tracking-tight leading-none">
                    {formatFocusTime(secondsRemaining)}
                  </span>
                  <div className="mt-1.5 flex flex-col items-center justify-center text-center leading-tight">
                    <span className="text-xs font-bold tracking-[0.16em] uppercase text-[#9CA39E]">
                      FLOW STATE
                    </span>
                    <span className="text-xs font-semibold tracking-[0.14em] uppercase text-[#6EE7B7] mt-0.5">
                      CURRENT BLOCK
                    </span>
                  </div>
                </div>
              </div>

              {/* Enter Flow State Button */}
              <button
                type="button"
                onClick={toggleFlowTimer}
                className={cn(buttonClass({ variant: "accent" }), "w-full gap-2")}
              >
                {isTimerRunning ? (
                  <>
                    <Pause className="w-4 h-4 fill-current" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>Start focus</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={resetFocus}
                    disabled={!timerTouched}
                aria-label="Reset focus timer"
                className="w-full mt-1 min-h-11 text-xs font-semibold text-stone-300 hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
            </div>

            {/* 2. Daily Rituals 2×2 Photo-Backed Overlay Grid */}
            <div className={cn(cardClass({ size: "lg" }), "p-5")}>
              <div className="flex items-center justify-between mb-3.5">
                <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917] dark:text-[#F4F1EA]">
                  DAILY NON-NEGOTIABLES
                </span>
                <span className="text-xs font-semibold text-[#2D6A4F] dark:text-[#34D399]">
                  {completedRitualsCount} / {RITUAL_DEFS.length} Done
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {RITUAL_DEFS.map((ritual) => {
                  const isDone = !!rituals[ritual.id];
                  return (
                    <div
                      key={ritual.id}
                      role="checkbox"
                    tabIndex={0}
                    aria-label={ritual.title}
                    aria-checked={Boolean(rituals[ritual.id])}
                    aria-disabled={ritualsLocked}
                    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!ritualsLocked) toggleRitual(ritual.id); } }}
                    onClick={() => { if (!ritualsLocked) toggleRitual(ritual.id); }}
                      className={cn(cardClass({ size: "sm", interactive: true }), "p-3.5 flex flex-col justify-between min-h-[118px] group", ritualsLocked && "opacity-60 cursor-not-allowed")}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-[#1C1917]/10 dark:border-white/10 bg-stone-100 dark:bg-[#1C221E] shadow-2xs">
                          <img
                            src={ritual.photoUrl}
                            alt={ritual.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            loading="lazy"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = "https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=300&q=75";
                            }}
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

            {/* 3. 3-Column Execution Metrics Mini-Card */}
            <div className={cn(cardClass({ size: "md" }), "p-4 grid grid-cols-3 gap-2 text-center")}>
              <div className="bg-[#F6F3EC] rounded-2xl p-2.5">
                <div className="text-xs font-bold uppercase text-[#6B645A]">TASKS DONE</div>
                <div className="text-lg font-bold text-[#1C1917] mt-0.5">
                  {allTasks.filter((t) => t.status === "completed").length}
                </div>
              </div>
              <div className="bg-[#F6F3EC] rounded-2xl p-2.5">
                <div className="text-xs font-bold uppercase text-[#6B645A]">CURRENT BLOCK</div>
                <div className="text-lg font-bold text-[#2D6A4F] mt-0.5">
                  {Math.floor((targetMinutes * 60 - secondsRemaining) / 60)}m
                </div>
              </div>
              <div className="bg-[#F6F3EC] rounded-2xl p-2.5">
                <div className="text-xs font-bold uppercase text-[#6B645A]">RITUALS</div>
                <div className="text-lg font-bold text-[#B8432F] mt-0.5">
                  {completedRitualsCount} / {RITUAL_DEFS.length}
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
      )}

      {/* ── 6. Portaled Modals ── */}
      {showAddTask && (
        <TaskComposerModal
          defaultDate={addDate}
          projects={projects}
          selectedProjectId={activeProjectId || ""}
          onAdd={handleAddTask}
          onClose={() => setShowAddTask(false)}
        />
      )}

      {/* Edit Task Modal */}
      {editingTask && (
        <TaskComposerModal
          defaultDate={editingTask.dueDate || selectedDate}
          initialTask={editingTask}
          projects={projects}
          selectedProjectId={editingTask.projectId || ""}
          onSave={(updates) => handleUpdateTask(editingTask.id, updates)}
          onClose={() => setEditingTask(null)}
        />
      )}

      {/* Add Project Modal */}
      {showAddProject && (
        <AddProjectModal
          onAdd={handleAddProject}
          onClose={() => setShowAddProject(false)}
        />
      )}

      {/* In-app confirm for deleting a project */}
      {projectToDelete && (
        <ConfirmDeleteProjectSheet
          project={projectToDelete}
          taskCount={allTasks.filter((t) => t.projectId === projectToDelete.id).length}
          onConfirm={async () => {
            const ok = await handleDeleteProject(projectToDelete.id, projectToDelete.name);
            if (ok) setProjectToDelete(null);
          }}
          onClose={() => setProjectToDelete(null)}
        />
      )}
    </div>
  );
}

const PRIORITY_LABEL: Record<TaskPriority, string> = {
  high: "High priority",
  medium: "Medium priority",
  low: "Low priority",
};

// ── History row: reopen (un-complete) or delete a finished task ──────────────
function HistoryRowActions({
  task,
  onToggle,
  onDelete,
}: {
  task: Task;
  onToggle: (t: Task) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex items-center shrink-0">
      <button
        onClick={() => onToggle(task)}
        type="button"
        aria-label={`Mark not done: ${task.title}`}
        title="Mark not done"
        className="press w-11 h-11 rounded-full text-[#6B645A] hover:text-[#1C1917] hover:bg-[#EFECE4] flex items-center justify-center cursor-pointer"
      >
        <RotateCcw className="w-4 h-4" />
      </button>
      <button
        onClick={() => onDelete(task.id)}
        type="button"
        aria-label={`Delete task: ${task.title}`}
        title="Delete task"
        className="press w-11 h-11 rounded-full text-[#6B645A] hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}

// ── Confirm sheet for deleting a project (in-app, not a browser dialog) ───────────
function ConfirmDeleteProjectSheet({
  project,
  taskCount,
  onConfirm,
  onClose,
}: {
  project: Project;
  taskCount: number;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={`Delete "${project.name}"?`}
      description={
        taskCount > 0
          ? `Its ${plural(taskCount, "task")} will move to General. They won't be deleted.`
          : "This project has no tasks."
      }
      onClose={onClose}
      size="sm"
      footer={(
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            data-autofocus
            className={cn(buttonClass({ variant: "soft", size: "md" }), "flex-1")}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy}
            aria-busy={busy}
            className="press bg-[#C94A38] hover:bg-[#B23D2D] text-white flex-1 min-h-11 rounded-full text-sm font-semibold shadow-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {busy ? "Deleting…" : "Delete"}
          </button>
        </div>
      )}
    >
      <p className="text-sm text-[#57534E]">You can&rsquo;t undo this.</p>
    </Sheet>
  );
}

// ── Photo-Backed Scheduled Task Card Component (image_cc501e.jpg) ──────────────
function TaskCardItem({
  task,
  projectName,
  onToggle,
  onDelete,
  onEdit,
  onFocus,
  isOverdue = false,
}: {
  task: Task;
  projectName?: string;
  onToggle: (t: Task) => void;
  onDelete: (id: string) => void;
  onEdit: (t: Task) => void;
  onFocus: (t: Task) => void;
  isOverdue?: boolean;
}) {
  const done = task.status === "completed";
  const priority = task.priority;
  const thumb = resolveTaskThumbnail(task.title, projectName);

  return (
    <div
      className={cn(
        "bg-[#FCFBF9] dark:bg-[#141916] rounded-[24px] p-3.5 border border-[#1C1917]/[0.06] dark:border-white/[0.08] shadow-xs flex items-center gap-2 sm:gap-3 transition-all",
        done && "opacity-60 bg-[#F6F3EC] dark:bg-[#181E1A]",
        isOverdue && !done && "border-rose-200/80 bg-rose-50/30 dark:bg-[#1E1616] dark:border-[#E05A47]/30"
      )}
    >
      {/* Left Photo (w-12 h-12 shrink-0) */}
      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl overflow-hidden shrink-0 shadow-2xs bg-[#EFECE4]">
        <img
          src={thumb}
          alt=""
          className="w-full h-full object-cover"
          loading="lazy"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = "https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=300&q=75";
          }}
        />
      </div>

      {/* Middle Info: tapping it opens the task for editing */}
      <button
        type="button"
        onClick={() => onEdit(task)}
        aria-label={`Edit task: ${task.title}`}
        className="min-w-0 flex-1 text-left cursor-pointer rounded-xl -m-1 p-1 outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F]/50"
      >
        <span className="block text-xs font-bold tracking-wider uppercase text-[#6B645A] truncate">
          {projectName ? projectName.toUpperCase() : "GENERAL"}
        </span>
        <span
          className={cn(
            "block font-sans font-bold text-sm text-[#1C1917] dark:text-[#F4F1EA] leading-snug line-clamp-2 mt-0.5 break-words",
            done && "line-through text-[#6B645A]"
          )}
        >
          {task.title}
        </span>

        {/* Meta Pills Row */}
        <span className="flex items-center gap-1.5 mt-1.5 flex-wrap">
          {priority === "high" && (
            <span className="whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-bold bg-[#FADCD5]/80 text-[#B8432F] dark:bg-[#2A1816] dark:text-[#F87171] dark:border dark:border-[#E05A47]/25">
              {PRIORITY_LABEL.high}
            </span>
          )}
          {priority === "medium" && (
            <span className="whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium bg-[#EFECE4] dark:bg-[#1C221E] text-[#57534E] dark:text-[#9CA39E]">
              {PRIORITY_LABEL.medium}
            </span>
          )}
          {priority === "low" && (
            <span className="whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium bg-[#EFECE4] dark:bg-[#1C221E] text-[#57534E] dark:text-[#9CA39E]">
              {PRIORITY_LABEL.low}
            </span>
          )}
          <span className="text-xs font-mono text-[#6B645A] whitespace-nowrap">
            {task.dueDate ? formatShortDate(task.dueDate) : "Today"}
          </span>
        </span>
      </button>

      {/* Right Actions */}
      <div className="flex items-center gap-0.5 shrink-0">
        {!done && (
          <button
            onClick={() => onFocus(task)}
            type="button"
            className="press w-11 h-11 rounded-full bg-[#191D1A] hover:bg-[#2D6A4F] text-white flex items-center justify-center cursor-pointer shadow-2xs shrink-0"
            title="Focus on task"
            aria-label={`Start focus: ${task.title}`}
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </button>
        )}

        <button
          onClick={() => onToggle(task)}
          type="button"
          aria-label={done ? `Mark incomplete: ${task.title}` : `Complete task: ${task.title}`}
          className={cn(
            "w-11 h-11 rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0",
            done
              ? "bg-[#2D6A4F] text-white"
              : "bg-[#EFECE4] hover:bg-[#2D6A4F] hover:text-white text-[#57534E]"
          )}
        >
          <Check className="w-4 h-4 stroke-[2.5]" />
        </button>

        <button
          onClick={() => onDelete(task.id)}
          type="button"
          aria-label={`Delete task: ${task.title}`}
          title="Delete task"
          className="press w-11 h-11 rounded-full text-[#6B645A] hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

// ── Portaled "Schedule Deep Work or Task" Composer Modal (image_cc4f9d.jpg bottom half) ──
function TaskComposerModal({
  defaultDate,
  initialTask,
  projects,
  selectedProjectId,
  onAdd,
  onSave,
  onClose,
}: {
  defaultDate: string;
  initialTask?: Task;
  projects: Project[];
  selectedProjectId: string;
  onAdd?: (
    title: string,
    desc: string,
    dueDate: string,
    priority: TaskPriority | "none",
    projectId?: string
  ) => unknown;
  onSave?: (updates: Partial<Task>) => unknown;
  onClose: () => void;
}) {
  // A second tap while the first save is in flight must not create a duplicate.
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState(initialTask?.title ?? "");
  const [desc, setDesc] = useState((initialTask?.description ?? "").replace(/(?:^|\n)Focus target: \d+ min\s*$/, "").trim());
  const [dueDate, setDueDate] = useState(initialTask?.dueDate ?? defaultDate);
  // New tasks start with no priority; an edited task keeps its own (null = none).
  const [priority, setPriority] = useState<TaskPriority | "none">(
    initialTask?.priority ?? "none"
  );
  const [activeProjectId, setActiveProjectId] = useState(
    initialTask?.projectId ?? selectedProjectId
  );
  const [focusBlocks, setFocusBlocks] = useState((taskFocusMinutes(initialTask?.description) || 25) / 25);
  // New tasks can't be dated in the past; an overdue task being edited keeps its date valid.
  const today = todayString();
  const minDate = initialTask?.dueDate && initialTask.dueDate < today ? initialTask.dueDate : today;

  const activeProjectName =
    projects.find((p) => p.id === activeProjectId)?.name || "General";

  // Real-time matched photograph preview
  const matchedPhoto = useMemo(
    () => resolveTaskThumbnail(title, activeProjectName),
    [title, activeProjectName]
  );

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!title.trim() || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await submit();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const submit = async () => {
    // A cleared date field falls back to the task's date instead of saving "".
    const date = dueDate || initialTask?.dueDate || defaultDate;
    if (initialTask && onSave) {
      await onSave({
        title: title.trim(),
        description: withFocusTarget(desc, focusBlocks),
        dueDate: date,
        priority: priority === "none" ? null : priority,
        projectId: activeProjectId,
      });
    } else if (onAdd) {
      await onAdd(title.trim(), withFocusTarget(desc, focusBlocks), date, priority, activeProjectId);
    }
  };

  return (
    <Sheet
      eyebrow="PLAN YOUR DAY"
      title={initialTask ? "Edit task" : "Add task"}
      onClose={onClose}
      size="lg"
      closeLabel="Close task editor"
      bodyClassName="px-6"
      footer={(
        <div className="space-y-1">
          <button
            type="submit"
            form="task-composer-form"
            disabled={!title.trim() || submitting}
            aria-busy={submitting}
            className="press w-full bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-3.5 text-sm font-semibold shadow-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting ? "Saving…" : initialTask ? "Save changes" : "Add task"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-11 text-xs font-semibold text-[#6B645A] hover:text-[#1C1917] transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}
    >
      <form id="task-composer-form" onSubmit={handleSubmit} className="space-y-4">
          {/* 1. Task title input with photo preview */}
        <div className="bg-[#F6F3EC] rounded-[20px] p-3.5 flex items-center justify-between gap-3 border border-[#1C1917]/[0.06]">
          <div className="min-w-0 flex-1">
            <label htmlFor="task-composer-title" className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] block">
              TASK
            </label>
            <input
              id="task-composer-title"
              data-autofocus
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What needs to be done?"
              maxLength={120}
              enterKeyHint="done"
              autoComplete="off"
              className="w-full bg-transparent text-sm font-bold text-[#1C1917] focus:outline-none mt-1 placeholder:text-stone-400 placeholder:font-normal"
            />
          </div>

          {/* Photo preview (decorative) */}
          <div className="w-14 h-14 rounded-2xl overflow-hidden relative shrink-0 shadow-2xs bg-[#EFECE4]">
            <img
              src={matchedPhoto}
              alt=""
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Optional Notes Input (Preserves Test & Integration Contracts) */}
        <div>
          <label htmlFor="task-composer-notes" className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] block mb-1">
            NOTES (OPTIONAL)
          </label>
          <textarea
            id="task-composer-notes"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Links, details, anything useful…"
            rows={2}
            maxLength={1000}
            className="w-full bg-[#F6F3EC] rounded-2xl p-3 text-xs text-[#1C1917] border border-[#1C1917]/[0.06] focus:outline-none focus:border-[#E05A47] resize-none"
          />
        </div>

        {/* 2. Project Selector Pills */}
        <div role="group" aria-labelledby="task-composer-project-label">
          <span id="task-composer-project-label" className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A] block mb-1.5">
            PROJECT
          </span>
          {projects.length === 0 ? (
            <p className="text-xs text-[#6B645A] italic">No projects yet. The task will go under General.</p>
          ) : (
            <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-1">
              <button
                type="button"
                onClick={() => setActiveProjectId("")}
                aria-pressed={!activeProjectId}
                className={cn(
                  "px-3.5 min-h-11 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer inline-flex items-center gap-1.5",
                  !activeProjectId ? "bg-[#191D1A] text-white shadow-xs" : "bg-[#EFECE4] text-[#57534E] hover:text-[#1C1917]"
                )}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: !activeProjectId ? "#6EE7B7" : "#A8A29E" }} />
                General
              </button>
              {projects.map((p) => {
                const active = activeProjectId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveProjectId(p.id)}
                    aria-pressed={active}
                    className={cn(
                      "px-3.5 min-h-11 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer inline-flex items-center gap-1.5",
                      active
                        ? "bg-[#191D1A] text-white shadow-xs"
                        : "bg-[#EFECE4] text-[#57534E] hover:text-[#1C1917]"
                    )}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: active ? "#6EE7B7" : p.color }}
                    />
                    {p.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. Priority (None / High / Medium / Low) */}
        <div role="group" aria-labelledby="task-composer-priority-label">
          <div className="flex items-center justify-between mb-1.5">
            <span id="task-composer-priority-label" className="text-xs font-bold tracking-[0.14em] uppercase text-[#6B645A]">
              PRIORITY
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setPriority("none")}
              aria-pressed={priority === "none"}
              className={cn(
                "p-3 rounded-2xl border text-center transition-all cursor-pointer",
                priority === "none"
                  ? "bg-[#191D1A] border-[#191D1A] text-white shadow-2xs font-bold"
                  : "bg-[#F6F3EC] border-[#1C1917]/[0.06] text-[#57534E] hover:text-[#1C1917]"
              )}
            >
              <Circle className="w-4 h-4 mx-auto mb-1" aria-hidden="true" />
              <p className="text-xs font-bold leading-tight">No priority</p>
            </button>

            <button
              type="button"
              onClick={() => setPriority("high")}
              aria-pressed={priority === "high"}
              className={cn(
                "p-3 rounded-2xl border text-center transition-all cursor-pointer",
                priority === "high"
                  ? "bg-[#FADCD5]/80 border-[#E05A47]/40 text-[#991B1B] shadow-2xs font-bold"
                  : "bg-[#F6F3EC] border-[#1C1917]/[0.06] text-[#57534E] hover:text-[#1C1917]"
              )}
            >
              <Sunrise className="w-4 h-4 mx-auto mb-1 text-[#B8432F]" />
              <p className="text-xs font-bold leading-tight">High priority</p>
              <p className="text-xs opacity-75 mt-0.5">Hard</p>
            </button>

            <button
              type="button"
              onClick={() => setPriority("medium")}
              aria-pressed={priority === "medium"}
              className={cn(
                "p-3 rounded-2xl border text-center transition-all cursor-pointer",
                priority === "medium"
                  ? "bg-[#FEF3C7] border-[#F59E0B]/40 text-[#92400E] shadow-2xs font-bold"
                  : "bg-[#F6F3EC] border-[#1C1917]/[0.06] text-[#57534E] hover:text-[#1C1917]"
              )}
            >
              <Sun className="w-4 h-4 mx-auto mb-1 text-amber-600" />
              <p className="text-xs font-bold leading-tight">Medium priority</p>
              <p className="text-xs opacity-75 mt-0.5">Medium</p>
            </button>

            <button
              type="button"
              onClick={() => setPriority("low")}
              aria-pressed={priority === "low"}
              className={cn(
                "p-3 rounded-2xl border text-center transition-all cursor-pointer",
                priority === "low"
                  ? "bg-[#E0F2E9] border-[#2D6A4F]/40 text-[#1B4332] shadow-2xs font-bold"
                  : "bg-[#F6F3EC] border-[#1C1917]/[0.06] text-[#57534E] hover:text-[#1C1917]"
              )}
            >
              <Moon className="w-4 h-4 mx-auto mb-1 text-[#2D6A4F]" />
              <p className="text-xs font-bold leading-tight">Low priority</p>
              <p className="text-xs opacity-75 mt-0.5">Easy</p>
            </button>
          </div>
        </div>

        {/* 4. Due Date & Focus Target 2-Column Row */}
        <div className="grid grid-cols-2 gap-3">
          {/* Due date */}
          <div className="bg-[#F6F3EC] rounded-2xl p-3 border border-[#1C1917]/[0.06]">
            <label htmlFor="task-composer-date" className="text-xs font-bold tracking-wider uppercase text-[#6B645A] flex items-center gap-1">
              <Calendar className="w-3 h-3" aria-hidden="true" /> DUE DATE
            </label>
            <input
              id="task-composer-date"
              type="date"
              required
              min={minDate}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="date-field-left block w-full min-w-0 min-h-11 p-0 appearance-none bg-transparent text-left text-xs font-bold text-[#1C1917] dark:text-[#F4F1EA] mt-0.5 focus:outline-none"
            />
          </div>

          {/* Focus Target Stepper */}
          <div className="bg-[#F6F3EC] rounded-2xl p-3 border border-[#1C1917]/[0.06] flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-[#6B645A] flex items-center gap-1">
                <Clock className="w-3 h-3" /> FOCUS TARGET
              </span>
              <p className="text-xs font-bold text-[#1C1917] mt-1">
                {focusBlocks * 25} min
              </p>
            </div>

            <div className="flex items-center gap-0.5 bg-white dark:bg-white/[0.08] rounded-full shadow-2xs border border-[#1C1917]/[0.06] dark:border-white/[0.12]">
              <button
                type="button"
                aria-label="Decrease focus target"
                onClick={() => setFocusBlocks((prev) => Math.max(1, prev - 1))}
                disabled={focusBlocks <= 1}
                className="press w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-[#57534E] hover:bg-[#EFECE4] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                -
              </button>
              <span className="text-xs font-bold px-0.5 tabular-nums text-[#1C1917] dark:text-[#F4F1EA]" aria-hidden="true">
                {focusBlocks}
              </span>
              <button
                type="button"
                aria-label="Increase focus target"
                onClick={() => setFocusBlocks((prev) => Math.min(6, prev + 1))}
                disabled={focusBlocks >= 6}
                className="press w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-[#57534E] hover:bg-[#EFECE4] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                +
              </button>
            </div>
          </div>
        </div>

      </form>
    </Sheet>
  );
}

// ── Add Project / Workspace Modal ─────────────────────────────────────────────
function AddProjectModal({
  onAdd,
  onClose,
}: {
  onAdd: (name: string, color: string) => Promise<unknown> | unknown;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  // A second tap (or Enter) while creating must not create a duplicate project.
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!name.trim() || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await onAdd(name, color);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="New project"
      onClose={onClose}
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
            onClick={submit}
            disabled={!name.trim() || saving}
            aria-busy={saving}
            className={cn(buttonClass({ variant: "accent" }), "flex-1")}
          >
            {saving ? "Creating…" : "Create project"}
          </button>
        </div>
      )}
    >
      <div>
        <label htmlFor="new-project-name" className="text-xs font-bold text-[#1C1917] block mb-1">
          Project name
        </label>
        <input
          id="new-project-name"
          data-autofocus
          className="w-full bg-[#F6F3EC] rounded-2xl px-4 py-2.5 text-sm font-semibold text-[#1C1917] border border-[#1C1917]/10 focus:outline-none focus:border-[#E05A47]"
          placeholder="e.g. Work, Study, Home"
          value={name}
          maxLength={60}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }}
        />
      </div>
      <div role="group" aria-labelledby="new-project-color-label">
        <span id="new-project-color-label" className="text-xs font-bold text-[#1C1917] flex items-center gap-1.5 mb-2">
          <Palette className="w-3.5 h-3.5" aria-hidden="true" /> Colour
        </span>
        <div className="flex gap-2.5 flex-wrap">
          {PROJECT_COLORS.map((c, i) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              type="button"
              aria-label={`Colour ${i + 1}`}
              aria-pressed={color === c}
              className={cn(
                "w-11 h-11 rounded-full transition-transform active:scale-95 cursor-pointer flex items-center justify-center text-white",
                color === c && "ring-2 ring-offset-2 ring-[#1C1917] dark:ring-[#F4F1EA] ring-offset-[#FCFBF9] dark:ring-offset-[#141916]"
              )}
              style={{ backgroundColor: c }}
            >
              {color === c && <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
