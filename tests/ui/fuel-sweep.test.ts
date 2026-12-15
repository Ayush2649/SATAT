import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  batchSummary,
  calorieBalance,
  checkMealFields,
  clampToToday,
  goalsProblem,
  hasDishMatch,
  mealTimestampFor,
  mergeMealMacros,
  plainCategoryLabel,
  saveMealBatch,
  shortDayLabel,
  slotOfMeal,
} from "@/lib/nutrition/fuel-ui";
import { formatDate, localDateString } from "@/lib/utils";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");
const diet = read("components/diet/DietPage.tsx");
const scanner = read("components/diet/MealScannerModal.tsx");
const voice = read("components/diet/VoiceMealModal.tsx");

describe("Fuel: meal number checks (D4, D16)", () => {
  const ok = { calories: "450", proteinG: "20", carbsG: "50", fatG: "12" };

  it("accepts a normal meal", () => {
    expect(checkMealFields(ok)).toEqual({ macros: { calories: 450, proteinG: 20, carbsG: 50, fatG: 12 }, problem: null });
  });

  it("blocks 0 kcal instead of silently saving 1", () => {
    const r = checkMealFields({ ...ok, calories: "0" });
    expect(r.macros).toBeNull();
    expect(r.problem).toMatch(/more than 0/);
  });

  it("blocks empty, negative and absurd values with a reason", () => {
    expect(checkMealFields({ ...ok, fatG: "" }).problem).toMatch(/Fill in/);
    expect(checkMealFields({ ...ok, proteinG: "-3" }).problem).toMatch(/0 or more/);
    expect(checkMealFields({ ...ok, calories: "99999" }).problem).toMatch(/one meal/);
    expect(checkMealFields({ ...ok, carbsG: "5000" }).problem).toMatch(/too high/);
  });

  it("the Add and Edit forms show the reason next to the disabled button", () => {
    expect(diet).toContain("blockReason");
    expect(diet).not.toContain("Math.max(1, Number(calories)");
  });
});

describe("Fuel: editing a meal (D1, D8, D9)", () => {
  it("keeps fibre and other fields the form doesn't show", () => {
    const merged = mergeMealMacros({ calories: 300, proteinG: 10, carbsG: 40, fatG: 8, fiberG: 6 }, { calories: 320, proteinG: 12, carbsG: 40, fatG: 8 });
    expect(merged).toEqual({ calories: 320, proteinG: 12, carbsG: 40, fatG: 8, fiberG: 6 });
  });

  it("keeps the meal's slot: stored, legacy prefix, then time of day", () => {
    expect(slotOfMeal({ mealType: "Dinner", name: "Dal", createdAt: 0 })).toBe("dinner");
    expect(slotOfMeal({ name: "breakfast: Poha" })).toBe("breakfast");
    const at = new Date(2026, 11, 9, 13, 15).getTime();
    expect(slotOfMeal({ name: "Rajma rice", createdAt: at })).toBe("lunch");
  });

  it("a failed save keeps the sheet open; the name gets no slot prefix", () => {
    expect(diet).toMatch(/handleUpdateMeal = async \([^)]*\): Promise<boolean>/);
    expect(diet).toContain("return false;");
    expect(diet).toContain("if (ok) onClose();");
    expect(diet).not.toContain("name: `${mealType}: ${name.trim()}`");
    expect(diet).not.toContain('|| "lunch"');
  });

  it("number inputs ask for a number keyboard and keep string state", () => {
    expect(diet).toContain('inputMode="decimal"');
    expect(diet).toContain('inputMode="numeric"');
    expect(diet).not.toContain("setCalories(Number(e.target.value))");
    expect(read("components/diet/ScanComponentEditor.tsx")).not.toMatch(/type="number"(?! inputMode)/);
  });
});

describe("Fuel: loading the day (D2, D25, D29)", () => {
  it("a failed load shows an error card with Retry, not an empty day", () => {
    expect(diet).toContain("Couldn&apos;t load your meals");
    expect(diet).toContain("setLoadError(true)");
    expect(diet).toContain("setReloadKey((k) => k + 1)");
    expect(diet).not.toContain("No Meals Logged Today");
  });

  it("ignores a late answer for a day the user has left", () => {
    expect(diet).toContain("requestedDate !== dateRef.current");
    expect(diet).toContain("created.date !== dateRef.current");
  });

  it("does not auto-expand the first meal on every load", () => {
    expect(diet).not.toContain("setExpandedMealId(loadedMeals[0].id)");
  });
});

describe("Fuel: voice Log All (D3)", () => {
  it("reports failures so the sheet can stay open", async () => {
    const { saved, failed } = await saveMealBatch([1, 2, 3, 4], async (n) => {
      if (n === 3) throw new Error("offline");
      return n;
    });
    expect(saved).toEqual([1, 2, 4]);
    expect(failed).toEqual([3]);
  });

  it("one summary toast", () => {
    expect(batchSummary(4, 4)).toEqual({ message: "Logged 4 meals", kind: "success" });
    expect(batchSummary(3, 4).message).toMatch(/^Logged 3 of 4 meals/);
    expect(batchSummary(3, 4).kind).toBe("warning");
    expect(batchSummary(0, 2).kind).toBe("error");
  });

  it("the modal guards double taps and keeps failed items", () => {
    expect(voice).toContain("savingRef.current");
    expect(voice).toContain("setMeals(failed)");
    expect(voice).toContain("disabled={meals.length === 0 || saving}");
    expect(diet).toContain("if (failed.length === 0) setShowVoiceMeal(false)");
    expect(diet).not.toContain("await handleAddMeal(normalized)");
  });
});

