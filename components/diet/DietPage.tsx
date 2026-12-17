"use client";
import { notifyAiLimit } from "@/lib/ai/limitPrompt";
import { useRouter, useSearchParams } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import { DEFAULT_MACRO_GOALS, validMealMacros } from "@/lib/nutrition/goals";

import React, { useState, useEffect, useRef } from "react";
import NextImage from "next/image";
import { useSession } from "next-auth/react";
import { useFirebaseAuth } from "@/components/FirebaseAuthProvider";
import {
  Plus,
  Minus,
  Utensils,
  Camera,
  Trash2,
  X,
  Loader2,
  Settings,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Bookmark,
  BookmarkPlus,
  Search,
  Mic,
  Check,
  Pencil,
  Calendar,
} from "lucide-react";
import { lazySafe, LoadFailedSheet } from "@/lib/lazySafe";
import { preloadWhenIdle } from "@/lib/preload";
import AvailableMicronutrients from "@/components/diet/AvailableMicronutrients";
import MacroDonutBreakdown from "@/components/diet/MacroDonutBreakdown";
import MealDishList from "@/components/diet/MealDishList";
import { mealDishes } from "@/lib/nutrition/dish-breakdown";
import { resolveDishThumbnail, formatMealTimeAndCategory } from "@/lib/diet/dishMatcher";
import { cn, todayString, formatDate, localDateString } from "@/lib/utils";
import {
  getMeals,
  addMeal,
  updateMeal,
  deleteMeal,
  getMacroGoals,
  saveMacroGoals,
  getMealTemplates,
  saveMealTemplate,
  updateMealTemplate,
  deleteMealTemplate,
} from "@/lib/firestore";
import { setDietContext } from "@/lib/orbitContext";
// import { useToast } from "@/components/ui/Toast";
import type { MealEntry, MealMacros, MacroGoals, MealTemplate } from "@/types";
import EmptyState from "@/components/ui/EmptyState";
import Sheet from "@/components/ui/Sheet";
import { flushUndoables, runUndoable } from "@/lib/undoableAction";
import { FuelPageSkeleton } from "@/components/ui/PageSkeletons";
import { plural } from "@/lib/plural";
import {
  MEAL_SLOTS,
  type MealSlot,
  batchSummary,
  calorieBalance,
  checkMealFields,
  clampToToday,
  goalsProblem,
  GOAL_RANGES,
  hasDishMatch,
  mealTimestampFor,
  mergeMealMacros,
  plainCategoryLabel,
  saveMealBatch,
  shortDayLabel,
  slotForHour,
  slotOfMeal,
} from "@/lib/nutrition/fuel-ui";

const defaultGoals: MacroGoals = DEFAULT_MACRO_GOALS;

// ── Main Component ────────────────────────────────────────────────────────────
// Opened on demand, so they are not part of the page's first download.
const MealScannerModal = lazySafe(() => import("@/components/diet/MealScannerModal"), LoadFailedSheet);
const VoiceMealModal = lazySafe(() => import("@/components/diet/VoiceMealModal"), LoadFailedSheet);

