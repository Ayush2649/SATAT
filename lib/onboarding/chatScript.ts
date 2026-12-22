/**
 * What Orbit says in the chat onboarding, and how each answer reads back in the thread.
 * Pure: no React, so it is easy to test and to reword.
 */
import type { CanonicalStep } from "@/lib/onboarding/constants";
import type { OnboardingFormValues } from "@/components/onboarding/types";
import type { HealthCondition } from "@/lib/onboarding/validation";
import type { OrbitMood } from "@/components/orbit/OrbitHalo";

export const SKIPPED = "Skipped for now";

export const FOCUS_CHOICES = [
  { id: "fat_loss", label: "Build a leaner body", hint: "Lose fat, keep your energy", image: "https://images.unsplash.com/photo-1517838277536-f5f99be501cd?auto=format&fit=crop&w=300&q=70" },
  { id: "muscle_gain", label: "Build strength and muscle", hint: "Get stronger, week by week", image: "https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=300&q=70" },
  { id: "habit_routine", label: "Build consistent habits", hint: "Meals, sleep and a steady routine", image: "https://images.unsplash.com/photo-1495214783159-3503fd1b572d?auto=format&fit=crop&w=300&q=70" },
  { id: "vitality_health", label: "Boost daily energy", hint: "Eat well, no afternoon crash", image: "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=300&q=70" },
] as const;

export const SEX_CHOICES = [
  { id: "female", label: "Female" },
  { id: "male", label: "Male" },
  { id: "prefer_not_to_say", label: "Prefer not to say" },
] as const;

export const PACE_CHOICES = [
  { id: "relaxed", label: "Gentle", kgPerWeek: 0.23 },
  { id: "steady", label: "Steady", kgPerWeek: 0.36 },
  { id: "fast", label: "Faster", kgPerWeek: 0.55 },
] as const;

export const ACTIVITY_CHOICES = [
  { id: "sedentary", label: "Mostly seated", hint: "Desk job, driving, reading" },
  { id: "lightly_active", label: "On my feet part-time", hint: "About 5,000–8,000 steps" },
  { id: "moderately_active", label: "Moving most of the day", hint: "10,000+ steps" },
  { id: "very_active", label: "Physically demanding work", hint: "Heavy, high-effort days" },
] as const;

export const DAY_CHOICES = [2, 3, 4, 5] as const;

export const TIME_CHOICES = [
  { id: "<20", label: "Under 20 min" },
  { id: "20-30", label: "20–30 min" },
  { id: "30-45", label: "30–45 min" },
  { id: "45-60", label: "45–60 min" },
  { id: "60+", label: "60+ min" },
] as const;

export const WINDOW_CHOICES = [
  { id: "morning", label: "Mornings" },
  { id: "afternoon", label: "Afternoons" },
  { id: "evening", label: "Evenings" },
  { id: "flexible", label: "Flexible" },
] as const;

export const EXPERIENCE_CHOICES = [
  { id: "beginner", label: "Beginner" },
  { id: "intermediate", label: "Intermediate" },
  { id: "advanced", label: "Advanced" },
] as const;

export const EQUIPMENT_CHOICES = [
  { id: "commercial_gym", label: "A full gym", hint: "Machines, racks and free weights", image: "https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=300&q=70" },
  { id: "home_dumbbells", label: "Home, with dumbbells", hint: "Dumbbells and a bench", image: "https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?auto=format&fit=crop&w=300&q=70" },
  { id: "bodyweight_only", label: "Anywhere, no equipment", hint: "Bodyweight only", image: "https://images.unsplash.com/photo-1518611012118-696072aa579a?auto=format&fit=crop&w=300&q=70" },
] as const;

export const DIET_CHOICES = [
  { id: "vegetarian", label: "Vegetarian", image: "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=300&q=70" },
  { id: "eggetarian", label: "Eggetarian", image: "https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=300&q=70" },
  { id: "non_vegetarian", label: "Non-vegetarian", image: "https://images.unsplash.com/photo-1532550907401-a500c9a57435?auto=format&fit=crop&w=300&q=70" },
  { id: "vegan", label: "Vegan", image: "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=300&q=70" },
  { id: "anything", label: "I eat everything", image: "https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=300&q=70" },
] as const;

export const AVOIDANCE_CHOICES = ["Lactose / Dairy", "Gluten", "Nuts", "Soy", "Seafood"] as const;

