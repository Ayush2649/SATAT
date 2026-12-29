import { NextRequest, NextResponse } from "next/server";
import { aiLimitGuard } from "@/lib/ai/usageLimit";
import { AI_FAILED, readAiRequest } from "@/lib/ai/safeRequest";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { callTextWithFallback } from "@/lib/ai/groq";
import { MODELS, MAX_TOKENS, textModels } from "@/lib/ai/models";

export const maxDuration = 30;

const num = z.coerce.number();
const Macros = z.object({ calories: num, proteinG: num, carbsG: num, fatG: num });
const Body = z.object({
  meals: z.array(z.object({ name: z.string().max(500), macros: Macros })).max(60),
  goals: Macros.partial().nullish(),
  totals: Macros,
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const read = await readAiRequest(req, Body, 60_000);
  if (read.response) return read.response;
  const limited = await aiLimitGuard(session, "summary");
  if (limited) return limited;

  const { meals, totals } = read.data;
  const goals = read.data.goals ? { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, ...read.data.goals } : null;

  const mealList = meals.length > 0
    ? meals.map((m: any) =>
        `- ${m.name}: ${Math.round(m.macros.calories)} kcal | P: ${Math.round(m.macros.proteinG)}g | C: ${Math.round(m.macros.carbsG)}g | F: ${Math.round(m.macros.fatG)}g`
      ).join("\n")
    : "No meals logged yet today.";

  let prompt = "";

  if (goals && typeof goals.calories === "number" && goals.calories > 0) {
    const calPct  = Math.round((totals.calories  / goals.calories)  * 100);
    const protPct = Math.round((totals.proteinG  / goals.proteinG)  * 100);
    const carbPct = Math.round((totals.carbsG    / goals.carbsG)    * 100);
    const fatPct  = Math.round((totals.fatG      / goals.fatG)      * 100);

    const calRemaining  = Math.max(goals.calories  - totals.calories,  0);
    const protRemaining = Math.max(goals.proteinG  - totals.proteinG,  0);
    const carbRemaining = Math.max(goals.carbsG    - totals.carbsG,    0);
    const fatRemaining  = Math.max(goals.fatG      - totals.fatG,      0);

    prompt = `You are a personal nutrition coach specializing in Indian cuisine. Analyze today's meals and give practical, specific advice to help meet daily macro goals.

DAILY GOALS:
- Calories: ${goals.calories} kcal
- Protein: ${goals.proteinG}g
- Carbs: ${goals.carbsG}g
- Fat: ${goals.fatG}g

MEALS LOGGED TODAY:
${mealList}

CURRENT TOTALS vs GOALS:
- Calories:  ${Math.round(totals.calories)}/${goals.calories} kcal (${calPct}%) — ${Math.round(calRemaining)} kcal remaining
- Protein:   ${Math.round(totals.proteinG)}/${goals.proteinG}g (${protPct}%) — ${Math.round(protRemaining)}g remaining
- Carbs:     ${Math.round(totals.carbsG)}/${goals.carbsG}g (${carbPct}%) — ${Math.round(carbRemaining)}g remaining
- Fat:       ${Math.round(totals.fatG)}/${goals.fatG}g (${fatPct}%) — ${Math.round(fatRemaining)}g remaining

Provide a structured response:
1. **Today's Score** – One sentence on how today is tracking overall.
2. **Biggest Gap** – Which macro is most off target and why it matters.
3. **What to Eat Next** – 2-3 specific Indian food suggestions (with approximate macros) to close the biggest gaps before end of day.
4. **One Thing to Avoid** – What to skip or limit for the rest of today.
5. **Tomorrow's Focus** – One specific habit or meal change for tomorrow.

Be concise, motivating, and specific. Under 220 words. No generic advice.`;
  } else {
    prompt = `You are a supportive, mindful nutrition coach specializing in Indian cuisine.
The user is tracking meals intuitively without numerical calorie/macro targets.
Analyze their meal variety, protein quality, fiber, and timing.
Do NOT compare against fixed numerical calorie targets or invent a fictitious calorie denominator.

MEALS LOGGED TODAY:
${mealList}

TOTALS LOGGED TODAY:
- Calories: ${Math.round(totals.calories)} kcal
- Protein: ${Math.round(totals.proteinG)}g
- Carbs: ${Math.round(totals.carbsG)}g
- Fat: ${Math.round(totals.fatG)}g

Provide a structured response:
1. **Mindful Balance** – One sentence celebrating their consistency and evaluating meal variety.
2. **Nutritional Quality** – Practical assessment of protein, fiber, and whole foods in today's choices.
3. **What to Eat Next** – 2 wholesome Indian food suggestions to nourish their energy.
4. **Gentle Tip** – One simple suggestion for mindful eating or hydration.
5. **Tomorrow's Rhythm** – One habit focus for tomorrow.

Be warm, concise, and grounded. Under 220 words.`;
  }

  try {
    const result = await callTextWithFallback(textModels([MODELS.summarizeNutrition]), {
      messages:   [{ role: "user", content: prompt }],
      maxTokens:   MAX_TOKENS.summarizeNutrition,
      temperature: 0.6,
      feature:     "summarizeNutrition",
    });

    // Response shape unchanged — frontend reads { summary }
    return NextResponse.json({ summary: result.data });
  } catch (err: any) {
    console.error("[summarize-nutrition] AI error:", err?.code, err?.message);
    return NextResponse.json({ error: AI_FAILED }, { status: 500 });
  }
}