export default function DietPage() {
  useEffect(() => preloadWhenIdle(() => import("@/components/diet/MealScannerModal"), () => import("@/components/diet/VoiceMealModal")), []);
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const { data: session } = useSession();
  const { firebaseUser, isReady } = useFirebaseAuth();
  const userId = firebaseUser?.uid ?? (session?.user as any)?.id ?? session?.user?.email ?? "";
  // const { toast } = useToast();

  const [date, setDate] = useState(todayString());
  const [meals, setMeals] = useState<MealEntry[]>([]);
  // Meals deleted in the last few seconds (Undo still possible); refetches skip them.
  const pendingDeleteIds = useRef(new Set<string>());
  const dateRef = useRef(date);
  dateRef.current = date;
  const withoutPendingDeletes = (list: MealEntry[]) =>
    pendingDeleteIds.current.size ? list.filter((m) => !pendingDeleteIds.current.has(m.id)) : list;
  // Leaving the page writes any pending deletes so other screens agree.
  useEffect(() => () => flushUndoables(), []);
  const [goals, setGoals] = useState<MacroGoals | null>(null);
  // False until the user has saved their own goals; defaults are never shown as theirs.
  const [goalsSet, setGoalsSet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const mealSavePending = useRef(false);
  const [savingMeal, setSavingMeal] = useState(false);

  // Modals state
  const [showAddMeal, setShowAddMeal] = useState(false);
  const [scanDraft, setScanDraft] = useState<{ name: string; macros: MealMacros; incomplete?: boolean } | null>(null);
  const [showGoals, setShowGoals] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [scannerMode, setScannerMode] = useState<"plate" | "barcode">("plate");
  const [showSaved, setShowSaved] = useState(false);
  const [showVoiceMeal, setShowVoiceMeal] = useState(false);
  const [templates, setTemplates] = useState<MealTemplate[]>([]);
  const [savingTemplate, setSavingTemplate] = useState<{ name: string; macros: MealMacros } | null>(null);

  useEffect(() => {
    const action = searchParams?.get("action");
    if (action === "scan") { setScannerMode("plate"); setShowScanner(true); }
    if (action === "voice") setShowVoiceMeal(true);
    if (action === "manual") setShowAddMeal(true);
    if (["scan", "voice", "manual"].includes(action || "")) router.replace("/dashboard/diet", { scroll: false });
  }, [searchParams, router]);

  // Expanded meal card accordion
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [editingMeal, setEditingMeal] = useState<MealEntry | null>(null);

  // Load the selected day's meals, goals, and saved meal templates.
  useEffect(() => {
    if (!userId || !firebaseUser || !isReady) {
      setMeals([]);
      return;
    }

    let cancelled = false;
    const requestedDate = date;
    // A slow answer for a day the user has already left must not overwrite the new day.
    const stale = () => cancelled || requestedDate !== dateRef.current;

    const loadDietData = async () => {
      setLoading(true);
      setLoadError(false);
      setExpandedMealId(null);
      const [mealResult, goalResult, templateResult] = await Promise.allSettled([
        (getMeals as any)(userId, requestedDate),
        (getMacroGoals as any)(userId),
        (getMealTemplates as any)(userId),
      ]);
      if (stale()) return;

      if (mealResult.status === "fulfilled") {
        const loadedMeals = Array.isArray(mealResult.value) ? mealResult.value : [];
        setMeals(withoutPendingDeletes(loadedMeals));
      } else {
        console.error("Failed to load meals:", mealResult.reason);
        setMeals([]);
        setLoadError(true);
      }

      if (goalResult.status === "fulfilled") {
        const goalData = goalResult.value;
        setGoals(goalData ? { ...defaultGoals, ...goalData } : defaultGoals);
        setGoalsSet(Boolean(goalData));
      } else {
        console.error("Failed to load macro goals:", goalResult.reason);
      }

      if (templateResult.status === "fulfilled") {
        setTemplates(Array.isArray(templateResult.value) ? templateResult.value : []);
      } else {
        console.error("Failed to load saved meals:", templateResult.reason);
      }

      setLoading(false);
    };

    void loadDietData();

    return () => {
      cancelled = true;
    };
  }, [userId, date, firebaseUser, isReady, reloadKey]);

  // Listen for real-time Orbit / studio mutations across windows or copilot
  useEffect(() => {
    if (!userId || typeof window === "undefined") return;
    const handleDataRefresh = (e: Event) => {
      const customEvent = e as CustomEvent;
      const domain = customEvent.detail?.domain;
      if (!domain || domain === "meals" || domain === "diet") {
        const requestedDate = date;
        (getMeals as any)(userId, requestedDate)
          .then((loadedMeals: any[]) => {
            if (requestedDate !== dateRef.current) return;
            if (Array.isArray(loadedMeals)) {
              setLoadError(false);
              setMeals(withoutPendingDeletes(loadedMeals));
            }
          })
          .catch((err: any) => console.error("Error refreshing meals:", err));
      }
    };

    window.addEventListener("satat:data-refresh", handleDataRefresh);
    return () => window.removeEventListener("satat:data-refresh", handleDataRefresh);
  }, [userId, date]);

  const totals = meals.reduce<MealMacros>(
    (acc, meal) => ({
      calories: acc.calories + (Number(meal.macros.calories) || 0),
      proteinG: acc.proteinG + (Number(meal.macros.proteinG) || 0),
      carbsG: acc.carbsG + (Number(meal.macros.carbsG) || 0),
      fatG: acc.fatG + (Number(meal.macros.fatG) || 0),
      ...(acc.fiberG != null || meal.macros.fiberG != null
        ? { fiberG: (acc.fiberG || 0) + (Number(meal.macros.fiberG) || 0) }
        : {}),
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );

  const today = todayString();
  const isToday = date === today;
  const dayLabel = isToday ? "today" : shortDayLabel(date);
  const targetCalories = goals?.calories ?? DEFAULT_MACRO_GOALS.calories;
  const calorieState = calorieBalance(targetCalories, totals.calories);
  const remainingCalories = calorieState.amount;
  // Goals shown on screen only when the user has set them.
  const shownGoals = goalsSet ? goals : null;
  const proteinToGo = shownGoals ? Math.max(0, Math.round(shownGoals.proteinG - totals.proteinG)) : 0;

  // Keep Orbit's diet context in sync so it can answer meal-specific questions.
  useEffect(() => {
    if (!userId) return;

    setDietContext({
      meals: meals.map((meal) => ({
        name: meal.name,
        calories: Math.round(meal.macros.calories),
        proteinG: Math.round(meal.macros.proteinG),
        carbsG: Math.round(meal.macros.carbsG),
        fatG: Math.round(meal.macros.fatG),
      })),
      totals: {
        calories: Math.round(totals.calories),
        proteinG: Math.round(totals.proteinG),
        carbsG: Math.round(totals.carbsG),
        fatG: Math.round(totals.fatG),
      },
      goals: shownGoals
        ? {
            calories: Math.round(shownGoals.calories),
            proteinG: Math.round(shownGoals.proteinG),
            carbsG: Math.round(shownGoals.carbsG),
            fatG: Math.round(shownGoals.fatG),
          }
        : null,
      date,
    } as any, userId);
  }, [userId, date, meals, shownGoals, totals.calories, totals.proteinG, totals.carbsG, totals.fatG]);

  const changeDate = (days: number) => {
    setDate((current) => {
      const next = new Date(`${current}T12:00:00`);
      next.setDate(next.getDate() + days);
      return clampToToday(localDateString(next), todayString());
    });
  };

  // Adds a saved meal to the list only if it belongs to the day on screen.
  const appendIfShown = (created: MealEntry) => {
    if (created.date && created.date !== dateRef.current) return;
    setMeals((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
  };

  const handleAddMeal = async (meal: Omit<MealEntry, "id">) => {
    if (mealSavePending.current) return false;
    mealSavePending.current = true;
    setSavingMeal(true);
    try {
      const created = await (addMeal as any)(meal);
      appendIfShown(created);
      if (!expandedMealId) {
        setExpandedMealId(created.id);
      }
      setShowAddMeal(false);
      setScanDraft(null);
      setShowScanner(false);
      toast(`Logged ${created.name || "meal"}`, "success");
      return true;
    } catch (error) {
      console.error("Failed to add meal:", error);
      toast("Could not save this meal. Check the nutrition values and try again.", "error");
      return false;
    } finally {
      mealSavePending.current = false;
      setSavingMeal(false);
    }
  };

  // Meal ideas open the add form prefilled so the user checks the numbers before logging.
  const openMealIdea = (name: string, macros: MealMacros) => {
    setScanDraft({ name, macros });
    setShowAddMeal(true);
  };

  const handleDeleteMeal = async (mealId: string) => {
    const meal = meals.find((m) => m.id === mealId);
    if (!meal) return;
    const index = meals.indexOf(meal);
    setMeals((prev) => prev.filter((m) => m.id !== mealId));
    if (expandedMealId === mealId) setExpandedMealId(null);

    // Written after 5 s unless the user taps Undo.
    pendingDeleteIds.current.add(mealId);
    const handle = runUndoable({
      delayMs: 5000,
      commit: () => (deleteMeal as any)(mealId, userId),
      restore: () =>
        setMeals((prev) => {
          // If the user has moved to another day, the meal reappears when they come back.
          if (meal.date && meal.date !== dateRef.current) return prev;
          if (prev.some((m) => m.id === mealId)) return prev;
          const next = [...prev];
          next.splice(Math.min(Math.max(index, 0), next.length), 0, meal);
          return next;
        }),
      onFailed: (error) => {
        console.error("Failed to delete meal:", error);
        toast("Couldn't delete the meal. Please try again.", "error");
      },
    });
    toast("Meal deleted", "info", {
      action: { label: "Undo", onClick: () => handle.undo() },
      durationMs: 5000,
    });
    await handle.done;
    pendingDeleteIds.current.delete(mealId);
  };

  /** Resolves true when saved; false keeps the edit sheet open with the user's changes. */
  const handleUpdateMeal = async (mealId: string, updates: Partial<MealEntry>): Promise<boolean> => {
    try {
      await updateMeal(mealId, updates);
      setMeals((prev) => prev.map((m) => (m.id === mealId ? { ...m, ...updates } : m)));
      toast("Meal updated", "success");
      return true;
    } catch (error) {
      console.error("Failed to update meal:", error);
      toast("Couldn't save your changes. Check your connection and try again.", "error");
      return false;
    }
  };

  const goalsSavePending = useRef(false);
  const handleSaveGoals = async (nextGoals: MacroGoals): Promise<boolean> => {
    if (goalsSavePending.current) return false;
    goalsSavePending.current = true;
    try {
      await (saveMacroGoals as any)(userId, nextGoals);
      setGoals(nextGoals);
      setGoalsSet(true);
      setShowGoals(false);
      toast("Goals saved", "success");
      return true;
    } catch (error) {
      console.error("Failed to save macro goals:", error);
      toast("Couldn't save your goals. Please try again.", "error");
      return false;
    } finally {
      goalsSavePending.current = false;
    }
  };

  const templateSavePending = useRef(false);
  const handleSaveTemplate = async (template: Omit<MealTemplate, "id">): Promise<boolean> => {
    if (templateSavePending.current) return false;
    templateSavePending.current = true;
    try {
      const saved = await (saveMealTemplate as any)(template);
      setTemplates((prev) => {
        const next = saved?.id ? saved : { ...template, id: crypto.randomUUID() };
        return [...prev, next];
      });
      setSavingTemplate(null);
      toast(`Saved "${template.name}" to your saved meals`, "success");
      return true;
    } catch (error) {
      console.error("Failed to save meal template:", error);
      toast("Couldn't save this meal for later. Please try again.", "error");
      return false;
    } finally {
      templateSavePending.current = false;
    }
  };

  const handleDeleteTemplate = (templateId: string) => {
    const template = templates.find((t) => t.id === templateId);
    if (!template) return;
    const index = templates.indexOf(template);
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));

    // Written after 5 s unless the user taps Undo.
    const handle = runUndoable({
      delayMs: 5000,
      commit: () => (deleteMealTemplate as any)(templateId, userId),
      restore: () =>
        setTemplates((prev) => {
          if (prev.some((t) => t.id === templateId)) return prev;
          const next = [...prev];
          next.splice(Math.min(Math.max(index, 0), next.length), 0, template);
          return next;
        }),
      onFailed: (error) => {
        console.error("Failed to delete meal template:", error);
        toast("Couldn't delete the saved meal. Please try again.", "error");
      },
    });
    toast(`Deleted "${template.name}"`, "info", {
      action: { label: "Undo", onClick: () => handle.undo() },
      durationMs: 5000,
    });
  };

  const handleLogFromTemplate = async (meal: Omit<MealEntry, "id">, templateId: string) => {
    try {
      const created = await (addMeal as any)(meal);
      appendIfShown(created);
      toast(`Logged ${created?.name || meal.name}`, "success");

      const template = templates.find((item) => item.id === templateId);
      if (template) {
        const updatedTemplate = {
          ...template,
          useCount: (template.useCount || 0) + 1,
          lastUsedAt: Date.now(),
        };
        try {
          await (updateMealTemplate as any)(templateId, updatedTemplate);
          setTemplates((prev) =>
            prev.map((item) => (item.id === templateId ? updatedTemplate : item))
          );
        } catch (templateError) {
          console.warn("Template useCount update error:", templateError);
        }
      }

      setShowSaved(false);
    } catch (error) {
      console.error("Failed to log saved meal:", error);
      toast("Could not save saved meal. Please try again.", "error");
    }
  };

  /**
   * Saves every voice item, then shows one summary toast. Returns the items that failed so
   * the voice sheet can stay open and list them; it closes only when everything saved.
   */
  const voiceSavePending = useRef(false);
  const handleLogVoiceMeals = async (items: { name: string; macros: MealMacros }[]) => {
    if (voiceSavePending.current) return items;
    voiceSavePending.current = true;
    const logDate = date;
    const createdAt = mealTimestampFor(logDate);
    try {
      const valid = items.filter((m) => m?.name && m?.macros);
      const { saved, failed } = await saveMealBatch(valid, async (meal) => {
        const normalized: Omit<MealEntry, "id"> = {
          userId,
          date: logDate,
          name: meal.name,
          macros: {
            calories: Number(meal.macros.calories) || 0,
            proteinG: Number(meal.macros.proteinG) || 0,
            carbsG: Number(meal.macros.carbsG) || 0,
            fatG: Number(meal.macros.fatG) || 0,
            ...(meal.macros.fiberG != null ? { fiberG: Number(meal.macros.fiberG) || 0 } : {}),
          },
          createdAt,
        };
        const created = (await (addMeal as any)(normalized)) as MealEntry;
        appendIfShown(created);
        return created;
      });
      const summary = batchSummary(saved.length, valid.length);
      toast(summary.message, summary.kind);
      if (failed.length === 0) setShowVoiceMeal(false);
      return failed;
    } finally {
      voiceSavePending.current = false;
    }
  };

  if (loading && meals.length === 0) {
    return <FuelPageSkeleton />;
  }

  return (
    <div className="w-full max-w-md mx-auto lg:max-w-none pb-8 animate-fade-in text-[#1C1917] dark:text-[#F4F1EA]">
      {/* ── 1. TOP HEADER & QUICK-ACTION ICON PILLS ── */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pt-1 pb-3">
        <div className="min-w-0">
          <h1 className="font-serif text-xl min-[360px]:text-2xl sm:text-4xl text-[#1C1917] tracking-tight leading-tight">
            Meals &amp; nutrition
          </h1>
          <p className="text-xs sm:text-xs text-[#57534E] mt-1 font-medium leading-relaxed">
            Mindful fueling, zero calorie anxiety.
          </p>
        </div>

        {/* 3 Circular Tactile Icon Buttons */}
        <div className="flex items-center gap-1.5 min-[360px]:gap-2 shrink-0">
          <button
            onClick={() => setShowVoiceMeal(true)}
            type="button"
            className="w-11 h-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] flex items-center justify-center transition-all cursor-pointer shadow-2xs"
            title="Log meal by voice"
            aria-label="Log meal by voice"
          >
            <Mic className="w-4 h-4 text-[#2D6A4F]" />
          </button>

          <button
            onClick={() => setShowSaved(true)}
            type="button"
            className="w-11 h-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] flex items-center justify-center transition-all cursor-pointer shadow-2xs"
            title="Saved meals"
            aria-label="Saved meals"
          >
            <Bookmark className="w-4 h-4 text-[#B8432F]" />
          </button>

          <button
            onClick={() => setShowGoals(true)}
            type="button"
            className="w-11 h-11 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] flex items-center justify-center transition-all cursor-pointer shadow-2xs"
            title="Nutrition goals"
            aria-label="Daily macro goals"
          >
            <Settings className="w-4 h-4 text-[#57534E]" />
          </button>
        </div>
      </div>

      {/* ── 2. DATE NAVIGATOR: one row at every width ── */}
      <div className="bg-[#FCFBF9] rounded-[28px] p-1 border border-[#1C1917]/[0.06] shadow-2xs flex items-center gap-1 mb-4">
        <button
          onClick={() => changeDate(-1)}
          type="button"
          className="w-11 h-11 shrink-0 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] flex items-center justify-center text-[#1C1917] transition-all cursor-pointer"
          aria-label="Previous day"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <label className="min-h-11 min-w-0 flex-1 flex items-center justify-center gap-1.5 rounded-full px-2 text-sm font-bold text-[#1C1917] hover:bg-[#F6F3EC] cursor-pointer transition-all">
          <Calendar aria-hidden className="w-4 h-4 shrink-0 text-[#2D6A4F]" />
          <span className="truncate">
            {isToday ? "Today" : date === localDateString(new Date(Date.now() - 86400000)) ? "Yesterday" : formatDate(date)}
            {(isToday || date === localDateString(new Date(Date.now() - 86400000))) && (
              <span className="font-medium text-[#6B645A]"> · {formatDate(date)}</span>
            )}
          </span>
          <input
            type="date"
            value={date}
            max={today}
            aria-label="Pick a day"
            onChange={(e) => e.target.value && setDate(clampToToday(e.target.value, todayString()))}
            className="sr-only"
          />
        </label>
        {!isToday && (
          <button
            type="button"
            onClick={() => setDate(todayString())}
            className="min-h-11 shrink-0 px-3 rounded-full text-xs font-bold bg-[#2D6A4F] text-white transition-all cursor-pointer"
          >
            Today
          </button>
        )}
        <button
          onClick={() => changeDate(1)}
          type="button"
          disabled={date >= today}
          className="w-11 h-11 shrink-0 rounded-full bg-[#EFECE4] hover:bg-[#E2DDD2] flex items-center justify-center text-[#1C1917] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#EFECE4]"
          aria-label="Next day"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* ── MOBILE VIEW (< 1024px) ── */}
      <div className="lg:hidden space-y-4">
        {/* ── 3. HERO DARK BOTANICAL NUTRITION SUMMARY CARD ── */}
      <div className="bg-[#191D1A] text-[#FCFBF9] rounded-[28px] p-5 shadow-xl mb-4">
        {/* Top Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <span className="bg-[#2D6A4F]/30 border border-[#6EE7B7]/20 text-[#6EE7B7] rounded-full px-3 py-1 text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#6EE7B7]" />
            DAILY NUTRITION SUMMARY
          </span>
          <span className="text-xs text-stone-300 font-medium break-words min-w-0">
            {loading && meals.length === 0 ? (
              <span className="text-stone-400 animate-pulse">Calculating nutrition...</span>
            ) : loadError ? (
              <span className="text-stone-300">Couldn&apos;t load</span>
            ) : !goalsSet ? (
              <button
                type="button"
                onClick={() => setShowGoals(true)}
                className="min-h-11 px-1 text-white font-bold underline underline-offset-2 cursor-pointer"
              >
                Set goals
              </button>
            ) : calorieState.over ? (
              <>
                <strong className="text-white font-bold">{remainingCalories.toLocaleString()} kcal</strong>{" "}
                over
              </>
            ) : (
              <>
                <strong className="text-white font-bold">{remainingCalories.toLocaleString()} kcal</strong>{" "}
                left
              </>
            )}
          </span>
        </div>

        {/* 3-Segment Macro Donut Breakdown (Dark Variant) */}
        {loadError ? (
          <p className="text-xs text-stone-300 leading-relaxed">
            Your totals will show here once your meals load.
          </p>
        ) : (
          <MacroDonutBreakdown
            variant="dark"
            calories={totals.calories}
            carbs={totals.carbsG}
            fat={totals.fatG}
            protein={totals.proteinG}
            targetCarbs={shownGoals?.carbsG}
            targetFat={shownGoals?.fatG}
            targetProtein={shownGoals?.proteinG}
          />
        )}
      </div>

      {/* ── 4. FLAGSHIP USP LAUNCHER CARD: "SCAN PLATE OR BARCODE" ── */}
      <div className="bg-[#FCFBF9] rounded-[26px] p-4 border border-[#1C1917]/[0.06] shadow-xs mb-5">
        <div className="flex items-center gap-3.5">
          {/* Thumbnail with viewfinder corners */}
          <div className="w-16 h-16 rounded-2xl overflow-hidden relative shrink-0 shadow-xs bg-[#EFECE4]">
            <img
              src="https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=300&q=75"
              alt=""
              className="w-full h-full object-cover"
              onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
              loading="lazy"
            />
            {/* Corner brackets */}
            <div className="absolute top-1 left-1 w-3 h-3 border-t-2 border-l-2 border-[#E05A47]" />
            <div className="absolute top-1 right-1 w-3 h-3 border-t-2 border-r-2 border-[#E05A47]" />
            <div className="absolute bottom-1 left-1 w-3 h-3 border-b-2 border-l-2 border-[#E05A47]" />
            <div className="absolute bottom-1 right-1 w-3 h-3 border-b-2 border-r-2 border-[#E05A47]" />
          </div>

          <div className="min-w-0 flex-1">
            <span className="text-xs font-bold tracking-[0.15em] uppercase text-[#B8432F] block">
              INSTANT AI VISION
            </span>
            <h2 className="font-sans font-bold text-lg text-[#1C1917] leading-snug">
              Scan Your Meal Plate
            </h2>
            <p className="text-xs text-[#57534E] mt-0.5 leading-relaxed">
              Point at Dal Chawal, thalis, bowls, or home-cooked meals for instant macro breakdown.
            </p>
          </div>
        </div>

        {/* Bottom Action Button */}
        <div className="flex items-center justify-end gap-2.5 mt-3.5">
          <button
            type="button"
            onClick={() => {
              setScannerMode("plate");
              setShowScanner(true);
            }}
            className="w-full sm:w-auto min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full px-5 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer whitespace-nowrap active:scale-95"
          >
            <Camera className="w-4 h-4" />
            <span>Scan meal</span>
          </button>
        </div>
      </div>

      {/* ── 5. MEALS FOR THE SELECTED DAY ── */}
      <div className="mb-4">
        {/* Section Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center">
            <h2 className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
              {isToday ? "Today’s meals" : `Meals on ${dayLabel}`}
            </h2>
            {!loadError && !loading && (
              <span className="bg-[#EFECE4] text-[#1C1917] text-xs font-bold px-2 py-0.5 rounded-full ml-1.5">
                {meals.length}
              </span>
            )}
          </div>

          <button
            onClick={() => setShowAddMeal(true)}
            type="button"
            className="min-h-11 bg-[#EFECE4] hover:bg-[#E2DDD2] text-[#1C1917] rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer"
          >
            + Add meal
          </button>
        </div>

        {/* Logged Meal Cards */}
        {loading || loadError || meals.length === 0 ? (
          <MealListStatus
            variant="mobile"
            loading={loading}
            loadError={loadError}
            isToday={isToday}
            dayLabel={dayLabel}
            onRetry={() => setReloadKey((k) => k + 1)}
            onScan={() => {
              setScannerMode("plate");
              setShowScanner(true);
            }}
            onAdd={() => setShowAddMeal(true)}
          />
        ) : (
          <div className="space-y-3">
            {meals.map((meal) => (
              <MealCard
                key={meal.id}
                variant="mobile"
                meal={meal}
                expanded={expandedMealId === meal.id}
                onToggle={() => setExpandedMealId(expandedMealId === meal.id ? null : meal.id)}
                onSaveForLater={() => setSavingTemplate({ name: meal.name, macros: meal.macros })}
                onEdit={() => setEditingMeal(meal)}
                onDelete={() => void handleDeleteMeal(meal.id)}
              />
            ))}
          </div>
        )}
      </div>
      </div>

      {/* ─── DESKTOP VIEW (lg: 1024px+) — 12-Column Responsive Studio Architecture (image_49d42c.jpg) ─── */}
        <div className="hidden lg:grid grid-cols-12 gap-6 items-start">
          {/* ── LEFT 5 COLUMNS: Circadian Fuel Macro Card, Scanner & Hydration ── */}
          <div className="col-span-5 min-w-0 space-y-5">
            {/* 1. Dark Espresso "Circadian Fuel Balance" Macro Card */}
            <div className="bg-[#191D1A] rounded-[28px] p-5 text-white shadow-xl relative overflow-hidden border border-white/[0.08]">
              {/* Top Row with Non-Truncating Remaining Calories */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="bg-[#2D6A4F]/30 border border-[#6EE7B7]/20 text-[#6EE7B7] rounded-full px-3 py-1 text-xs font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#6EE7B7]" />
                  DAILY NUTRITION
                </span>
                <span className="text-xs text-stone-300 font-medium break-words min-w-0">
                  {loadError ? (
                    "Couldn’t load"
                  ) : !goalsSet ? (
                    <button
                      type="button"
                      onClick={() => setShowGoals(true)}
                      className="min-h-11 px-1 text-white font-bold underline underline-offset-2 cursor-pointer"
                    >
                      Set goals
                    </button>
                  ) : (
                    <>
                      <strong className="text-white font-bold">{remainingCalories.toLocaleString()} kcal</strong>{" "}
                      {calorieState.over ? "over" : "remaining"} · Target {Math.round(targetCalories).toLocaleString()}
                    </>
                  )}
                </span>
              </div>

              {loadError ? (
                <p className="text-xs text-stone-300 leading-relaxed">
                  Your totals will show here once your meals load.
                </p>
              ) : (
                <>
                  <MacroDonutBreakdown
                    variant="dark"
                    calories={totals.calories}
                    carbs={totals.carbsG}
                    fat={totals.fatG}
                    protein={totals.proteinG}
                    targetCarbs={shownGoals?.carbsG}
                    targetFat={shownGoals?.fatG}
                    targetProtein={shownGoals?.proteinG}
                    className="my-2"
                  />

                  {/* Macro progress bars (only against goals the user has set) */}
                  <div className="space-y-2.5 mt-5 pt-4 border-t border-white/[0.08]">
                    {([
                      { label: "Protein", value: totals.proteinG, goal: shownGoals?.proteinG, text: "text-[#B8432F]", bar: "bg-[#C94A38]" },
                      { label: "Carbs", value: totals.carbsG, goal: shownGoals?.carbsG, text: "text-[#6EE7B7]", bar: "bg-[#6EE7B7]" },
                      { label: "Fat", value: totals.fatG, goal: shownGoals?.fatG, text: "text-[#D6CFC2]", bar: "bg-[#D6CFC2]" },
                    ] as const).map((row) => (
                      <div key={row.label}>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-stone-300 font-semibold">{row.label}</span>
                          <span className={cn("font-mono font-bold", row.text)}>
                            {Math.round(row.value)}g{row.goal ? ` / ${Math.round(row.goal)}g` : ""}
                          </span>
                        </div>
                        {row.goal ? (
                          <div className="w-full bg-white/10 rounded-full h-1.5 overflow-hidden">
                            <div
                              className={cn("h-full rounded-full transition-all duration-500", row.bar)}
                              style={{ width: `${Math.min(100, (row.value / row.goal) * 100)}%` }}
                            />
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <div className="bg-white/[0.06] border border-white/[0.06] rounded-2xl p-3 text-xs text-stone-300 mt-4 flex items-center justify-between">
                    <span>Daily calorie target</span>
                    {goalsSet ? (
                      <span className="text-[#6EE7B7] font-bold">
                        {remainingCalories.toLocaleString()} kcal {calorieState.over ? "over" : "remaining"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowGoals(true)}
                        className="min-h-11 text-[#6EE7B7] font-bold underline underline-offset-2 cursor-pointer"
                      >
                        Set goals
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* 2. Orbit Vision · Instant Meal Scanner Card */}
            <div className="bg-[#FCFBF9] rounded-[26px] p-5 border border-[#1C1917]/[0.06] shadow-xs space-y-4">
              <div className="flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-2xl overflow-hidden relative shrink-0 shadow-xs bg-[#EFECE4]">
                  <img
                    src="https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=300&q=75"
                    alt=""
                    className="w-full h-full object-cover"
                    onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
                    loading="lazy"
                  />
                  <div className="absolute top-1 left-1 w-3 h-3 border-t-2 border-l-2 border-[#E05A47]" />
                  <div className="absolute top-1 right-1 w-3 h-3 border-t-2 border-r-2 border-[#E05A47]" />
                  <div className="absolute bottom-1 left-1 w-3 h-3 border-b-2 border-l-2 border-[#E05A47]" />
                  <div className="absolute bottom-1 right-1 w-3 h-3 border-b-2 border-r-2 border-[#E05A47]" />
                </div>

                <div className="min-w-0 flex-1">
                  <span className="text-xs font-bold tracking-[0.15em] uppercase text-[#B8432F] block">
                    INSTANT AI VISION
                  </span>
                  <h3 className="font-sans font-bold text-base text-[#1C1917] leading-snug">
                    Scan Plate with AI Vision
                  </h3>
                  <p className="text-xs text-[#57534E] mt-0.5 leading-relaxed">
                    Point camera at bowls, thalis, or snacks for automated macro recognition.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setScannerMode("plate");
                  setShowScanner(true);
                }}
                className="w-full min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-3 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer active:scale-95"
              >
                <Camera className="w-4 h-4" />
                <span>Scan Plate with AI Vision →</span>
              </button>

              <div className="pt-2 border-t border-[#1C1917]/[0.06] flex items-center justify-between text-xs text-[#6B645A]">
                <span>Digital Scale · Portion Mode</span>
                <span className="text-[#2D6A4F] font-semibold">Review before logging</span>
              </div>
            </div>

            {/* 3. Cellular Hydration & Creatine Card */}
            <div className="bg-[#FCFBF9] rounded-[24px] p-4 border border-[#1C1917]/[0.06] shadow-xs flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#E0F2E9] text-[#2D6A4F] flex items-center justify-center shrink-0">
                  <span className="text-sm">💧</span>
                </div>
                <div>
                  <div className="text-xs font-bold uppercase text-[#6B645A]">WATER & DAILY HABITS</div>
                  <div className="text-xs font-bold text-[#1C1917]">Water is on your Today page</div>
                </div>
              </div>
              <div className="bg-[#EFECE4] text-[#2D6A4F] rounded-full px-2.5 py-1 text-xs font-bold flex items-center gap-1">
                <Check className="w-3 h-3 stroke-[3]" />
                <span>Add a glass from Today, or ask Orbit</span>
              </div>
            </div>
          </div>

          {/* ── RIGHT 7 COLUMNS: Chronological Meal Log & Orbit Adaptive Recommendation ── */}
          <div className="col-span-7 min-w-0 space-y-4">
            {/* 1. Meal log header */}
            <div className="bg-[#FCFBF9] rounded-[24px] p-4 border border-[#1C1917]/[0.06] shadow-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-bold tracking-[0.14em] uppercase text-[#1C1917]">
                  {isToday ? "Today’s meals" : `Meals on ${dayLabel}`}
                </h2>
                {!loadError && !loading && (
                  <span className="bg-[#EFECE4] text-[#1C1917] text-xs font-bold px-2.5 py-0.5 rounded-full">
                    {plural(meals.length, "meal")} logged
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowAddMeal(true)}
                  type="button"
                  className="min-h-11 bg-[#EFECE4] hover:bg-[#191D1A] hover:text-white text-[#1C1917] rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add meal
                </button>
              </div>
            </div>

            {/* 2. Photo-Backed Meal Cards */}
            {loading || loadError || meals.length === 0 ? (
              <MealListStatus
                variant="desktop"
                loading={loading}
                loadError={loadError}
                isToday={isToday}
                dayLabel={dayLabel}
                onRetry={() => setReloadKey((k) => k + 1)}
                onScan={() => {
                  setScannerMode("plate");
                  setShowScanner(true);
                }}
                onAdd={() => setShowAddMeal(true)}
              />
            ) : (
              <div className="space-y-3">
                {meals.map((meal) => (
                  <MealCard
                    key={meal.id}
                    variant="desktop"
                    meal={meal}
                    expanded={expandedMealId === meal.id}
                    onToggle={() => setExpandedMealId(expandedMealId === meal.id ? null : meal.id)}
                    onSaveForLater={() => setSavingTemplate({ name: meal.name, macros: meal.macros })}
                    onEdit={() => setEditingMeal(meal)}
                    onDelete={() => void handleDeleteMeal(meal.id)}
                  />
                ))}
              </div>
            )}

            {/* 3. Meal ideas: suggestions only; tapping one opens the add form to check first */}
            <div className="bg-[#F2F9F5] dark:bg-[#131D18] border border-[#2D6A4F]/20 dark:border-[#34D399]/25 rounded-[26px] p-5 shadow-xs space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#2D6A4F] dark:text-[#6EE7B7]">
                  MEAL IDEAS · SUGGESTIONS
                </span>
                {shownGoals && !loadError && proteinToGo > 0 && (
                  <span className="bg-[#2D6A4F] text-white text-xs font-bold px-2.5 py-0.5 rounded-full">
                    {proteinToGo}g protein to go
                  </span>
                )}
              </div>

              <p className="text-xs text-[#57534E] dark:text-[#9CA39E] leading-relaxed">
                Two general high-protein ideas with rough numbers. Tap one to check the portion and nutrition before you log it.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {([
                  { tag: "Idea A", title: "Paneer Bhurji & 2 Rotis", name: "Paneer Bhurji with 2 Rotis", macros: { calories: 480, proteinG: 38, carbsG: 45, fatG: 18 } },
                  { tag: "Idea B", title: "Grilled Tofu & Quinoa Bowl", name: "Grilled Tofu & Quinoa Bowl", macros: { calories: 420, proteinG: 34, carbsG: 40, fatG: 14 } },
                ] as const).map((idea) => (
                  <div key={idea.tag} className="bg-white dark:bg-[#1A221D] rounded-2xl p-3.5 border border-[#2D6A4F]/15 dark:border-white/[0.08] flex flex-col justify-between">
                    <div>
                      <span className="text-xs font-bold text-[#2D6A4F] dark:text-[#34D399] uppercase">{idea.tag}</span>
                      <h3 className="font-bold text-xs text-[#1C1917] dark:text-[#F4F1EA] mt-0.5">{idea.title}</h3>
                      <p className="text-xs text-[#57534E] dark:text-[#9CA39E] mt-0.5">
                        ≈ {idea.macros.proteinG}g protein · ≈ {idea.macros.calories} kcal (estimate)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openMealIdea(idea.name, { ...idea.macros })}
                      className="w-full min-h-11 mt-3 bg-[#EFECE4] hover:bg-[#E2DDD2] dark:bg-[#253028] text-[#1C1917] dark:text-white rounded-full text-xs font-semibold text-center transition-all cursor-pointer"
                    >
                      Review &amp; log
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

      {/* ── DUAL-MODE SCANNER MODAL ── */}
      {showScanner && (
        <MealScannerModal
          userId={userId}
          date={date}
          initialMode={scannerMode}
          onSave={handleAddMeal}
          onClose={() => setShowScanner(false)}
          onSwitchToManual={(draft) => {
            setScanDraft(draft || null);
            setShowScanner(false);
            setShowAddMeal(true);
          }}
          onSwitchToVoice={() => {
            setShowScanner(false);
            setShowVoiceMeal(true);
          }}
        />
      )}

      {/* ── SMART CUSTOM DISH MODAL (AddMealModal) ── */}
      {showAddMeal && (
        <AddMealModal
          userId={userId}
          date={date}
          onSave={handleAddMeal}
          onSaveTemplate={handleSaveTemplate}
          initialDraft={scanDraft}
          saving={savingMeal}
          onClose={() => { setShowAddMeal(false); setScanDraft(null); }}
        />
      )}

      {/* ── MACRO GOALS MODAL ── */}
      {showGoals && (
        <GoalsModal goals={goals} goalsSet={goalsSet} onSave={handleSaveGoals} onClose={() => setShowGoals(false)} />
      )}

      {/* ── SAVED MEALS MODAL ── */}
      {showSaved && (
        <SavedMealsModal
          templates={templates}
          userId={userId}
          date={date}
          onLog={handleLogFromTemplate}
          onDelete={handleDeleteTemplate}
          onClose={() => setShowSaved(false)}
        />
      )}

      {/* ── SAVE MEAL FOR LATER MODAL ── */}
      {savingTemplate && (
        <SaveTemplateModal
          userId={userId}
          initial={savingTemplate}
          onSave={handleSaveTemplate}
          onClose={() => setSavingTemplate(null)}
        />
      )}

      {/* ── VOICE MEAL MODAL ── */}
      {showVoiceMeal && (
        <VoiceMealModal onAdd={handleLogVoiceMeals} onClose={() => setShowVoiceMeal(false)} />
      )}

      {/* ── EDIT MEAL MODAL ── */}
      {editingMeal && (
        <EditMealModal
          meal={editingMeal}
          onSave={handleUpdateMeal}
          onClose={() => setEditingMeal(null)}
        />
      )}
    </div>
  );
}

// ── MODAL DIALOG CONTAINER ───────────────────────────────────────────────────

function Modal({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Sheet title={title} onClose={onClose} footer={footer} bodyClassName="space-y-4">
      {children}
    </Sheet>
  );
}

// ── MEAL LIST STATES (loading / failed load / empty) ─────────────────────────
function MealListStatus({
  variant,
  loading,
  loadError,
  isToday,
  dayLabel,
  onRetry,
  onScan,
  onAdd,
}: {
  variant: "mobile" | "desktop";
  loading: boolean;
  loadError: boolean;
  isToday: boolean;
  dayLabel: string;
  onRetry: () => void;
  onScan: () => void;
  onAdd: () => void;
}) {
  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        {[1, 2, 3].map((i) => (
          <div key={i} className={cn("bg-[#FCFBF9] animate-pulse", variant === "mobile" ? "h-20 rounded-[26px]" : "h-24 rounded-[24px] border border-[#1C1917]/[0.06]")} />
        ))}
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="bg-[#FCFBF9] rounded-[28px] p-6 text-center border border-[#1C1917]/[0.06] shadow-xs">
        <AlertCircle className="w-7 h-7 text-[#B8432F] mx-auto mb-2" />
        <p className="font-serif text-lg text-[#1C1917]">Couldn&apos;t load your meals</p>
        <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
          Check your connection and try again.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 bg-[#191D1A] hover:bg-[#2D6A4F] text-white rounded-full px-5 text-xs font-semibold cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#FCFBF9] rounded-[28px] p-8 text-center border border-[#1C1917]/[0.06] shadow-xs">
      <Utensils className={cn("text-[#6B645A] mx-auto mb-2 opacity-60", variant === "mobile" ? "w-8 h-8" : "w-10 h-10")} />
      <p className={cn("font-serif text-[#1C1917]", variant === "mobile" ? "text-lg" : "text-xl")}>
        {isToday ? "No meals logged today" : `No meals logged on ${dayLabel}`}
      </p>
      <p className="text-xs text-[#57534E] max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
        Scan a photo of your plate, say what you ate, or type it in.
      </p>
      <div className="flex justify-center flex-wrap gap-2">
        <button
          type="button"
          onClick={onScan}
          className="min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full px-4 text-xs font-semibold cursor-pointer"
        >
          Scan meal
        </button>
        <button
          type="button"
          onClick={onAdd}
          className="min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full px-4 text-xs font-semibold cursor-pointer"
        >
          + Add meal
        </button>
      </div>
    </div>
  );
}

// ── MEAL CARD (shared by mobile and desktop lists) ───────────────────────────
const FALLBACK_MEAL_PHOTO = "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=300&q=75";

function MealCard({
  variant,
  meal,
  expanded,
  onToggle,
  onSaveForLater,
  onEdit,
  onDelete,
}: {
  variant: "mobile" | "desktop";
  meal: MealEntry;
  expanded: boolean;
  onToggle: () => void;
  onSaveForLater: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const desktop = variant === "desktop";
  const photoUrl = resolveDishThumbnail(meal.name, meal.photoUrl);
  const { timeLabel, categoryLabel } = formatMealTimeAndCategory(meal.createdAt, (meal as any).mealType, meal.name);
  const cleanTitle = meal.name.replace(/^(breakfast|lunch|dinner|snack):\s*/i, "");
  const scannedDishes = mealDishes(meal);
  // Scanned meals list their real dishes; otherwise split the title on "+", "," and "and"
  // (never "with": "Chutney with Mustard Tempering" is one dish).
  const itemsList: string[] = scannedDishes.length
    ? scannedDishes.map(dish => dish.name)
    : (meal as any).items?.length
      ? (meal as any).items.map((it: any) => (typeof it === "string" ? it : it.name))
      : cleanTitle.split(/\s*\+\s*|,|\band\b/i).map((s: string) => s.trim()).filter((s: string) => s.length > 1);
  const kcal = Math.round(Number(meal.macros?.calories) || 0);
  const p = Math.round(Number(meal.macros?.proteinG) || 0);
  const c = Math.round(Number(meal.macros?.carbsG) || 0);
  const f = Math.round(Number(meal.macros?.fatG) || 0);
  const iconBtn = "w-11 h-11 rounded-full hover:bg-[#EFECE4] text-[#6B645A] flex items-center justify-center transition-colors cursor-pointer";

  return (
    <div className={cn("bg-[#FCFBF9] p-4 border border-[#1C1917]/[0.06] shadow-xs transition-all", desktop ? "rounded-[24px]" : "rounded-[26px]")}>
      <div className={cn("flex gap-1", desktop ? "items-center" : "items-start")}>
        {/* Tapping the photo/name opens or closes the details */}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className={cn("flex min-w-0 flex-1 text-left cursor-pointer select-none", desktop ? "items-center gap-4" : "items-start gap-3.5")}
        >
          <span className={cn("block overflow-hidden shrink-0 bg-[#EFECE4]", desktop ? "w-16 h-16 rounded-2xl border border-[#1C1917]/[0.06]" : "w-14 h-14 rounded-2xl shadow-2xs mt-0.5")}>
            <img
              src={photoUrl}
              alt=""
              className="w-full h-full object-cover"
              loading="lazy"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = FALLBACK_MEAL_PHOTO;
              }}
            />
          </span>
          <span className="block min-w-0 flex-1">
            <span className="text-xs font-mono uppercase text-[#6B645A] block">
              {timeLabel} · {plainCategoryLabel(categoryLabel)}
            </span>
            <span className="flex items-start gap-1">
              <span className={cn("block font-bold text-[#1C1917] leading-snug min-w-0 flex-1", desktop ? "text-base mt-0.5" : "text-[15px]", desktop ? (!expanded && "truncate") : (expanded ? "line-clamp-2" : "line-clamp-1"))}>
                {cleanTitle}
              </span>
              <ChevronDown aria-hidden className={cn("w-4 h-4 mt-1 shrink-0 text-[#6B645A] transition-transform duration-200", expanded && "rotate-180")} />
            </span>
          </span>
        </button>

        <div className={cn("flex items-center shrink-0", !desktop && "-mt-1.5 -mr-1.5")}>
          {desktop && (
            <button
              onClick={onSaveForLater}
              title="Save for later"
              type="button"
              aria-label={`Save ${cleanTitle} to saved meals`}
              className={cn(iconBtn, "hover:text-[#1C1917]")}
            >
              <BookmarkPlus className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={onEdit}
            title="Edit meal"
            type="button"
            aria-label={`Edit ${cleanTitle}`}
            className={cn(iconBtn, "hover:text-[#2D6A4F]")}
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            onClick={onDelete}
            title="Delete meal"
            type="button"
            aria-label={`Delete ${cleanTitle}`}
            className={cn(iconBtn, "hover:bg-[#FADCD5] hover:text-[#B8432F]")}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Calories and macros, each macro in its own colour */}
      <div className={cn("flex flex-wrap items-center gap-1 mt-2", desktop && "pl-20")}>
        <span className="bg-[#EFECE4] text-[#1C1917] rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap tabular-nums">{kcal} kcal</span>
        <span className="macro-chip-protein rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap tabular-nums">{p}g protein</span>
        <span className="macro-chip-carbs rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums">{c}g carbs</span>
        <span className="macro-chip-fat rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums">{f}g fat</span>
      </div>

      {expanded && (
        <div className="bg-[#F6F3EC] rounded-[20px] p-3.5 mt-3.5 border border-[#1C1917]/[0.04] space-y-3 animate-slide-down">
          <div>
            <span className="text-xs font-bold text-[#6B645A] tracking-wider uppercase block mb-1">
              What&apos;s in it
            </span>
            {itemsList.length <= 1 && (
              <p className={cn("font-semibold text-[#1C1917] leading-relaxed", desktop ? "text-sm" : "text-xs")}>
                {cleanTitle}
              </p>
            )}
            {itemsList.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {itemsList.map((it, idx) => (
                  <span
                    key={idx}
                    className="bg-[#FCFBF9] text-[#191D1A] border border-[#1C1917]/[0.06] rounded-full px-2.5 py-1 text-xs font-medium"
                  >
                    {it}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-[#1C1917]/[0.06]">
            <div className="text-xs font-bold text-[#6B645A] tracking-wider uppercase mb-2">
              Macro breakdown
            </div>
            <MacroDonutBreakdown
              variant="light"
              calories={meal.macros.calories}
              carbs={meal.macros.carbsG}
              fat={meal.macros.fatG}
              protein={meal.macros.proteinG}
            />
            <MealDishList meal={meal} />
            <AvailableMicronutrients meal={meal} />
          </div>

          <div className={cn("pt-3 gap-2 border-t border-[#1C1917]/[0.06]", desktop ? "flex flex-wrap items-center justify-end" : "grid grid-cols-3")}>
            {!desktop && (
              <button
                type="button"
                onClick={onSaveForLater}
                aria-label={`Save ${cleanTitle} for later`}
                className="h-11 px-3 rounded-full bg-[#FCFBF9] hover:bg-[#EFECE4] text-[#191D1A] border border-[#1C1917]/[0.08] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
              >
                <BookmarkPlus aria-hidden className="w-3.5 h-3.5 text-[#2D6A4F]" />
                <span>Save</span>
              </button>
            )}
            <button
              type="button"
              onClick={onEdit}
              className="h-11 px-3 rounded-full bg-[#FCFBF9] hover:bg-[#EFECE4] text-[#191D1A] border border-[#1C1917]/[0.08] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
            >
              <Pencil className="w-3.5 h-3.5 text-[#2D6A4F]" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="h-11 px-3 rounded-full bg-[#FADCD5] hover:bg-[#F4C4B8] text-[#B53928] border border-[#E05A47]/25 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── SHARED FORM PIECES ───────────────────────────────────────────────────────
const STEPPER_CLASS =
  "w-11 h-11 shrink-0 rounded-full bg-[#EFECE4] dark:bg-[#1E2621] text-[#1C1917] dark:text-[#F4F1EA] border border-[#1C1917]/10 dark:border-white/15 hover:bg-[#2D6A4F] hover:text-white dark:hover:bg-[#34D399] dark:hover:text-[#0A0D0B] text-sm font-bold flex items-center justify-center cursor-pointer shadow-2xs transition-colors";

function MacroStepperField({
  label,
  name,
  colorClass,
  value,
  onChange,
  step,
  last,
}: {
  label: string;
  /** Spoken name, e.g. "calories" or "protein in grams". */
  name: string;
  colorClass: string;
  value: string;
  onChange: (next: string) => void;
  step: number;
  last?: boolean;
}) {
  const bump = (delta: number) => onChange(String(Math.max(0, Math.round(((Number(value) || 0) + delta) * 10) / 10)));
  return (
    <div className="bg-[#F6F3EC] dark:bg-[#181E1A] rounded-2xl p-3 border border-[#1C1917]/[0.05] dark:border-white/[0.08]">
      <span className={cn("text-xs font-bold uppercase tracking-wider block mb-1", colorClass)}>{label}</span>
      <div className="flex items-center justify-between gap-0.5">
        <button type="button" aria-label={`Decrease ${name}`} onClick={() => bump(-step)} className={STEPPER_CLASS}>
          -
        </button>
        <input
          type="number"
          inputMode="decimal"
          enterKeyHint={last ? "done" : "next"}
          min="0"
          aria-label={name.charAt(0).toUpperCase() + name.slice(1)}
          placeholder="0"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-12 min-w-0 text-center bg-transparent text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA] outline-none"
        />
        <button type="button" aria-label={`Increase ${name}`} onClick={() => bump(step)} className={STEPPER_CLASS}>
          +
        </button>
      </div>
    </div>
  );
}

function SlotPicker({ value, onChange }: { value: MealSlot; onChange: (slot: MealSlot) => void }) {
  return (
    <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Meal">
      {MEAL_SLOTS.map((s) => (
        <button
          key={s.id}
          type="button"
          aria-pressed={value === s.id}
          onClick={() => onChange(s.id)}
          className={cn(
            "min-h-11 rounded-xl text-xs font-bold transition-all text-center cursor-pointer",
            value === s.id ? "bg-[#191D1A] text-white shadow-2xs" : "bg-[#EFECE4] text-[#57534E] hover:text-[#191D1A]"
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

// ── ADD MEAL MODAL (Smart Custom Dish Logger) ────────────────────────────────
function AddMealModal({
  userId,
  date,
  onSave,
  onSaveTemplate,
  onClose,
  initialDraft,
  saving,
}: {
  initialDraft?: { name: string; macros: MealMacros; incomplete?: boolean } | null;
  saving: boolean;
  userId: string;
  date: string;
  onSave: (m: Omit<MealEntry, "id">) => boolean | Promise<boolean>;
  onSaveTemplate: (t: Omit<MealTemplate, "id">) => boolean | Promise<boolean>;
  onClose: () => void;
}) {
  const isToday = date === todayString();
  const [slot, setSlot] = useState<MealSlot>(() => slotForHour(new Date().getHours()));
  const [name, setName] = useState(initialDraft?.name || "");
  const [calories, setCalories] = useState(initialDraft ? String(Math.round(initialDraft.macros.calories)) : "");
  const [protein, setProtein] = useState(initialDraft ? String(Math.round(initialDraft.macros.proteinG)) : "");
  const [carbs, setCarbs] = useState(initialDraft ? String(Math.round(initialDraft.macros.carbsG)) : "");
  const [fat, setFat] = useState(initialDraft ? String(Math.round(initialDraft.macros.fatG)) : "");
  const [missingConfirmed, setMissingConfirmed] = useState(false);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const [estimated, setEstimated] = useState(false);
  const [estimateError, setEstimateError] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const estimateVersion = useRef(0);

  const matchedPhoto = resolveDishThumbnail(name);
  const isMatched = hasDishMatch(name);
  const check = checkMealFields({ calories, proteinG: protein, carbsG: carbs, fatG: fat });
  const blockReason = !name.trim()
    ? "Add a dish name."
    : check.problem ??
      (initialDraft?.incomplete && !missingConfirmed ? "Tick the box above to confirm the missing foods are included." : null);
  const hasTypedNumbers = [calories, protein, carbs, fat].some((v) => v.trim() !== "");

  const estimateMacros = async (dishName: string) => {
    setConfirmReplace(false);
    if (!dishName.trim() || dishName.trim().length < 3) {
      setEstimateError("Type a little more of the dish name first.");
      return;
    }

    const version = ++estimateVersion.current;
    setEstimateError("");
    setEstimating(true);
    setEstimated(false);
    try {
      const res = await fetch("/api/estimate-meal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dishName: dishName.trim() }),
      });
      notifyAiLimit(res);
      const data = await res.json();
      if (version !== estimateVersion.current) return;
      if (!data.error) {
        setCalories(String(Math.round(Number(data.calories))));
        setProtein(String(Math.round(Number(data.proteinG))));
        setCarbs(String(Math.round(Number(data.carbsG))));
        setFat(String(Math.round(Number(data.fatG))));

        setEstimated(true);
      } else { setEstimateError(data.code === "AI_LIMIT" ? `${data.error} Enter the nutrition manually for now.` : "Could not estimate this dish. Enter the nutrition manually or try again."); }
    } catch {
      if (version === estimateVersion.current) setEstimateError("Could not estimate this dish. Enter the nutrition manually or try again.");
    } finally {
      if (version === estimateVersion.current) setEstimating(false);
    }
  };

  // Ask before replacing numbers the user typed (or brought from a scan).
  const requestEstimate = () => {
    if (hasTypedNumbers && !estimated) {
      setConfirmReplace(true);
      return;
    }
    void estimateMacros(name);
  };

  const handleSave = async () => {
    if (saving || blockReason || !check.macros) return;
    const macros = check.macros;
    const saved = await onSave({
      userId,
      date,
      name: name.trim(),
      mealType: slot,
      macros,
      photoUrl: matchedPhoto,
      createdAt: mealTimestampFor(date, slot),
    });
    // The saved-meal copy is written only after the meal itself saved.
    if (saved && saveAsTemplate) {
      await onSaveTemplate({
        userId,
        name: name.trim(),
        baseQuantity: 1,
        unit: "serving",
        macros,
        createdAt: Date.now(),
        useCount: 0,
      });
    }
  };

  const edit = (setter: React.Dispatch<React.SetStateAction<string>>) => (next: string) => {
    setter(next);
    setEstimated(false);
  };

  return (
    <Modal title={isToday ? "Add a meal" : `Add a meal to ${shortDayLabel(date)}`} onClose={onClose} footer={(
      <div className="space-y-2">
        {blockReason && (
          <p className="text-xs text-[#57534E] text-center" aria-live="polite">{blockReason}</p>
        )}
        <div className="flex gap-2">
          <button
            onClick={onClose}
            type="button"
            className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-3.5 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving || Boolean(blockReason)}
            type="button"
            className="flex-1 min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-3.5 text-xs font-semibold shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#C94A38]"
          >
            {saving ? "Saving meal…" : isToday ? "Log meal" : `Log to ${shortDayLabel(date)}`}
          </button>
        </div>
      </div>
    )}>
      <div className="space-y-4">
        {/* Header badges */}
        <div className="flex items-center justify-between -mt-2">
          <span className="text-xs font-bold tracking-[0.14em] uppercase text-[#B8432F]">
            YOUR MEAL
          </span>
          <span className="bg-[#E0F2E9] text-[#2D6A4F] text-xs font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            Nutrition estimate
          </span>
        </div>

        <SlotPicker value={slot} onChange={setSlot} />

        {/* Dish Name & Live Matched Thumbnail */}
        <div className="bg-[#F6F3EC] dark:bg-[#181E1A] rounded-2xl p-3.5 flex items-center justify-between gap-3 border border-[#1C1917]/[0.05] dark:border-white/[0.08]">
          <div className="flex-1 min-w-0">
            <label htmlFor="add-meal-name" className="text-xs font-bold uppercase tracking-wider text-[#6B645A] block mb-1">
              DISH NAME *
            </label>
            <input
              id="add-meal-name"
              data-autofocus
              enterKeyHint="next"
              className="w-full bg-transparent text-sm font-bold text-[#1C1917] dark:text-[#F4F1EA] outline-none"
              placeholder="e.g. 2 besan cheela with curd"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setEstimated(false);
              }}
              onKeyDown={(e) => e.key === "Enter" && void handleSave()}
            />
          </div>

          <div className="w-14 h-14 rounded-2xl overflow-hidden relative shrink-0 shadow-2xs bg-[#EFECE4]">
            <img src={matchedPhoto} alt="" className="w-full h-full object-cover" />
            {isMatched && (
              <span className="absolute inset-x-0 bottom-0 bg-[#2D6A4F]/95 text-white px-2 py-0.5 text-xs font-bold truncate max-w-full tracking-wider uppercase flex items-center justify-center gap-0.5 leading-none">
                <Check className="w-2.5 h-2.5 shrink-0" /> <span className="truncate">Matched</span>
              </span>
            )}
          </div>
        </div>

        {/* AI estimate from the dish name */}
        {confirmReplace ? (
          <div role="alertdialog" aria-label="Replace your numbers?" className="rounded-2xl bg-[#FAF5E6] border border-[#E0AB57]/30 p-3 space-y-2">
            <p className="text-xs font-semibold text-[#1C1917]">Replace the numbers you entered with an estimate?</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmReplace(false)}
                className="flex-1 min-h-11 rounded-full bg-[#EFECE4] text-[#1C1917] text-xs font-semibold cursor-pointer"
              >
                Keep mine
              </button>
              <button
                type="button"
                onClick={() => void estimateMacros(name)}
                className="flex-1 min-h-11 rounded-full bg-[#191D1A] text-white text-xs font-semibold cursor-pointer"
              >
                Replace
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={requestEstimate}
            disabled={estimating || !name.trim()}
            className="w-full min-h-11 bg-[#EFECE4] dark:bg-[#1E2621] hover:bg-[#E2DDD2] dark:hover:bg-[#26322B] text-[#1C1917] dark:text-[#F4F1EA] rounded-full py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed border border-transparent dark:border-white/[0.08]"
          >
            {estimating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2D6A4F]" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#2D6A4F]" />
            )}
            <span>{estimating ? "Estimating…" : "Estimate nutrition from the dish name"}</span>
          </button>
        )}

        {estimateError && <p role="alert" className="text-xs text-[#B8432F]">{estimateError}</p>}
        {/* 2x2 macro grid with steppers */}
        <div className="grid grid-cols-2 gap-3">
          <MacroStepperField label="ENERGY (KCAL)" name="calories" colorClass="text-[#B8432F]" value={calories} onChange={edit(setCalories)} step={25} />
          <MacroStepperField label="PROTEIN (G)" name="protein in grams" colorClass="text-[#2D6A4F]" value={protein} onChange={edit(setProtein)} step={5} />
          <MacroStepperField label="CARBS (G)" name="carbs in grams" colorClass="text-[#B45309]" value={carbs} onChange={edit(setCarbs)} step={5} />
          <MacroStepperField label="FAT (G)" name="fat in grams" colorClass="text-[#B8432F]" value={fat} onChange={edit(setFat)} step={2} last />
        </div>

        {/* Also keep it in saved meals */}
        <button
          type="button"
          role="checkbox"
          aria-checked={saveAsTemplate}
          onClick={() => setSaveAsTemplate((v) => !v)}
          className="w-full min-h-11 flex items-center gap-2.5 py-1 px-1 cursor-pointer"
        >
          <span
            className={cn(
              "w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all shrink-0",
              saveAsTemplate ? "bg-[#2D6A4F] border-[#2D6A4F]" : "border-stone-300"
            )}
          >
            {saveAsTemplate && <Check className="w-3.5 h-3.5 text-white" />}
          </span>
          <span className="text-xs font-semibold text-[#57534E] flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5 text-[#2D6A4F]" />
            Also add to my saved meals
          </span>
        </button>

        {initialDraft?.incomplete && <label className="flex items-start gap-2 text-xs min-h-11"><input type="checkbox" checked={missingConfirmed} onChange={event => setMissingConfirmed(event.target.checked)} className="mt-0.5" />The scan contained missing foods. I have included them in these nutrition totals.</label>}
        <p className="text-xs text-[#57534E]">Fill every nutrition field; enter 0 for a nutrient that isn&apos;t there. Calories must be more than 0.</p>
      </div>
    </Modal>
  );
}

// ── SAVED MEALS MODAL ────────────────────────────────────────────────────────
function SavedMealsModal({
  templates,
  userId,
  date,
  onLog,
  onDelete,
  onClose,
}: {
  templates: MealTemplate[];
  userId: string;
  date: string;
  onLog: (meal: Omit<MealEntry, "id">, templateId: string) => unknown | Promise<unknown>;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<MealTemplate | null>(null);

  if (selected) {
    return (
      <LogTemplateView
        template={selected}
        userId={userId}
        date={date}
        onBack={() => setSelected(null)}
        onLog={onLog}
        onClose={onClose}
      />
    );
  }

  const query = search.trim().toLowerCase();
  const filtered = templates.filter((t) => t.name.toLowerCase().includes(query));

  return (
    <Modal title="Saved meals" onClose={onClose}>
      <div className="space-y-3.5">
        {/* Search bar */}
        {templates.length > 0 && (
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6B645A]" />
            <input
              type="search"
              enterKeyHint="search"
              aria-label="Search saved meals"
              className="w-full min-h-11 bg-[#F6F3EC] rounded-full pl-10 pr-4 py-2 text-xs text-[#1C1917] outline-none border border-[#1C1917]/[0.06]"
              placeholder="Search saved meals (e.g. oats, dosa)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}

        {templates.length === 0 ? (
          <div className="text-center py-8">
            <Bookmark className="w-10 h-10 text-[#6B645A] mx-auto mb-2 opacity-50" />
            <p className="font-serif text-base text-[#1C1917]">No saved meals yet</p>
            <p className="text-xs text-[#57534E] mt-1 px-4 leading-relaxed">
              Open a logged meal and tap &ldquo;Save for later&rdquo; to keep it here.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-center text-xs text-[#57534E] py-6" role="status">
            No saved meals match &ldquo;{search.trim()}&rdquo;.
          </p>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((t) => {
              const thumb = resolveDishThumbnail(t.name);
              return (
                <div
                  key={t.id}
                  className="bg-[#F6F3EC] rounded-[22px] p-3 flex items-center justify-between gap-2 border border-[#1C1917]/[0.05]"
                >
                  <button
                    type="button"
                    aria-label={`Choose portion for ${t.name}`}
                    onClick={() => setSelected(t)}
                    className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-[#EFECE4]">
                      <img src={thumb} alt="" loading="lazy" className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-xs text-[#1C1917] leading-snug truncate">
                        {t.name}
                      </h4>
                      <p className="text-xs text-[#6B645A] mt-0.5 truncate">
                        Per {t.baseQuantity} {t.unit}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="bg-[#FADCD5]/70 text-[#B8432F] text-xs font-bold px-2 py-0.2 rounded-full whitespace-nowrap">
                          {Math.round(t.macros.calories)} kcal
                        </span>
                        <span className="bg-[#D1FAE5] text-[#1B4332] text-xs font-bold px-2 py-0.2 rounded-full whitespace-nowrap">
                          {Math.round(t.macros.proteinG)}g P
                        </span>
                        <span className="text-xs text-[#57534E] whitespace-nowrap">
                          {Math.round(t.macros.carbsG)}g C · {Math.round(t.macros.fatG)}g F
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      aria-label={`Log ${t.name}`}
                      onClick={() => setSelected(t)}
                      className="min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full px-3.5 text-xs font-semibold whitespace-nowrap shadow-xs transition-all cursor-pointer"
                    >
                      + Log
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete saved meal ${t.name}`}
                      onClick={() => onDelete(t.id)}
                      className="w-11 h-11 rounded-full flex items-center justify-center text-[#6B645A] hover:text-[#B8432F] hover:bg-[#FADCD5] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

// ── LOG TEMPLATE VIEW (scale and log a saved meal) ──────────────────────────────
function LogTemplateView({
  template,
  userId,
  date,
  onBack,
  onLog,
  onClose,
}: {
  template: MealTemplate;
  userId: string;
  date: string;
  onBack: () => void;
  onLog: (meal: Omit<MealEntry, "id">, templateId: string) => unknown | Promise<unknown>;
  onClose: () => void;
}) {
  const isToday = date === todayString();
  const scaledFor = (q: number) => {
    const f = (q || 0) / (template.baseQuantity || 1);
    return {
      calories: String(Math.round(template.macros.calories * f)),
      protein: String(Math.round(template.macros.proteinG * f)),
      carbs: String(Math.round(template.macros.carbsG * f)),
      fat: String(Math.round(template.macros.fatG * f)),
      fiber: template.macros.fiberG != null ? String(Math.round(template.macros.fiberG * f)) : "",
    };
  };

  const [qty, setQty] = useState(String(template.baseQuantity));
  const [macros, setMacros] = useState(scaledFor(template.baseQuantity));

  const setQtyAndScale = (v: string) => {
    setQty(v);
    setMacros(scaledFor(Number(v)));
  };

  const stepSize = template.baseQuantity >= 1 ? 1 : 0.5;
  const step = (delta: number) => {
    const next = Math.max(0, Math.round(((Number(qty) || 0) + delta) * 10) / 10);
    setQtyAndScale(String(next));
  };

  const [saving, setSaving] = useState(false);
  const savePending = useRef(false);
  const parsedMacros = { calories: Number(macros.calories), proteinG: Number(macros.protein), carbsG: Number(macros.carbs), fatG: Number(macros.fat) };
  const canLog = qty.trim() !== "" && Number.isFinite(Number(qty)) && Number(qty) > 0 && validMealMacros(parsedMacros);
  const handleLog = async () => {
    if (!canLog || savePending.current) return;
    savePending.current = true; setSaving(true);
    const q = Number(qty);
    const label = q === template.baseQuantity ? template.name : `${template.name} (${qty} ${template.unit})`;
    try { await onLog(
      {
        userId,
        date,
        name: label,
        macros: {
          calories: Number(macros.calories) || 0,
          proteinG: Number(macros.protein) || 0,
          carbsG: Number(macros.carbs) || 0,
          fatG: Number(macros.fat) || 0,
          ...(macros.fiber ? { fiberG: Number(macros.fiber) } : {}),
        },
        createdAt: mealTimestampFor(date),
      },
      template.id
    ); } finally { savePending.current = false; setSaving(false); }
  };

  return (
    <Modal title={template.name} onClose={onClose} footer={(
<div className="flex gap-2">
          <button
            onClick={onBack}
            type="button"
            className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-3.5 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={handleLog}
            disabled={!canLog || saving}
            type="button"
            className="flex-1 min-h-11 bg-[#C94A38] hover:bg-[#B23D2D] text-white rounded-full py-3.5 text-xs font-semibold shadow-md transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#C94A38]"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? "Saving meal…" : isToday ? "Log meal" : `Log to ${shortDayLabel(date)}`}</span>
          </button>
        </div>
)}>
      <div className="space-y-4">
        <button
          onClick={onBack}
          type="button"
          className="min-h-11 text-xs font-semibold text-[#2D6A4F] flex items-center gap-1 -mt-2 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Back to saved meals
        </button>

        {/* Quantity Stepper */}
        <div className="bg-[#F6F3EC] rounded-2xl p-3.5 border border-[#1C1917]/[0.05]">
          <label htmlFor="saved-meal-qty" className="text-xs font-bold uppercase tracking-wider text-[#6B645A] block mb-1">
            PORTION
          </label>
          <div className="flex items-center gap-3">
            <button
              aria-label="Decrease saved meal portion"
              onClick={() => step(-stepSize)}
              type="button"
              className="w-11 h-11 rounded-full bg-white text-base font-bold flex items-center justify-center cursor-pointer shadow-2xs"
            >
              -
            </button>
            <input
              id="saved-meal-qty"
              type="number"
              inputMode="decimal"
              enterKeyHint="done"
              aria-label="Saved meal portion quantity"
              min="0.01"
              step="any"
              className="w-20 text-center text-lg font-bold bg-transparent text-[#1C1917] outline-none"
              value={qty}
              onChange={(e) => setQtyAndScale(e.target.value)}
            />
            <span className="text-xs font-bold text-[#6B645A]">{template.unit}</span>
            <button
              aria-label="Increase saved meal portion"
              onClick={() => step(stepSize)}
              type="button"
              className="w-11 h-11 rounded-full bg-white text-base font-bold flex items-center justify-center cursor-pointer shadow-2xs"
            >
              +
            </button>
          </div>
        </div>

        {/* Scaled Macro Donut Breakdown */}
        <div className="bg-[#191D1A] text-white rounded-[24px] p-4 shadow-md">
          <MacroDonutBreakdown
            variant="dark"
            calories={canLog ? Number(macros.calories) : 0}
            carbs={canLog ? Number(macros.carbs) : 0}
            fat={canLog ? Number(macros.fat) : 0}
            protein={canLog ? Number(macros.protein) : 0}
          />
        </div>

        {!canLog && <p className="text-xs text-[var(--satat-brand)]">Enter a portion above 0 to log this meal.</p>}
      </div>
    </Modal>
  );
}

// ── SAVE MEAL FOR LATER MODAL ─────────────────────────────────────────────────
function SaveTemplateModal({
  userId,
  initial,
  onSave,
  onClose,
}: {
  userId: string;
  initial: { name: string; macros: MealMacros };
  onSave: (t: Omit<MealTemplate, "id">) => boolean | Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial.name.replace(/^(breakfast|lunch|dinner|snack):\s*/i, ""));
  const [baseQuantity] = useState("1");
  const [unit, setUnit] = useState("serving");
  const [saving, setSaving] = useState(false);
  const savePending = useRef(false);
  const macros = {
    calories: String(Math.round(initial.macros.calories)),
    protein: String(Math.round(initial.macros.proteinG)),
    carbs: String(Math.round(initial.macros.carbsG)),
    fat: String(Math.round(initial.macros.fatG)),
  };

  const units = ["serving", "bowl", "plate", "piece", "cup", "g"];
  const canSave = Boolean(name.trim()) && validMealMacros(initial.macros);

  const handleSave = async () => {
    if (!canSave || savePending.current) return;
    savePending.current = true;
    setSaving(true);
    try {
      await onSave({
        userId,
        name: name.trim(),
        baseQuantity: Number(baseQuantity) || 1,
        unit: unit.trim() || "serving",
        macros: {
          calories: Number(macros.calories) || 0,
          proteinG: Number(macros.protein) || 0,
          carbsG: Number(macros.carbs) || 0,
          fatG: Number(macros.fat) || 0,
          ...(initial.macros.fiberG != null ? { fiberG: Math.round(initial.macros.fiberG) } : {}),
        },
        createdAt: Date.now(),
        useCount: 0,
      });
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal title="Save meal for later" onClose={onClose} footer={(
<div className="flex gap-2">
          <button
            onClick={onClose}
            type="button"
            className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-3 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={!canSave || saving}
            type="button"
            className="flex-1 min-h-11 bg-[#191D1A] hover:bg-[#2D6A4F] text-white rounded-full py-3 text-xs font-semibold shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#191D1A]"
          >
            {saving ? "Saving…" : "Save meal"}
          </button>
        </div>
)}>
      <div className="space-y-4">
        <div>
          <label htmlFor="save-meal-name" className="text-xs font-bold uppercase tracking-wider text-[#6B645A] block mb-1">
            NAME *
          </label>
          <input
            id="save-meal-name"
            className="w-full min-h-11 bg-[#F6F3EC] rounded-xl px-3.5 py-2.5 text-xs font-bold text-[#1C1917] outline-none"
            aria-label="Saved meal name"
            enterKeyHint="done"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-autofocus
          />
        </div>

        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-[#6B645A] block mb-1.5">
            SERVING UNIT
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Serving unit">
            {units.map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={unit === u}
                onClick={() => setUnit(u)}
                className={cn(
                  "min-h-11 px-3.5 rounded-full text-xs font-bold transition-all cursor-pointer",
                  unit === u ? "bg-[#2D6A4F] text-white" : "bg-[#EFECE4] text-[#57534E]"
                )}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

      </div>
    </Modal>
  );
}

// ── GOALS MODAL ───────────────────────────────────────────────────────────────
function GoalsModal({
  goals,
  goalsSet,
  onSave,
  onClose,
}: {
  goals: MacroGoals | null;
  goalsSet: boolean;
  onSave: (g: MacroGoals) => boolean | Promise<boolean>;
  onClose: () => void;
}) {
  const start = goals ?? DEFAULT_MACRO_GOALS;
  const [form, setForm] = useState({
    calories: String(start.calories),
    proteinG: String(start.proteinG),
    carbsG: String(start.carbsG),
    fatG: String(start.fatG),
  });
  const [saving, setSaving] = useState(false);
  const savePending = useRef(false);
  const problem = goalsProblem(form);

  const handleSave = async () => {
    if (problem || savePending.current) return;
    savePending.current = true;
    setSaving(true);
    try {
      await onSave({
        calories: Math.round(Number(form.calories)),
        proteinG: Math.round(Number(form.proteinG)),
        carbsG: Math.round(Number(form.carbsG)),
        fatG: Math.round(Number(form.fatG)),
      });
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };

  const fields = [
    { key: "calories" as const, color: "text-[#B8432F]" },
    { key: "proteinG" as const, color: "text-[#2D6A4F]" },
    { key: "carbsG" as const, color: "text-[#B45309]" },
    { key: "fatG" as const, color: "text-[#B8432F]" },
  ];

  return (
    <Modal title="Daily goals" onClose={onClose} footer={(
      <div className="space-y-2">
        {problem && <p className="text-xs text-[#B8432F] text-center" aria-live="polite">{problem}</p>}
        <div className="flex gap-2">
          <button
            onClick={onClose}
            type="button"
            className="flex-1 min-h-11 bg-[#EFECE4] text-[#1C1917] rounded-full py-3 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            type="button"
            disabled={Boolean(problem) || saving}
            className="flex-1 min-h-11 bg-[#191D1A] hover:bg-[#2D6A4F] text-white rounded-full py-3 text-xs font-semibold shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#191D1A]"
          >
            {saving ? "Saving…" : "Save goals"}
          </button>
        </div>
      </div>
    )}>
      <p className="text-xs text-[#57534E] -mt-2 mb-4 font-medium">
        {goalsSet
          ? "Your daily targets for calories and macros."
          : "You haven’t set goals yet. These are starting suggestions; change them to suit you."}
      </p>
      <div className="space-y-3 mb-5">
        {fields.map(({ key, color }) => {
          const range = GOAL_RANGES[key];
          return (
            <div
              key={key}
              className="grid grid-cols-12 items-center gap-3 bg-[#F6F3EC] rounded-2xl p-3 border border-[#1C1917]/[0.05]"
            >
              <label htmlFor={`goal-${key}`} className={cn("col-span-3 text-xs font-bold", color)}>{range.label}</label>
              <input
                id={`goal-${key}`}
                type="number"
                inputMode="numeric"
                enterKeyHint={key === "fatG" ? "done" : "next"}
                min={range.min}
                max={range.max}
                className="col-span-7 min-h-11 text-right text-sm font-bold bg-transparent text-[#1C1917] outline-none"
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              />
              <span className="col-span-2 text-xs font-semibold text-[#6B645A] whitespace-nowrap text-left">{range.unit}</span>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

// ── MEAL PHOTO PREVIEW CONTAINER (Compliant Next.js Image) ────────────────────
export function MealPhotoPreview({
  preview,
  scanning,
  reestimating,
  scanStage,
  setError,
}: {
  preview: string;
  scanning?: boolean;
  reestimating?: boolean;
  scanStage?: string;
  setError: (err: string) => void;
}) {
  if (!preview) return null;
  return (
    <div className="relative w-full h-44 rounded-xl overflow-hidden">
      <NextImage
        src={preview}
        alt="Meal preview"
        fill
        unoptimized
        className="object-cover"
        onError={() => setError("Image preview not supported. Please select a JPG or PNG.")}
      />
      {(scanning || reestimating) && (
        <div className="absolute inset-0 bg-black/50 rounded-xl flex items-center justify-center gap-2 text-white z-10">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-sm font-semibold">
            {scanning ? scanStage : "Recalculating macros..."}
          </span>
        </div>
      )}
    </div>
  );
}

// ── EDIT MEAL MODAL ──────────────────────────────────────────────────────────

interface EditMealModalProps {
  meal: MealEntry;
  /** Resolves true when saved; on false the sheet stays open with the user's edits. */
  onSave: (mealId: string, updates: Partial<MealEntry>) => Promise<boolean>;
  onClose: () => void;
}

function EditMealModal({ meal, onSave, onClose }: EditMealModalProps) {
  // The stored name is kept as typed; an old "lunch: " prefix is dropped because the slot is saved separately.
  const [name, setName] = useState(meal.name.replace(/^(breakfast|lunch|dinner|snack):\s*/i, ""));
  const [mealType, setMealType] = useState<MealSlot>(() => slotOfMeal(meal));
  // Strings, so clearing a field leaves it empty instead of snapping to "0".
  const [calories, setCalories] = useState(String(Math.round(Number(meal.macros?.calories) || 0)));
  const [protein, setProtein] = useState(String(Math.round(Number(meal.macros?.proteinG) || 0)));
  const [carbs, setCarbs] = useState(String(Math.round(Number(meal.macros?.carbsG) || 0)));
  const [fat, setFat] = useState(String(Math.round(Number(meal.macros?.fatG) || 0)));
  const [saving, setSaving] = useState(false);
  const savePending = useRef(false);

  const check = checkMealFields({ calories, proteinG: protein, carbsG: carbs, fatG: fat });
  const problem = !name.trim() ? "Add a meal name." : check.problem;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem || !check.macros || savePending.current) return;
    savePending.current = true;
    setSaving(true);
    try {
      const ok = await onSave(meal.id, {
        name: name.trim(),
        mealType,
        macros: mergeMealMacros(meal.macros, check.macros),
      });
      if (ok) onClose();
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };

  const numberField = (
    id: string,
    label: string,
    labelClass: string,
    unit: string,
    value: string,
    setValue: (v: string) => void,
    last?: boolean
  ) => (
    <div className="bg-[#F6F3EC] rounded-2xl p-2.5 border border-[#1C1917]/[0.06]">
      <label htmlFor={id} className={cn("text-xs font-bold uppercase block", labelClass)}>{label}</label>
      <div className="flex items-center gap-1 mt-0.5">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          enterKeyHint={last ? "done" : "next"}
          min="0"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-h-11 bg-transparent text-sm font-bold text-[#191D1A] outline-none w-full"
        />
        <span className="text-xs text-[#6B645A] font-mono">{unit}</span>
      </div>
    </div>
  );

  return (
    <Sheet
      title="Edit meal"
      onClose={onClose}
      footer={(
        <div className="space-y-2">
          {problem && (
            <p className="text-xs text-[#B8432F] text-right" aria-live="polite">{problem}</p>
          )}
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-11 px-5 rounded-full bg-[#EFECE4] hover:bg-[#E5E1D8] text-[#191D1A] text-xs font-bold cursor-pointer transition-all active:scale-95 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-meal-form"
              disabled={saving || Boolean(problem)}
              className="h-11 px-6 rounded-full bg-[#2D6A4F] hover:bg-[#245740] text-white text-xs font-bold cursor-pointer transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#2D6A4F]"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>
      )}
    >
      <form id="edit-meal-form" onSubmit={handleSubmit} className="space-y-4">
        {/* Meal Slot Selector */}
        <div>
          <span className="text-xs font-bold text-[#6B645A] tracking-wider uppercase block mb-1.5">
            Meal
          </span>
          <SlotPicker value={mealType} onChange={setMealType} />
        </div>

        {/* Meal Name Input */}
        <div>
          <label htmlFor="edit-meal-name" className="text-xs font-bold text-[#6B645A] tracking-wider uppercase block mb-1">
            Meal name
          </label>
          <input
            id="edit-meal-name"
            type="text"
            enterKeyHint="next"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. 2 Chapatis, Dal, and Curd"
            required
            className="w-full min-h-11 bg-[#F6F3EC] rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-[#191D1A] outline-none border border-[#1C1917]/[0.06] focus:border-[#2D6A4F]"
          />
        </div>

        {/* Macros Grid */}
        <div>
          <span className="text-xs font-bold text-[#6B645A] tracking-wider uppercase block mb-1.5">
            Nutrition
          </span>
          <div className="grid grid-cols-2 gap-2.5">
            {numberField("edit-meal-calories", "Calories", "text-[#B8432F]", "kcal", calories, setCalories)}
            {numberField("edit-meal-protein", "Protein", "text-[#2D6A4F]", "g", protein, setProtein)}
            {numberField("edit-meal-carbs", "Carbs", "text-[#57534E]", "g", carbs, setCarbs)}
            {numberField("edit-meal-fat", "Fat", "text-[#57534E]", "g", fat, setFat, true)}
          </div>
        </div>
      </form>
    </Sheet>
  );
}