export const HEALTH_CHOICES: readonly { id: HealthCondition; label: string; short: string }[] = [
  { id: "pregnant_breastfeeding", label: "Pregnant or breastfeeding", short: "pregnant or breastfeeding" },
  { id: "diabetes", label: "Type 1 or Type 2 diabetes", short: "diabetes" },
  { id: "cardiovascular", label: "A heart condition", short: "a heart condition" },
  { id: "disordered_eating", label: "History of disordered eating", short: "disordered eating history" },
  { id: "physical_injury", label: "An injury that limits movement", short: "an injury" },
  { id: "none", label: "None of these", short: "None of these" },
];

/** "Where did you hear about us?", asked right after the goal on first setup. */
export const SOURCE_CHOICES = [
  { id: "instagram", label: "Instagram", summary: "Instagram" },
  { id: "youtube", label: "YouTube", summary: "YouTube" },
  { id: "friend", label: "A friend", summary: "From a friend" },
  { id: "google", label: "Google", summary: "Google" },
  { id: "whatsapp", label: "WhatsApp", summary: "WhatsApp" },
  { id: "other", label: "Somewhere else", summary: "Somewhere else" },
] as const;

export function sourceLines(): { lines: string[]; mood: OrbitMood } {
  return { mood: "happy", lines: ["Quick one: where did you hear about SATAT?"] };
}

export function sourceSummary(v: OnboardingFormValues): string {
  return SOURCE_CHOICES.find((c) => c.id === v.heardFrom)?.summary ?? SKIPPED;
}

/**
 * How long Orbit "types" before saying a line: longer lines take a little longer, like a person.
 * The first line of a question waits a bit more (Orbit is reading your answer).
 */
export function revealPause(index: number, text: string): number {
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  return index === 0 ? clamp(380 + text.length * 9, 520, 950) : clamp(220 + text.length * 7, 380, 800);
}

/** "How's this going so far?", asked right after the workouts question on first setup. */
export function ratingLines(): { lines: string[]; mood: OrbitMood } {
  return { mood: "happy", lines: ["Halfway there!", "How's this going so far?"] };
}

export function ratingSummary(v: OnboardingFormValues): string {
  const n = v.setupRating;
  return n && n >= 1 && n <= 5 ? `${n} out of 5 stars` : SKIPPED;
}

/** Orbit's reply to the stars, said at the start of the next question. */
function ratingReaction(v: OnboardingFormValues, isUpdateMode?: boolean): string | null {
  if (isUpdateMode || !v.setupRating) return null;
  return v.setupRating >= 4 ? "Glad you're enjoying it!" : "Thanks for telling me. I'll keep the rest quick.";
}

const labelOf = <T extends { id: string; label: string }>(list: readonly T[], id: unknown) =>
  list.find((c) => c.id === id)?.label ?? null;

/** Resting energy (Mifflin–St Jeor), only when every measurement is known. */
export function restingEnergy(v: OnboardingFormValues): number | null {
  const { heightCm: h, weightKg: w, age: a, biologicalSex: sex } = v;
  if (!h || !w || !a || h < 120 || w < 35 || a < 18 || a > 100) return null;
  const base = 10 * w + 6.25 * h - 5 * a;
  if (sex === "male") return Math.round(base + 5);
  if (sex === "female") return Math.round(base - 161);
  return null;
}

const GOAL_REACTION: Record<string, string> = {
  fat_loss: "Leaner it is. Gentle and steady, no crash diets.",
  muscle_gain: "Strength it is. I'll make sure you eat enough to grow.",
  habit_routine: "Habits it is. Small wins, every single day.",
  vitality_health: "Energy it is. Steady meals, no 3 PM slump.",
};

function energyLine(v: OnboardingFormValues): string | null {
  const kcal = restingEnergy(v);
  return kcal ? `Your body burns about ${kcal.toLocaleString("en-IN")} kcal a day at rest.` : null;
}

const paceAsked = (v: OnboardingFormValues) => v.focusGoal === "fat_loss" || v.focusGoal === "muscle_gain";

