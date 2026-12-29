import { NextRequest, NextResponse } from "next/server";
import { aiLimitGuard } from "@/lib/ai/usageLimit";
import { AI_FAILED, readAiRequest } from "@/lib/ai/safeRequest";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { callTextWithFallback } from "@/lib/ai/groq";
import { MODELS, MAX_TOKENS, textModels } from "@/lib/ai/models";
import { isTimedExercise, setSeconds } from "@/lib/workouts/sets";

const CARDIO_MET: Record<string, number> = {
  walking: 3.5, running: 9.8, cycling: 7.5, hiking: 5.3,
  mountain_climbing: 8.0, swimming: 7.0, jump_rope: 11.8,
  elliptical: 5.0, stair_climbing: 9.0, rowing: 7.0,
};

export const maxDuration = 30;

const num = z.coerce.number();
/** Room for a far longer session than anyone logs; only the fields the review uses are read. */
const Body = z.object({
  exercises: z.array(z.object({
    name: z.string().max(200),
    type: z.string().max(40).nullish(),
    sets: z.array(z.object({
      reps: num.nullish(), weight: num.nullish(), unit: z.string().max(20).nullish(), durationSeconds: num.nullish(),
    })).max(100),
  })).max(60).nullish(),
  cardioLogs: z.array(z.object({
    activity: z.string().max(60), durationMinutes: num, distanceKm: num.nullish(),
  }).passthrough()).max(30).nullish(),
  durationMinutes: num.nullish(),
  bodyWeightKg: num.nullish(),
  progress: z.unknown(),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const read = await readAiRequest(req, Body, 150_000);
  if (read.response) return read.response;
  const limited = await aiLimitGuard(session, "summary");
  if (limited) return limited;

  const { exercises, cardioLogs, bodyWeightKg, progress } = read.data;
  const durationMinutes = read.data.durationMinutes ?? 0;

  // The comparison with last time, worked out from the user's own log (lib/workouts/progress).
  const progressLines: string[] = (Array.isArray(progress) ? progress : [])
    .filter((l: unknown): l is string => typeof l === "string")
    .slice(0, 20)
    .map((l: string) => l.replace(/\s+/g, " ").trim().slice(0, 400))
    .filter(Boolean);

  const weight = bodyWeightKg ?? 70;

  const cardioWithCalories = (cardioLogs ?? []).map((c: any) => {
    const met = CARDIO_MET[c.activity] ?? 5.0;
    const cals = Math.round(met * weight * (c.durationMinutes / 60));
    return { ...c, caloriesBurned: cals };
  });
  const totalCardioCals = cardioWithCalories.reduce((sum: number, c: any) => sum + c.caloriesBurned, 0);

  const exerciseText = (exercises ?? [])
    .map((ex: any) => {
      const timed = isTimedExercise(ex);
      const setsText = ex.sets
        .map((s: any, i: number) => {
          const weightStr = s.unit === "bodyweight" ? "bodyweight" : `${s.weight}${s.unit}`;
          const seconds = timed ? setSeconds(s) : 0;
          if (seconds) return `  Set ${i + 1}: held ${seconds} seconds${s.unit !== "bodyweight" && s.weight ? ` with ${weightStr}` : ""}`;
          return `  Set ${i + 1}: ${s.reps} reps × ${weightStr}`;
        })
        .join("\n");
      return `${ex.name}:\n${setsText}`;
    })
    .join("\n\n");

  const cardioText = cardioWithCalories.length > 0
    ? cardioWithCalories
        .map((c: any) => `  • ${c.activity.replace(/_/g, " ")} — ${c.durationMinutes > 0 ? `${c.durationMinutes} min` : "time not given"}${c.distanceKm ? `, ${c.distanceKm} km` : ""}${c.caloriesBurned > 0 ? ` (~${c.caloriesBurned} kcal)` : ""}`)
        .join("\n")
    : "None";

  const hasStrength = (exercises ?? []).length > 0;
  const hasCardio   = cardioWithCalories.length > 0;

  const prompt = `You are a strength coach reviewing one athlete's session against their own last session. Be analytical: every claim must quote a number from the data below.

Athlete body weight: ${bodyWeightKg ? `${bodyWeightKg} kg` : "not provided"}
Workout duration: ${durationMinutes} minutes
${hasStrength ? `\nStrength exercises today:\n${exerciseText}` : ""}
${hasCardio ? `\nCardio performed:\n${cardioText}\nTotal cardio calories burned: ~${totalCardioCals} kcal` : ""}
${progressLines.length > 0 ? `\nCOMPARISON WITH THE LAST TIME EACH EXERCISE WAS DONE (exact, taken from the athlete's log):\n${progressLines.join("\n")}` : "\nNo earlier session to compare with: this is the baseline. Say so, and do not mention any past numbers."}

Rules:
- Past numbers may come ONLY from the comparison above. Never invent a previous weight, rep count, date or percentage.
- Say plainly where they improved, where they stayed level and where they dropped, with the before and after numbers and the change.
- Holds such as planks are timed: talk about them in seconds, never reps.
- Address the athlete as "you".

Write exactly these sections:
1. **Overall Performance** – 1-2 sentences naming the biggest change since last time, with its numbers (e.g. "100 kg × 12 last Monday to 100 kg × 15 today, 3 more reps").
2. **What You Did Well** – 2-3 bullet points, each quoting a before → after comparison or a number from today.
3. **Intensity Level** – rate as exactly one of: Low / Moderate / High / Very High — brief explanation
4. **Areas to Improve** – 2-3 bullet points on lifts that stalled or dropped, or the weakest part of today, and why it matters.
5. **Next Session Tip** – exact targets to grow further: for each main lift the weight × reps to attempt next time, following progressive overload (add reps up to 12, then add the smallest weight step and rebuild reps).
${hasCardio ? "6. **Cardio Insight** – brief comment on the cardio work and its fitness impact" : ""}

Keep it specific and under 300 words.`;

  try {
    const result = await callTextWithFallback(textModels([MODELS.summarizeWorkout]), {
      messages:   [{ role: "user", content: prompt }],
      maxTokens:   MAX_TOKENS.summarizeWorkout,
      temperature: 0.6,
      feature:     "summarizeWorkout",
    });

    const summary = result.data;

    // Intensity extraction logic unchanged
    const lowerSummary = summary.toLowerCase();
    let strengthMet = 5.0;
    if (lowerSummary.includes("very high")) strengthMet = 8.5;
    else if (lowerSummary.includes("high"))     strengthMet = 6.5;
    else if (lowerSummary.includes("moderate")) strengthMet = 5.0;
    else if (lowerSummary.includes("low"))      strengthMet = 3.5;

    const strengthCals = hasStrength ? Math.round(strengthMet * weight * (durationMinutes / 60)) : 0;
    const caloriesBurned = strengthCals + totalCardioCals;

    // Response shape unchanged — frontend reads { summary, caloriesBurned, cardioWithCalories }
    return NextResponse.json({ summary, caloriesBurned, cardioWithCalories });
  } catch (err: any) {
    console.error("[summarize-workout] AI error:", err?.code, err?.message);
    return NextResponse.json({ error: AI_FAILED }, { status: 500 });
  }
}