describe("Fuel: scanner (D5, D6, D7, D15)", () => {
  it("has separate camera and gallery pickers, and resets the input", () => {
    expect(scanner.match(/capture="environment"/g)?.length).toBe(1);
    expect(scanner).toContain("Take photo");
    expect(scanner).toContain("Choose from gallery");
    expect(scanner).toContain('e.target.value = "";');
  });

  it("errors offer Try again and Choose another photo", () => {
    expect(scanner).toContain("Try again");
    expect(scanner).toContain("Choose another photo");
  });

  it("the no-food card has its own hint box and button", () => {
    expect(scanner).toContain('id="scan-nofood-hint"');
    expect(scanner).toContain("Analyze with hint");
  });

  it("a backdrop tap can't abort a running scan", () => {
    expect(scanner).toContain("closeOnBackdrop={!scanning && !saving}");
  });
});

describe("Fuel: past days and dates (D10, D11)", () => {
  it("a past-day meal gets the slot's usual time, today keeps the clock", () => {
    const now = new Date(2026, 11, 11, 22, 5);
    const past = new Date(mealTimestampFor("2026-12-09", "breakfast", now));
    expect(localDateString(past)).toBe("2026-12-09");
    expect([past.getHours(), past.getMinutes()]).toEqual([8, 30]);
    expect(mealTimestampFor("2026-12-11", "breakfast", now)).toBe(now.getTime());
    expect(shortDayLabel("2026-12-09")).toBe("9 Dec");
  });

  it("never goes past today", () => {
    expect(clampToToday("2026-12-12", "2026-12-11")).toBe("2026-12-11");
    expect(clampToToday("2026-12-01", "2026-12-11")).toBe("2026-12-01");
    expect(diet).toContain("max={today}");
    expect(diet).toContain("disabled={date >= today}");
  });

  it("formatDate reads YYYY-MM-DD as a local day", () => {
    expect(formatDate("2026-12-09")).toBe("Dec 9, 2026");
    expect(formatDate(new Date(2026, 0, 31))).toBe("Jan 31, 2026");
  });

  it("past-day copy uses the date, not 'Today'", () => {
    expect(diet).toContain("`Meals on ${dayLabel}`");
    expect(diet).toContain("`Log to ${shortDayLabel(date)}`");
    expect(scanner).not.toContain("Today’s Fuel");
  });
});

describe("Fuel: honest numbers and copy (D18, D19, D22, D24, D26)", () => {
  it("shows over vs remaining, rounded", () => {
    expect(calorieBalance(2000, 2250.6)).toEqual({ amount: 251, over: true });
    expect(calorieBalance(2000, 1500.2)).toEqual({ amount: 500, over: false });
    expect(diet).not.toContain("kcal deficit");
  });

  it("doesn't present default goals as the user's", () => {
    expect(diet).not.toMatch(/goals\?\.proteinG \|\| 150/);
    expect(diet).toContain("Set goals");
  });

  it("only real dish matches get the Matched badge; no fake serving label", () => {
    expect(hasDishMatch("Dal chawal")).toBe(true);
    expect(hasDishMatch("Something unusual")).toBe(false);
    expect(diet).toContain("{isMatched && (");
    expect(diet).not.toContain("<span>1 Serving</span>");
  });

  it("plain words", () => {
    expect(plainCategoryLabel("NIGHT RESTORATION")).toBe("LATE SNACK");
    for (const word of ["Repertoire", "Staple", "NOURISHMENT", "RITUAL SCAN"]) {
      expect(diet + scanner).not.toContain(word);
    }
    expect(diet).toContain('plural(meals.length, "meal")');
  });

  it("meal ideas open the form instead of logging in one tap", () => {
    expect(diet).toContain("openMealIdea(");
    expect(diet).toContain("SUGGESTIONS");
  });
});

describe("Fuel: saved meals and goals (D12, D13, D17)", () => {
  it("saved-meal delete can be undone and logging one says so", () => {
    expect(diet).toMatch(/handleDeleteTemplate[\s\S]*runUndoable\(/);
    expect(diet).toContain("toast(`Logged ${created?.name || meal.name}`");
  });

  it("the saved-meal copy is written only after the meal saved; Save is guarded", () => {
    expect(diet).toContain("if (saved && saveAsTemplate)");
    expect(diet).toContain("templateSavePending.current");
  });

  it("goals have sensible ranges and a save guard", () => {
    const form = { calories: "2000", proteinG: "120", carbsG: "200", fatG: "60" };
    expect(goalsProblem(form)).toBeNull();
    expect(goalsProblem({ ...form, calories: "50" })).toMatch(/between 800 and 8000/);
    expect(goalsProblem({ ...form, fatG: "" })).toMatch(/Enter a number/);
    expect(diet).toContain("goalsSavePending.current");
  });
});

describe("Fuel: scanner asks loudly for dishes to confirm", () => {
  it("shows a named banner and a Log button that jumps to the next dish to check", () => {
    const src = read("components/diet/MealScannerModal.tsx");
    expect(src).toContain("checkBannerText(toCheck)");
    expect(src).toContain('role="alert"');
    expect(src).toContain("onClick={goToNextCheck}");
    expect(src).toContain("logButtonText({ toCheck: toCheck.length");
  });
});