/** Orbit's message for a step: one or two short bubbles, and the face it makes. */
export function orbitLines(
  step: CanonicalStep,
  v: OnboardingFormValues,
  opts: { isUpdateMode?: boolean } = {}
): { lines: string[]; mood: OrbitMood } {
  const lead = (...l: (string | null)[]) => l.filter((x): x is string => Boolean(x));
  switch (step) {
    case "step_0_consent":
      return { mood: "happy", lines: ["Hi, I'm Orbit! I'll build your plan in about a minute.", "First, two quick checks."] };
    case "step_1_focus":
      return opts.isUpdateMode
        ? { mood: "listening", lines: ["Let's update your setup.", "What matters most to you right now?"] }
        : { mood: "listening", lines: ["Thanks! What would you like to feel 12 weeks from today?"] };
    case "step_2_physical":
      return {
        mood: "listening",
        lines: lead(GOAL_REACTION[v.focusGoal ?? ""] ?? null, "A few numbers so my maths is right. They stay private."),
      };
    case "step_3_pace": {
      const energy = energyLine(v);
      const ask = v.focusGoal === "muscle_gain"
        ? "Any target weight in mind, and how fast should we build?"
        : "Any target weight in mind, and how fast should we go?";
      return { mood: energy ? "insight" : "listening", lines: lead(energy, ask) };
    }
    case "step_4_activity": {
      const energy = paceAsked(v) ? null : energyLine(v);
      return { mood: energy ? "insight" : "listening", lines: lead(energy, "How active is a normal day for you?") };
    }
    case "step_5_workout_rhythm":
      return { mood: "happy", lines: ["Got it. Should I plan workouts for you too?"] };
    case "step_6_workout_env":
      return { mood: "listening", lines: lead(ratingReaction(v, opts.isUpdateMode), "Where will you train?") };
    case "step_7_diet":
      return {
        mood: "happy",
        lines: v.includeWorkouts === false
          ? lead(ratingReaction(v, opts.isUpdateMode), "No problem, we can add workouts any time.", "Now food. How do you usually eat?")
          : lead("Your training's sorted.", "Now food. How do you usually eat?"),
      };
    case "step_8_health":
      return { mood: "encouraging", lines: ["Last one, and it stays private.", "Do any of these apply? I'll keep your plan safe around them."] };
    case "step_9_reveal":
      return { mood: "celebrating", lines: ["Your plan is ready!"] };
  }
}

/** How the user's answer reads as their bubble in the thread. */
export function answerSummary(step: CanonicalStep, v: OnboardingFormValues, health: HealthCondition[]): string {
  switch (step) {
    case "step_0_consent":
      return "I'm 18+ and I agree";
    case "step_1_focus":
      return labelOf(FOCUS_CHOICES, v.focusGoal) ?? SKIPPED;
    case "step_2_physical": {
      const parts = [
        v.biologicalSex ? labelOf(SEX_CHOICES, v.biologicalSex) : null,
        v.age ? `${v.age} yrs` : null,
        v.heightCm ? `${Math.round(v.heightCm)} cm` : null,
        v.weightKg ? `${Math.round(v.weightKg * 10) / 10} kg` : null,
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : SKIPPED;
    }
    case "step_3_pace": {
      const pace = labelOf(PACE_CHOICES, v.paceTier);
      if (!pace) return SKIPPED;
      return v.targetWeightKg ? `${pace} pace · target ${v.targetWeightKg} kg` : `${pace} pace`;
    }
    case "step_4_activity":
      return labelOf(ACTIVITY_CHOICES, v.activityLevel) ?? SKIPPED;
    case "step_5_workout_rhythm": {
      if (v.includeWorkouts === false) return "No workouts for now";
      return [
        v.workoutDaysPerWeek ? `${v.workoutDaysPerWeek} days a week` : null,
        labelOf(TIME_CHOICES, v.availableTrainingTimeMinutes),
        labelOf(WINDOW_CHOICES, v.preferredTrainingWindow),
        labelOf(EXPERIENCE_CHOICES, v.trainingExperience),
      ].filter(Boolean).join(" · ") || SKIPPED;
    }
    case "step_6_workout_env":
      return labelOf(EQUIPMENT_CHOICES, v.equipmentAccess) ?? SKIPPED;
    case "step_7_diet": {
      const pattern = labelOf(DIET_CHOICES, v.dietaryPattern);
      if (!pattern) return SKIPPED;
      const avoid = (v.foodAvoidances ?? []).map((a) => a.split(" / ")[0].toLowerCase());
      return avoid.length ? `${pattern} · no ${avoid.join(", ")}` : pattern;
    }
    case "step_8_health": {
      if (health.includes("none")) return "None of these";
      const picked = HEALTH_CHOICES.filter((c) => health.includes(c.id)).map((c) => c.short);
      if (!picked.length) return SKIPPED;
      const text = picked.join(", ");
      return text[0].toUpperCase() + text.slice(1);
    }
    case "step_9_reveal":
      return "";
  }
}
