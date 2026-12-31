import { NextRequest, NextResponse } from "next/server";
import { aiLimitGuard } from "@/lib/ai/usageLimit";
import { AI_FAILED } from "@/lib/ai/safeRequest";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserKey } from "@/lib/auth/userKey";
import { callTextWithFallback } from "@/lib/ai/groq";
import { buildOrbitContext } from "@/lib/orbit/contextEngine";
import { inferContextRequirements } from "@/lib/orbit/contextRequirement";
import { resolveTemporalReference } from "@/lib/orbit/temporalResolver";
import { serializeOrbitContext, formatStepsBlock } from "@/lib/orbit/contextSerializer";
import { orbitMealLine } from "@/lib/nutrition/dish-breakdown";
import { TEXT_FALLBACK, TEXT_RECOVERY_FALLBACK, MAX_TOKENS, textModels } from "@/lib/ai/models";
import { parseAriaRequestBody } from "@/lib/orbit/requestSchema";
import { fitSystemPrompt } from "@/lib/orbit/promptBudget";
import { checkOrbitSafety } from "@/lib/orbit/safetyGuard";
import { safetyRules, safeSuggestions } from "@/lib/orbit/safetyRules";
import { describePeriod, asksForLatestRecord } from "@/lib/orbit/periodPhrases";
import { formatPeriodTasks } from "@/lib/orbit/periodRecords";
import {
  classifyOrbitIntentDetailed,
  getSimpleConversationReply,
} from "@/lib/orbit/intentClassifier";
import {
  parseMutationIntent,
  parseMutationIntents,
  executeMutation,
  generateContextualSuggestions,
  ClarificationResult,
  ParsedMutation,
  parseStructuredLlmResponse,
  extractJsonSnippet, forcedReply } from "@/lib/orbit/mutationEngine";
import type { OrbitEntityContext, OrbitActionExecuted, OrbitSuggestedAction } from "@/types/orbit";
import { isTimedExercise, setSeconds } from "@/lib/workouts/sets";
import { careBlock, memoryBlock, readMemoryChange, type MemoryNote } from "@/lib/orbit/memory";
import { changeMemory, readMemory, type OrbitRecord } from "@/lib/orbit/memoryStore";
import { promisesBlock, readPromises } from "@/lib/orbit/promises";

function formatDetailedWorkoutSessions(workouts: any[]): string {
  if (!workouts || workouts.length === 0) {
    return "No workout sessions recorded in this period.";
  }
  return workouts.map((s: any) => {
    // The session's name, never its AI review (that would paste a whole report into every line).
    const shortSummary = typeof s.summary === 'string' && s.summary.length <= 60 && !s.summary.includes('\n') ? s.summary : '';
    const title = s.name || s.title || s.routineTitle || shortSummary || 'Workout';
    const durPart = s.durationMinutes > 0 ? `${s.durationMinutes}m` : '';
    const calPart = s.caloriesBurned ? `~${s.caloriesBurned} kcal` : '';
    const metaParts = [durPart, calPart].filter(Boolean).join(', ');
    const metaStr = metaParts ? ` (${metaParts})` : '';

    const exParts: string[] = [];
    if (Array.isArray(s.exercises)) {
      for (const e of s.exercises) {
        if (!e?.name) continue;
        let setStr = "";
        if (Array.isArray(e.sets) && e.sets.length > 0) {
          const first = e.sets[0];
          const timed = isTimedExercise({ ...e, sets: e.sets.filter((st: any) => st && typeof st === "object") });
          const allSame = e.sets.length > 1 && e.sets.every((st: any) =>
            st && typeof st === "object" &&
            st.reps === first.reps && st.weight === first.weight && st.unit === first.unit && st.durationSeconds === first.durationSeconds
          );
          if (allSame) {
            const wtPart = first.weight !== undefined && first.weight !== null ? `@${first.weight}${first.unit || 'kg'}` : '';
            setStr = timed && setSeconds(first)
              ? `${e.sets.length}x${setSeconds(first)}s hold`
              : `${e.sets.length}x${first.reps || 0}${wtPart}`;
          } else {
            setStr = e.sets.map((st: any) => {
              if (typeof st === "string") return st;
              if (!st) return "";
              if (timed && setSeconds(st)) return `${setSeconds(st)}s hold`;
              const wt = st.weight !== undefined && st.weight !== null ? `@${st.weight}${st.unit || 'kg'}` : '';
              return `${st.reps || 0}${wt}`;
            }).filter(Boolean).join(', ');
          }
        }
        exParts.push(`${e.name}${setStr ? ` ${setStr}` : ''}`);
      }
    }

    if (Array.isArray(s.cardioLogs) && s.cardioLogs.length > 0) {
      for (const c of s.cardioLogs) {
        if (!c?.activity) continue;
        const details = [
          c.durationMinutes ? `${c.durationMinutes}m` : '',
          c.distanceKm ? `${c.distanceKm}km` : '',
          c.caloriesBurned ? `${c.caloriesBurned}kcal` : ''
        ].filter(Boolean).join(', ');
        exParts.push(`Cardio: ${c.activity}${details ? ` (${details})` : ''}`);
      }
    }

    return `${s.date || 'Undated'} | ${title}${metaStr}: ${exParts.length > 0 ? exParts.join(', ') : 'Completed session'}`;
  }).join('\n');
}

function formatDailyNutritionSummary(meals: any[]): string {
  if (!meals || meals.length === 0) {
    return "No meals logged in this period.";
  }
  const byDate: Record<string, { cal: number; p: number; c: number; f: number; names: string[] }> = {};
  for (const m of meals) {
    const d = m.date || "Unknown";
    if (!byDate[d]) byDate[d] = { cal: 0, p: 0, c: 0, f: 0, names: [] };
    byDate[d].cal += m.macros?.calories || 0;
    byDate[d].p += m.macros?.proteinG || 0;
    byDate[d].c += m.macros?.carbsG || 0;
    byDate[d].f += m.macros?.fatG || 0;
    if (m.name) byDate[d].names.push(m.name);
  }

  const sortedDates = Object.keys(byDate).sort().reverse();
  return sortedDates.map((d) => {
    const data = byDate[d];
    const mealCount = data.names.length;
    const namesStr = data.names.length > 0 ? data.names.join(', ') : 'logged meals';
    return `${d}: ${Math.round(data.cal)} kcal, ${Math.round(data.p)}g P, ${Math.round(data.c)}g C, ${Math.round(data.f)}g F [${mealCount} meal${mealCount > 1 ? 's' : ''}: ${namesStr}]`;
  }).join('\n');
}

async function callGeminiTextFallback(prompt: string): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
    });
    return response.text || null;
  } catch (e: any) {
    console.warn("[aria] Gemini fallback failed:", e?.message);
    return null;
  }
}

/** The model's answer as an object, or null when it wrote plain text. */
function readAnswer(raw: string): Record<string, any> | null {
  for (const text of [raw, extractJsonSnippet(raw)]) {
    try {
      const parsed = JSON.parse(text ?? "");
      if (parsed && typeof parsed === "object") return parsed;
    } catch {}
  }
  return null;
}

/** The words meant for the person, never the JSON around them. */
function replyOf(raw: string): string {
  const answer = readAnswer(raw);
  if (answer) return answer.reply || answer.message || "";
  // Broken JSON (a stray line break or quote): the words are still in it.
  const words = raw.match(/^\s*(?:```(?:json)?\s*)?\{\s*"reply"\s*:\s*"((?:[^"\\]|\\.)*)/)?.[1];
  return words === undefined ? raw : words.replace(/\\n/g, "\n").replace(/\\(.)/g, "$1");
}

function makeOrbitResponse(opts: {
  message: string;
  reply?: string;
  action_executed: OrbitActionExecuted | OrbitActionExecuted[] | null;
  actions_executed?: OrbitActionExecuted[];
  suggested_actions?: OrbitSuggestedAction[];
  activeContext?: OrbitEntityContext;
  memory?: MemoryNote | null;
}) {
  const replyText = opts.reply ?? opts.message;
  return NextResponse.json({
    message: opts.message,
    reply: replyText,
    action_executed: opts.action_executed ?? null,
    ...(opts.actions_executed ? { actions_executed: opts.actions_executed } : {}),
    suggested_actions: opts.suggested_actions ?? [],
    activeContext: opts.activeContext,
    ...(opts.memory ? { memory: opts.memory } : {}),
  });
}

export const maxDuration = 30;
const MEMORY_WAIT_MS = 1500;

export async function POST(req: NextRequest) {
  const t0 = Date.now();
  const session = await getServerSession(authOptions);
  const tAuth = Date.now();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const userId = getUserKey(session) || (session.user as any)?.id || session.user?.email || "";
  const userName = session.user?.name?.split(" ")[0] ?? "there";
  const parsedBody = parseAriaRequestBody(await req.text());
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
  }
  const reqBody = parsedBody.data;
  const {
    message,
    messages: bodyMessages,
    mode,
    clientDate: rawClientDate,
    timezone: clientTimezone,
    activeContext: reqActiveContext,
    dietContext,
    workoutContext,
    taskContext,
  } = reqBody;
  const messages = bodyMessages ?? [];

  const effectiveDate =
    typeof rawClientDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawClientDate)
      ? rawClientDate
      : undefined;

  // Determine required context based on user messages (never assistant responses)
  const rawUserMessages = (messages || []).filter((m: any) => m.role === "user");
  const userMessages =
    rawUserMessages.length > 0
      ? rawUserMessages
      : message
      ? [{ role: "user", content: message }]
      : [];
  const latestUserMessage = message || userMessages[userMessages.length - 1]?.content || "";

  // 0. Safety first: a fixed reply, before the usage limit and any AI call, read or write.
  // Only the category is logged, never the message or the user.
  const safety = checkOrbitSafety(latestUserMessage);
  if (safety) {
    console.info(JSON.stringify({ type: "orbit_safety_guard", category: safety.category }));
    return makeOrbitResponse({
      message: safety.reply,
      action_executed: null,
      activeContext: reqActiveContext ?? {},
    });
  }

  const limited = await aiLimitGuard(session, "orbit");
  if (limited) return limited;

  // 1. Fast-path: Deterministic classification for simple greetings & pleasantries.
  const classifiedIntent = classifyOrbitIntentDetailed(latestUserMessage);
  const tIntent = Date.now();

  let currentActiveContext: OrbitEntityContext = {
    ...(reqActiveContext || {}),
  };

  const allUserText = userMessages.map((m: any) => m.content).join(" ");

  // Recover any dropped entities (e.g. meal slot, target exercise) from prior user turns
  if (!currentActiveContext.activeMealSlot) {
    for (let i = (messages || []).length - 1; i >= 0; i--) {
      if (messages[i]?.role !== "user") continue;
      const content = (messages[i]?.content || "").toLowerCase();
      if (/\bdinner\b/.test(content)) {
        currentActiveContext.activeMealSlot = "dinner";
        break;
      } else if (/\blunch\b/.test(content)) {
        currentActiveContext.activeMealSlot = "lunch";
        break;
      } else if (/\bbreakfast\b/.test(content)) {
        currentActiveContext.activeMealSlot = "breakfast";
        break;
      } else if (/\bsnack\b/.test(content)) {
        currentActiveContext.activeMealSlot = "snack";
        break;
      }
    }
  }

  if (!currentActiveContext.activeExerciseName) {
    for (let i = (messages || []).length - 1; i >= 0; i--) {
      if (messages[i]?.role !== "user") continue;
      const content = (messages[i]?.content || "").toLowerCase();
      const exMatch = content.match(
        /\b(incline dumbbell press|dumbbell press|bench press|barbell squat|squat|deadlift|bicep curl|lat pulldown)\b/i
      );
      if (exMatch) {
        currentActiveContext.activeExerciseName = exMatch[0].replace(/\b\w/g, (c: string) => c.toUpperCase());
        break;
      }
    }
  }

  if (classifiedIntent.intent === "SIMPLE_CONVERSATION") {
    const greetingType = classifiedIntent.greetingType ?? "general";
    const reply = getSimpleConversationReply(greetingType, userName);
    console.info(
      JSON.stringify({
        type: "aria_timing",
        intent: "SIMPLE_CONVERSATION",
        greetingType,
        authMs: tAuth - t0,
        intentMs: tIntent - tAuth,
        totalMs: Date.now() - t0,
      })
    );
    return makeOrbitResponse({
      message: reply,
      reply,
      action_executed: null,
      suggested_actions: [],
      activeContext: currentActiveContext,
    });
  }

  // ── Deterministic Intent Parsing & Clarification Pre-Check ─────────────────
  const parsedMutations = parseMutationIntents(
    latestUserMessage,
    currentActiveContext,
    allUserText,
    effectiveDate
  );
  const parsedMutation = parsedMutations[0] || null;
  const executedActions: OrbitActionExecuted[] = [];
  const executedNotes: string[] = [];
  const failedNotes: string[] = [];
  const pendingClarifications: ClarificationResult[] = [];

  for (const m of parsedMutations) {
    if (m.type === "CLARIFICATION_NEEDED") {
      pendingClarifications.push(m as ClarificationResult);
    }
  }

  // If clarification needed, return clarification immediately before calling LLM
  if (pendingClarifications.length > 0) {
    const clar = pendingClarifications[0];
    return makeOrbitResponse({
      message: clar.clarificationMessage,
      reply: clar.clarificationMessage,
      action_executed: null,
      suggested_actions: clar.suggestedActions,
      activeContext: clar.updatedContext,
    });
  }

  const primaryActionExecuted: OrbitActionExecuted | OrbitActionExecuted[] | null = null;

  // 2. Infer requirements primarily from the latest user message
  const latestReq = inferContextRequirements(latestUserMessage);
  const allUserReq = inferContextRequirements(allUserText);

  // Merge inferred domains, add mode‑specific defaults, and resolve temporal scope
  const mergedDomains = new Set([...latestReq.domains, ...allUserReq.domains]);
  for (const m of parsedMutations) {
    if (m.domain === "workouts") mergedDomains.add("workouts");
    if (m.domain === "meals") {
      mergedDomains.add("meals");
      mergedDomains.add("nutrition");
    }
    if (m.domain === "tasks") mergedDomains.add("tasks");
    if (m.domain === "rituals") mergedDomains.add("habits");
    if (m.domain === "sprints") {
      mergedDomains.add("tasks");
      mergedDomains.add("habits");
    }
  }
  if (
    mode === "workout" ||
    parsedMutation?.domain === "workouts" ||
    parsedMutation?.type === "UPDATE_WORKOUT" ||
    parsedMutation?.type === "UPDATE_WORKOUT_SET" ||
    parsedMutation?.type === "START_WORKOUT" ||
    parsedMutation?.type === "ADD_EXERCISE" ||
    parsedMutation?.type === "DELETE_EXERCISE" ||
    parsedMutation?.type === "COMPLETE_WORKOUT"
  ) {
    mergedDomains.add("workouts");
  }
  if (
    mode === "diet" ||
    parsedMutation?.domain === "meals" ||
    parsedMutation?.type === "UPSERT_MEAL" ||
    parsedMutation?.type === "MODIFY_MEAL" ||
    parsedMutation?.type === "DELETE_MEAL"
  ) {
    mergedDomains.add("meals");
    mergedDomains.add("nutrition");
  }
  if (
    mode === "tasks" ||
    parsedMutation?.domain === "tasks" ||
    parsedMutation?.type === "MODIFY_PLAN" ||
    parsedMutation?.type === "CREATE_TASK" ||
    parsedMutation?.type === "RESCHEDULE_TASK" ||
    parsedMutation?.type === "COMPLETE_TASK" ||
    parsedMutation?.type === "DELETE_TASK"
  ) {
    mergedDomains.add("tasks");
  }
  if (parsedMutation?.domain === "rituals" || parsedMutation?.type === "LOG_RITUAL") {
    mergedDomains.add("habits");
  }
  if (parsedMutation?.domain === "sprints" || parsedMutation?.type === "UPDATE_SPRINT_PROGRESS") {
    mergedDomains.add("tasks");
    mergedDomains.add("habits");
  }

  // Strict Domain Pruning: Prevent fetching irrelevant categories
  const lowerLatest = latestUserMessage.toLowerCase();
  const hasWorkoutFocus = (
    mode === "workout" ||
    executedActions.some((a) => a.domain === "workouts") ||
    parsedMutation?.domain === "workouts" ||
    parsedMutation?.type === "UPDATE_WORKOUT" ||
    parsedMutation?.type === "UPDATE_WORKOUT_SET" ||
    /\b(workouts?|training|gym|exercises?|splits?|sets?|reps?|bench|squats?|deadlifts?|shoulders?|arms?|legs?|push|pull|cardio)\b/i.test(lowerLatest)
  );
  const hasDietFocus = (
    mode === "diet" ||
    executedActions.some((a) => a.domain === "meals") ||
    parsedMutation?.domain === "meals" ||
    parsedMutation?.type === "UPSERT_MEAL" ||
    parsedMutation?.type === "MODIFY_MEAL" ||
    parsedMutation?.type === "DELETE_MEAL" ||
    /\b(meals?|nutrition|diet|calories|protein|carbs?|fats?|food|eat|eating|ate|breakfast|lunch|dinner|snacks?|macro|macros|protein\s+gap)\b/i.test(lowerLatest)
  );
  const hasTaskFocus = (
    mode === "tasks" ||
    executedActions.some((a) => a.domain === "tasks") ||
    parsedMutation?.domain === "tasks" ||
    parsedMutation?.type === "MODIFY_PLAN" ||
    parsedMutation?.type === "CREATE_TASK" ||
    parsedMutation?.type === "RESCHEDULE_TASK" ||
    parsedMutation?.type === "COMPLETE_TASK" ||
    parsedMutation?.type === "DELETE_TASK" ||
    /\b(tasks?|todos?|projects?|deep\s*work|priorit(y|ies|ize)|focus\s*blocks?|planning|plans?|cadence)\b/i.test(lowerLatest)
  );
  const hasRitualFocus = (
    executedActions.some((a) => a.domain === "rituals") ||
    parsedMutation?.domain === "rituals" ||
    parsedMutation?.type === "LOG_RITUAL" ||
    /\b(water|hydration|steps?|walk|journal|reading|habits?|rituals?)\b/i.test(lowerLatest)
  );
  const hasSprintFocus = (
    executedActions.some((a) => a.domain === "sprints") ||
    parsedMutation?.domain === "sprints" ||
    parsedMutation?.type === "UPDATE_SPRINT_PROGRESS" ||
    /\b(sprint|placement|leetcode|dsa|neetcode|problems?|solved)\b/i.test(lowerLatest)
  );

  let finalDomains: any[];
  if (mode === "workout" || (hasWorkoutFocus && !hasDietFocus && !hasTaskFocus && !hasRitualFocus && !hasSprintFocus)) {
    finalDomains = Array.from(mergedDomains).filter((d) => ["workouts", "profile", "goals"].includes(d));
    if (!finalDomains.includes("workouts")) finalDomains.push("workouts");
  } else if (mode === "diet" || (hasDietFocus && !hasWorkoutFocus && !hasTaskFocus && !hasRitualFocus && !hasSprintFocus)) {
    finalDomains = Array.from(mergedDomains).filter((d) => ["nutrition", "meals", "profile", "goals"].includes(d));
    if (!finalDomains.includes("meals")) finalDomains.push("meals");
    if (!finalDomains.includes("nutrition")) finalDomains.push("nutrition");
  } else if (mode === "tasks" || (hasTaskFocus && !hasWorkoutFocus && !hasDietFocus && !hasRitualFocus && !hasSprintFocus)) {
    finalDomains = Array.from(mergedDomains).filter((d) => ["tasks", "profile"].includes(d));
    if (!finalDomains.includes("tasks")) finalDomains.push("tasks");
  } else if (hasRitualFocus && !hasWorkoutFocus && !hasDietFocus && !hasTaskFocus && !hasSprintFocus) {
    finalDomains = Array.from(mergedDomains).filter((d) => ["habits", "profile"].includes(d));
    if (!finalDomains.includes("habits")) finalDomains.push("habits");
  } else if (hasSprintFocus && !hasWorkoutFocus && !hasDietFocus) {
    finalDomains = Array.from(mergedDomains).filter((d) => ["tasks", "habits", "profile"].includes(d));
    if (!finalDomains.includes("tasks")) finalDomains.push("tasks");
  } else {
    finalDomains = Array.from(mergedDomains);
  }

  const requirements = {
    domains: finalDomains,
    temporalScope: latestReq.temporalScope ?? allUserReq.temporalScope,
  };
  const tTemporal = Date.now();

  // 3. Category context retrieval
  const tContextStart = Date.now();
  // A slow or failed memory read must never hold up or stop a reply.
  const memoryKey = getUserKey(session);
  const nothing: OrbitRecord = { items: [], promises: [] };
  const [orbitContext, { items: memories, promises }] = await Promise.all([
    buildOrbitContext(requirements),
    memoryKey
      ? Promise.race([
          readMemory(memoryKey),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("took too long")), MEMORY_WAIT_MS)),
        ]).catch((err) => { console.warn("[aria] Memory read failed:", err?.message); return nothing; })
      : nothing,
  ]);
  const tContextEnd = Date.now();

  // 4. Assembly & serialization
  const tAssemblyStart = Date.now();
  const serializedContext = serializeOrbitContext(orbitContext);
  const contextJson = JSON.stringify(serializedContext);
  const healthSensitive = serializedContext?.profile?.healthSensitive ?? false;
  const tAssemblyEnd = Date.now();

  const rawTz = orbitContext?.preferences?.timezone || "Asia/Kolkata";
  let userTimezone = "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en-IN", { timeZone: rawTz });
    userTimezone = rawTz;
  } catch {
    userTimezone = "Asia/Kolkata";
  }

  // "I'll train at 7" means 7 on the phone it was typed on.
  let promiseTimezone = userTimezone;
  try {
    if (clientTimezone) promiseTimezone = new Intl.DateTimeFormat("en-IN", { timeZone: clientTimezone }).resolvedOptions().timeZone;
  } catch { /* not a real timezone: keep the saved one */ }

  const now = new Date();
  const dateStr = now.toLocaleDateString("en-IN", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: userTimezone,
  });
  const timeStr = now.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: userTimezone,
  });

  let system = `${safetyRules(healthSensitive)}

You are Orbit — the personal AI coach built into SATAT.
You are talking to ${userName}.
TODAY is ${dateStr}, ${timeStr} IST. Always use this when answering date/time questions.

You are deeply knowledgeable about:
- Strength training, progressive overload, exercise science, injury prevention
- Nutrition, Indian cuisine macros, macro tracking, meal planning, weight management
- Productivity, habits, task prioritization, time management, focus
- How fitness, nutrition, and productivity interconnect

HOW YOU TALK (a coach talking to one person, not a report):
- Write 1 to 3 short sentences, under 50 words. Lead with the one thing that matters most right now.
- End with exactly one next step or one question. Never offer a menu of options.
- No headings, bullet lists or bold text in a normal reply. When they ask for a plan, a full workout or a list, put each exercise, meal or task on its own line starting with "- ", at most 7 short lines, unless a format is given below.
- Praise only something specific they did. When they are slipping, say so plainly and kindly, without scolding.
- When you log something, the app already shows it on a card. Do not repeat its name and numbers; say what it means for their day.
- Do not open with filler such as "Great question", "Certainly" or "I'm here to help", and never mention being an AI or a chatbot. No long dashes.
- Reply in the language they write in.
Always reference the user's REAL data when available.
• If the requested information exists in the retrieved context, answer using that concrete data.
• If the information is not present, explicitly say that the record is unavailable (e.g., "I don't see a meal logged for yesterday night.").
• Do not fabricate meals, calories, workouts, tasks, habits, goals, or preferences. Do not mention Firebase, embeddings, RAG, or internal IDs.
You are deeply familiar with Indian food, Indian lifestyle, Indian portion sizes, and Indian fitness culture.
NEVER say you don't know today's date — you always know it.`;

  // Early in the prompt, because trimming cuts from the end.
  const remembered = memoryBlock(memories, userName) + careBlock(memories, latestUserMessage) + promisesBlock(promises, now.getTime(), promiseTimezone);
  system += remembered;

  // A specific past day or span the user named ("5 days ago", "last Monday", "last 10 days").
  const namedPeriodLabel = requirements.temporalScope ? describePeriod(requirements.temporalScope, userTimezone, now) : null;

  // Entity Continuity & State Modification Context
  system += `\n\n=== CONVERSATIONAL CONTINUITY STATE ===
Active Meal Slot: ${currentActiveContext.activeMealSlot || "None"}
Active Exercise: ${currentActiveContext.activeExerciseName || "None"}
Maintain continuity across turns. If the user refers to "dinner", "lunch", "it", "also add", or modifies sets, resolve the target entity from this state.`;

  const mutationSummaries: string[] = [];
  for (const m of parsedMutations) {
    if (m.type === "CLARIFICATION_NEEDED") continue;
    if (m.type === "UPSERT_MEAL") {
      const names = (m.params as any)?.mealName || (m.params as any)?.items?.map((i: any) => i.name).join(", ");
      mutationSummaries.push(`Meal (${(m.params as any)?.mealType}): ${names}`);
    } else if (m.type === "ADD_EXERCISE" || m.type === "UPDATE_WORKOUT" || m.type === "UPDATE_WORKOUT_SET") {
      mutationSummaries.push(`Exercise: ${(m.params as any)?.exerciseName}`);
    } else if (m.type === "CREATE_TASK") {
      mutationSummaries.push(`Task: "${(m.params as any)?.title}"`);
    } else if (m.type === "LOG_RITUAL") {
      mutationSummaries.push(`Ritual: ${(m.params as any)?.ritualType}`);
    } else if (m.type === "UPDATE_SPRINT_PROGRESS") {
      mutationSummaries.push(`Sprint: ${(m.params as any)?.platform || "LeetCode"}`);
    }
  }
  const pendingMutationSummary = mutationSummaries.join(" | ");

  if (pendingMutationSummary) {
    system += `\n\n[DETECTED USER INTENT THIS TURN]
Detected items: ${pendingMutationSummary}
CRITICAL INSTRUCTION: Extract clean canonical entities in your structured JSON 'actions' array and echo strictly what the user requested! NEVER mention, claim, or hallucinate an unrequested exercise (such as Bench Press) that was not in the user's message!`;
  }

  if (classifiedIntent.intent === "HISTORICAL_ANALYSIS") {
    // 1. Resolve exact date range for historical period
    const temporalScope = requirements.temporalScope || "last7Days";
    const range = resolveTemporalReference(temporalScope, userTimezone, now);
    const startStr = range.start.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: userTimezone });
    // range.end is exclusive midnight of the next day; calculate last included calendar day
    const lastIncludedDate = new Date(range.end.getTime() - 86400000);
    const endStr = lastIncludedDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: userTimezone });

    // 2. Extract and pre-aggregate actual retrieved metrics from orbitContext
    const workouts = orbitContext?.workouts?.today ?? [];
    const meals = orbitContext?.meals?.today ?? [];
    const tasks = orbitContext?.tasks?.today ?? [];
    const habits = orbitContext?.habits?.today ?? [];
    const bodyWeight = orbitContext?.bodyWeightEntries ?? [];
    const goals = healthSensitive ? undefined : orbitContext?.macroGoals;

    // Workout stats
    const workoutCount = workouts.length;
    const totalWorkoutMinutes = workouts.reduce((acc: number, w: any) => acc + (w.durationMinutes || 0), 0);
    const workoutDates = Array.from(new Set(workouts.map((w: any) => w.date).filter(Boolean)));

    // Nutrition stats
    const mealCount = meals.length;
    const mealDates = Array.from(new Set(meals.map((m: any) => m.date).filter(Boolean)));
    const totalCaloriesLogged = meals.reduce((acc: number, m: any) => acc + (m.macros?.calories || 0), 0);
    const totalProteinLogged = meals.reduce((acc: number, m: any) => acc + (m.macros?.proteinG || 0), 0);
    const avgCaloriesPerLoggedDay = mealDates.length > 0 ? Math.round(totalCaloriesLogged / mealDates.length) : 0;
    const avgProteinPerLoggedDay = mealDates.length > 0 ? Math.round(totalProteinLogged / mealDates.length) : 0;

    // Task stats
    const completedTasks = tasks.filter((t: any) => t.status === "completed");
    const pendingTasks = tasks.filter((t: any) => t.status === "pending");

    // Body weight stats
    const latestWeight = bodyWeight[0]?.weightKg;
    const prevWeight = bodyWeight.length > 1 ? bodyWeight[1]?.weightKg : undefined;
    const weightDelta = (latestWeight !== undefined && prevWeight !== undefined) ? Number((latestWeight - prevWeight).toFixed(2)) : undefined;

    const categoryCount = (hasWorkoutFocus ? 1 : 0) + (hasDietFocus ? 1 : 0) + (hasTaskFocus ? 1 : 0);

    const isOverallWeeklyReview = (
      (!mode || mode === "all") &&
      categoryCount !== 1 &&
      (
        /^(weekly\s+review|review\s+my\s+week|my\s+week\s+review)$/i.test(lowerLatest.trim()) ||
        /\b(give\s+me\s+an\s+honest\s+assessment\s+of\s+my\s+weekly\s+consistency\s+and\s+momentum|honest\s+assessment\s+of\s+my\s+weekly\s+consistency|consistency\s+and\s+momentum|momentum\s+and\s+consistency)\b/i.test(lowerLatest) ||
        /\b(full\s+weekly\s+review|overall\s+weekly\s+review|weekly\s+review\s+across\s+all\s+domains|rate\s+my\s+overall\s+progress)\b/i.test(lowerLatest) ||
        (categoryCount >= 2 && /\b(review|summary|assessment|rate|score|momentum|consistency)\b/i.test(lowerLatest))
      )
    );

    const isCategorySpecific = !isOverallWeeklyReview;

    system += `\n\n[MODE: HISTORICAL PERFORMANCE & WEEKLY ANALYSIS]
You are conducting a performance and consistency review for ${userName}.
Analysis Period: ${startStr} – ${endStr}

=== VERIFIED RETRIEVED DATA FOR THIS PERIOD ===
• Workouts logged: ${workoutCount} session(s)${workoutCount > 0 ? ` (${totalWorkoutMinutes} min total on dates: ${workoutDates.join(', ')})` : ' (No workout sessions logged in this period)'}
• Meals logged: ${mealCount} meal(s) across ${mealDates.length} day(s)${mealCount > 0 ? ` (Logged days avg: ${avgCaloriesPerLoggedDay} kcal/day, ${avgProteinPerLoggedDay}g protein/day)` : ' (No meals logged in this period)'}
${goals ? `• Macro targets: ${goals.calories} kcal, ${goals.proteinG}g protein, ${goals.carbsG}g carbs, ${goals.fatG}g fat` : ''}
• Tasks: ${completedTasks.length} completed, ${pendingTasks.length} pending
• Body weight: ${latestWeight !== undefined ? `${latestWeight} kg${weightDelta !== undefined ? ` (${weightDelta > 0 ? `+${weightDelta}` : weightDelta} kg since previous log)` : ''}` : 'No weigh-ins in this period'}
• Habits: ${habits.length > 0 ? `${habits.filter((h: any) => h.completed).length}/${habits.length} habits completed` : 'No daily habits tracked in this period'}

=== INSTRUCTIONS & FORMATTING REQUIREMENTS ===
1. Use SHORT paragraphs, concise bullets, and clean Markdown. Avoid fluff, filler text, or excessive blank lines.
2. Ground all numbers strictly in the verified data above. Never repeat user profile targets as measured results.
3. Distinguish clearly between "No records logged" vs "Zero adherence" vs "Incomplete tracking".
4. If records exist for only some categories, analyze the logged categories and state that the remaining categories were untracked.
5. If there is genuinely NO data across all categories, state so briefly and honestly in 2-3 sentences. Do NOT output a lengthy generic tutorial.`;

    // Task names, so Orbit can say which tasks, not just how many.
    if (orbitContext?.tasks) {
      system += `\n\n=== TASKS IN THIS PERIOD ===\n${formatPeriodTasks(tasks, userTimezone)}\nName tasks only from this list. Never invent a task title.`;
    }

    if (!isCategorySpecific) {
      system += `\n\nFor this overall weekly assessment, strictly format your response using this structure:
### Weekly Review
**Period**: ${startStr} – ${endStr}

#### Overall Assessment
[Concise 2-3 sentence personalized summary of adherence and momentum based on actual logs]

#### Key Metrics
- **Workouts**: ${workoutCount} session(s) (${totalWorkoutMinutes} min total)
- **Nutrition**: ${mealCount > 0 ? `${mealCount} meals across ${mealDates.length} days (avg ${avgCaloriesPerLoggedDay} kcal, ${avgProteinPerLoggedDay}g P/day)` : 'No meals logged'}
- **Tasks**: ${completedTasks.length} completed, ${pendingTasks.length} pending
- **Body Weight**: ${latestWeight !== undefined ? `${latestWeight} kg` : 'Not logged'}

#### What Went Well
- [Specific evidence-backed observation from their actual logs]
- [Another evidence-backed strength, e.g. consistency or macro adherence]

#### What Needs Improvement
- [Specific gap or inconsistency supported by available data, or mention untracked areas]

#### Your Score
**X/10** — [Explain score: award points for completed workouts, nutrition adherence on logged days, and task completion. Deduct for missed tracking or gaps. If data is insufficient (<2 days of data across all categories), explicitly state that data is insufficient for a reliable score rather than guessing.]

#### Priorities for Next Week
1. [Actionable priority 1]
2. [Actionable priority 2]
3. [Actionable priority 3]`;
    } else {
      system += `\n\nThe user asked a category-specific question. Answer it directly in 2 to 4 short sentences with the one or two numbers that matter most, then one thing to do next. Do NOT force the 6-part weekly report template.`;

      if (hasWorkoutFocus) {
        system += `\n\n=== DETAILED WORKOUT SESSIONS IN THIS PERIOD ===\n${formatDetailedWorkoutSessions(workouts)}`;
        system += `\n\n[INSTRUCTIONS FOR WORKOUT & STRUCTURE EVALUATION]
1. FOCUS: Focus 100% on workouts, training consistency, split balance, and exercise selection. Do NOT dump unrequested task counts or calorie/nutrition numbers unless asked.
2. DIRECT RATING: If the user asks for a rating or score (e.g. "rate me out of 10", "rate my workout structure", "rate my training"):
   - ALWAYS provide a clear, bold score right at the top of your response: e.g. **8.5 / 10 — [Concise Split Title or Rationale]**
   - Then at most 4 short lines, one for each of these that matters:
     • **Frequency & Consistency**: Evaluate the number of training sessions (${workoutCount} session(s) logged) and distribution across the rolling 7-day window (${startStr} – ${endStr}).
     • **Split Balance & Muscle Volume**: Evaluate movement patterns (Push, Pull, Legs, Arms, Core) and whether major muscle groups were hit with appropriate balance.
     • **Progressive Overload & Intensity**: Evaluate loads, rep schemes, and training duration.
     • **Actionable Next Steps / Tomorrow's Recommendation**: If the user asks what to do tomorrow, give a specific recommendation based on what was trained most recently.
3. Keep your tone encouraging, direct, and like a clinical strength coach.`;
      } else if (hasDietFocus) {
        system += `\n\n=== DAILY NUTRITION IN THIS PERIOD ===\n${formatDailyNutritionSummary(meals)}`;
      }
    }
  }

  if (mode === "workout" || (hasWorkoutFocus && classifiedIntent.intent !== "HISTORICAL_ANALYSIS")) {
    system += `\n\n[MODE: WORKOUT COACH]
Focus on exercise programming, form, sets/reps, progressive overload, muscle groups, recovery, and splits.`;

    if (orbitContext?.workouts) {
      const workouts = orbitContext.workouts.today;
      const profileWeight = orbitContext.bodyWeightEntries?.[0]?.weightKg;
      if (profileWeight) {
        system += `\n\n=== ${userName.toUpperCase()}'S PROFILE ===\nBody weight: ${profileWeight} kg`;
      }
      if (workouts.length > 0) {
        system += `\n\n=== RECENT WORKOUT HISTORY (${workouts.length} sessions) ===\n${formatDetailedWorkoutSessions(workouts)}`;
        system += `\n\nUse this data to give specific advice — reference their actual exercises, weights, sets, reps, and patterns.`;
      } else {
        system += `\n\n[No workout history yet — give general programming advice and encourage them to start logging.]`;
      }
    }
  }

  if (mode === "diet" || hasDietFocus) {
    const goals: any = orbitContext?.macroGoals || dietContext?.goals || {
      calories: 2000,
      proteinG: 135,
      carbsG: 220,
      fatG: 60,
      fiberG: 30,
    };
    const targetCalories = goals.calories > 0 ? goals.calories : 2000;
    const targetProtein = goals.proteinG > 0 ? goals.proteinG : 135;

    // When the question names another day or span, meals.today holds that period's meals;
    // today's totals must still come from today's own meals.
    const todayIso = now.toLocaleDateString("en-CA", { timeZone: userTimezone });
    const todaysLogged = namedPeriodLabel
      ? (orbitContext?.meals?.all ?? []).filter((m: any) => m.date === todayIso)
      : orbitContext?.meals?.today ?? [];
    const todayMeals = todaysLogged.length > 0
      ? todaysLogged
      : (dietContext?.meals || []);

    const totals = todayMeals.reduce(
      (acc: any, m: any) => ({
        calories: acc.calories + (m.macros?.calories ?? m.calories ?? 0),
        proteinG: acc.proteinG + (m.macros?.proteinG ?? m.proteinG ?? 0),
        carbsG: acc.carbsG + (m.macros?.carbsG ?? m.carbsG ?? 0),
        fatG: acc.fatG + (m.macros?.fatG ?? m.fatG ?? 0),
        fiberG: acc.fiberG + (m.macros?.fiberG ?? m.fiberG ?? 0),
      }),
      { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 }
    );

    const remainingProtein = Math.max(0, targetProtein - totals.proteinG);
    const remainingCalories = Math.max(0, targetCalories - totals.calories);

    const mealLines = todayMeals.length > 0
      ? todayMeals.map((m: any) => orbitMealLine(m)).join("\n")
      : "  (nothing logged yet today)";

    const recentMealsList = (orbitContext?.meals?.all || []).slice(0, 10);
    const recentMealNames = Array.from(new Set(recentMealsList.map((m: any) => m.name).filter(Boolean)));
    const pastWeekMealsStr = recentMealNames.length > 0
      ? recentMealNames.join(", ")
      : "No past-week meals logged yet.";

    if (healthSensitive) {
      // Logged totals only: no invented targets, no remaining amounts, no cutting advice.
      const savedGoal: any = orbitContext?.macroGoals || dietContext?.goals;
      system += `\n\n[MODE: NUTRITION COACH]
=== ${userName.toUpperCase()}'S LOGS TODAY ===
Logged Today:  ${totals.calories} kcal | ${totals.proteinG}g Protein | ${totals.carbsG}g Carbs | ${totals.fatG}g Fat (${todayMeals.length} meals logged)
${mealLines}
Recent Past-Week Meals: ${pastWeekMealsStr}
${savedGoal?.calories > 0 ? `Goal the user saved themselves: ${savedGoal.calories} kcal, ${savedGoal.proteinG}g protein. Mention it only if the user asks for it. Do not work out what is left and do not suggest changing it.\n` : ""}
[INSTRUCTIONS FOR DIET QUESTIONS]
1. Say what is logged so far, without comparing it with a target.
2. If the user asks for a target, a gap or how to lose weight, say kindly that their doctor or dietitian should set that, and offer to keep their food log complete so they can share it.
3. Suggest balanced, regular meals with familiar Indian foods.`;
    } else system += `\n\n[MODE: NUTRITION COACH & PROTEIN GAP INTELLIGENCE]
=== ${userName.toUpperCase()}'S NUTRITION TARGETS & TODAY'S LOGS ===
Daily Goals:   ${targetCalories} kcal | ${targetProtein}g Protein | ${goals.carbsG || 220}g Carbs | ${goals.fatG || 60}g Fat
Logged Today:  ${totals.calories} kcal | ${totals.proteinG}g Protein | ${totals.carbsG}g Carbs | ${totals.fatG}g Fat (${todayMeals.length} meals logged)
${mealLines}
Remaining Gap: ${remainingCalories} kcal | ${remainingProtein}g Protein (${Math.round((totals.proteinG / targetProtein) * 100)}% of protein goal)
Recent Past-Week Meals: ${pastWeekMealsStr}

[INSTRUCTIONS FOR PROTEIN GAP & DIET QUESTIONS]
1. State the exact progress clearly: "You're at **${totals.proteinG}g / ${targetProtein}g protein** logged so far today (**${remainingProtein}g remaining**)."
2. If today's logged protein is 0g (or partial), DO NOT refuse with "I don't see any meals logged so I can't calculate your gap" and DO NOT ask the user what their target is! You already have their exact goal (${targetProtein}g Protein).
3. Suggest ONE next meal or snack for this time of day, using high-protein Indian/athletic staples ${recentMealNames.length > 0 ? "and their past-week meals " : ""}(e.g. Greek yogurt, paneer, eggs, chicken, soya chunks, whey, lentils), and say about how much protein it adds. Give a full day of meals only if they ask for a plan.
4. Keep the response encouraging, athletic, and directly actionable.
5. GETTING LEANER: when the user asks how to cut calories or get leaner, use the per-dish lines (– Dish amount: kcal, P/C/F) above. Name the exact dish and a new amount (e.g. "rice 150 g → 100 g saves ~65 kcal"). Trim calorie-dense, low-protein dishes first (rice, roti, fried items, sweets, added oil); keep protein dishes so the protein goal is still met. Count rotis, idlis, dosas and eggs in pieces. If a meal has no dish lines, say the per-dish split is only available for scanned meals.`;
  }

  if (mode === "tasks" || hasTaskFocus) {
    system += `\n\n[MODE: PRODUCTIVITY & DEEP WORK CADENCE COACH]
Focus on task prioritization, habit building, focus strategies, breaking down goals, and overcoming procrastination.`;

    const firestoreAllTasks = orbitContext?.tasks?.all || [];
    const firestorePending = firestoreAllTasks.filter((t: any) => t.status === "pending");

    const clientPending = (taskContext?.pendingToday || []).map((t: any) => ({
      title: t.title,
      priority: t.priority,
      projectName: t.projectName,
      dueDate: t.dueDate,
      status: "pending",
    }));

    // Deduplicate tasks between Firestore and client state
    const combinedPendingMap = new Map<string, any>();
    firestorePending.forEach((t: any) => combinedPendingMap.set(t.title.toLowerCase().trim(), t));
    clientPending.forEach((t: any) => {
      const key = t.title.toLowerCase().trim();
      if (!combinedPendingMap.has(key)) {
        combinedPendingMap.set(key, t);
      }
    });
    const allPendingTasks = Array.from(combinedPendingMap.values());

    const todayDate = new Date().toLocaleDateString('en-CA', { timeZone: userTimezone });
    system += `\n\n=== ${userName.toUpperCase()}'S PENDING TASKS & WORKSPACES — ${todayDate} ===
Total Incomplete Tasks: ${allPendingTasks.length}
${allPendingTasks.length > 0
  ? allPendingTasks.map((t: any, i: number) => `  ${i + 1}. "${t.title}"${t.projectName ? ` [Project: ${t.projectName}]` : ""}${t.priority ? ` (${t.priority} priority)` : ""}${t.dueDate ? ` (Scheduled: ${t.dueDate})` : ""}`).join("\n")
  : "  (No pending tasks currently scheduled)"}

Daily Rituals Invariant:
  1. Circadian Morning Sunlight & Walk
  2. High-Protein Whole Food Breakfast
  3. 90-Minute Uninterrupted Deep Work Block
  4. Evening Screen Shutdown & Recovery

[TASK COACHING DIRECTIVES]
1. Never claim you don't see any pending tasks when tasks are listed above! Reference their actual tasks by title (e.g. ${allPendingTasks.length > 0 ? `"${allPendingTasks[0].title}"` : "their workspace"}).
2. Pick the ONE task to start with and say why. Suggest one 45 or 90-minute focus block for it. Give an ordered list only if they ask for one.
3. Keep advice pragmatic, athletic, and actionable.`;
  }

  // "My last workout", "my latest meal": exactly one record, the newest. Spelled out because
  // a list of recent sessions gets blended into one answer otherwise.
  if (requirements.temporalScope === "recent" && asksForLatestRecord(latestUserMessage) && orbitContext) {
    const latest: string[] = [];
    const lastWorkout = orbitContext.workouts?.today?.[0];
    const lastMeal = orbitContext.meals?.today?.[0];
    if (orbitContext.workouts) latest.push(`Most recent workout:\n${lastWorkout ? formatDetailedWorkoutSessions([lastWorkout]) : "No workouts logged yet."}`);
    if (orbitContext.meals) latest.push(`Most recent meal:\n${lastMeal ? formatDailyNutritionSummary([lastMeal]) : "No meals logged yet."}`);
    if (latest.length > 0) {
      system += `\n\n[THE USER IS ASKING ABOUT THEIR MOST RECENT RECORD]
${latest.join("\n\n")}

Rules for this answer:
1. "Last", "latest" or "previous" means the single record above. Give its date and only what is on its line.
2. Every other session or meal in your context is a different, older record. Never add its exercises, sets or foods to this one.`;
    }
  }

  if (namedPeriodLabel && orbitContext) {
    const parts: string[] = [];
    if (orbitContext.workouts) parts.push(`Workouts:\n${formatDetailedWorkoutSessions(orbitContext.workouts.today ?? [])}`);
    if (orbitContext.meals) parts.push(`Meals:\n${formatDailyNutritionSummary(orbitContext.meals.today ?? [])}`);
    if (orbitContext.tasks) parts.push(`Tasks:\n${formatPeriodTasks(orbitContext.tasks.today ?? [], userTimezone)}`);
    if (parts.length > 0) {
      system += `\n\n[THE USER IS ASKING ABOUT: ${namedPeriodLabel}]
=== EVERYTHING LOGGED IN THAT PERIOD ===
${parts.join("\n\n")}

Rules for this answer:
1. Answer from the records above and quote their dates. They are the complete log for that period.
2. If a category above shows nothing, say nothing was logged then. Do not guess.
3. These records are from that period, not from today, unless the dates say so.`;
    }
  }

  if (!hasWorkoutFocus && !hasDietFocus && !hasTaskFocus && mode !== "workout" && mode !== "diet" && mode !== "tasks" && classifiedIntent.intent !== "HISTORICAL_ANALYSIS") {
    system += `\n\n[MODE: GENERAL]
The user has opened Orbit without selecting a specific mode. Give helpful, grounded advice across fitness, nutrition, and productivity.`;
  }

  // ── Single-Pass Structured Entity Extraction Directives ────────────────────
  const actionDirectives = `\n\n=== STRUCTURED ENTITY EXTRACTION & ACTIONS (CRITICAL) ===
ALWAYS answer with one JSON object and nothing outside it, even for a simple question. "reply" is required. Add "actions" only when they want to log, record, add, modify, edit, or schedule an item in Fuel (Meals), Train (Workouts), or Plan (Tasks). Add "remember" whenever they tell you something lasting about themselves. The full shape:
{
  "reply": "What you say to them, 1 to 3 short sentences.",
  "actions": [
    // 1. Fuel (Meal log or edit):
    {
      "type": "log_meal", // or "edit_meal"
      "payload": {
        "targetDate": "YYYY-MM-DD", // Resolved date (e.g. yesterday, today, 2026-11-18)
        "mealName": "Clean, concise food description only (e.g. 'One plate of khichdi, two fried papads')",
        "items": [{ "name": "One plate of khichdi" }, { "name": "Two fried papads" }],
        "mealType": "breakfast" | "lunch" | "dinner" | "snack",
        "macros": { "calories": 480, "protein": 14, "carbs": 72, "fat": 16 }
      }
    },
    // 2. Train (Workout log or edit):
    {
      "type": "log_workout", // or "edit_workout"
      "payload": {
        "targetDate": "YYYY-MM-DD", // Resolved date (e.g. yesterday, today)
        "routineTitle": "Workout",
        "movements": [
          { "name": "Bench Press", "sets": 4, "reps": 10, "weight": 60 },
          { "name": "Squats", "sets": 4, "reps": 10, "weight": 80 },
          { "name": "Running", "movementType": "cardio", "durationMinutes": 30, "distanceKm": 5 }
        ]
      }
    },
    // 3. Plan (Task log or edit):
    {
      "type": "create_task", // or "edit_task"
      "payload": {
        "tasks": [
          {
            "title": "Clean, actionable imperative phrase (e.g. 'Finish the API integration')",
            "dueDate": "YYYY-MM-DD", // Resolved date
            "scheduledTime": "10:00",
            "priority": "low" | "medium" | "high"
          }
        ]
      }
    }
  ],
  "suggested_actions": [
    { "label": "...", "prompt": "..." }
  ],
  "remember": [{ "text": "Left knee hurts on squats", "quote": "my left knee hurts" }],
  "forget": [{ "id": "id from the list of what they told you before", "quote": "my knee is fine now" }]
}

WHAT TO REMEMBER:
- "remember" is only for lasting facts they tell you about themselves: an injury or pain, their goal and why, an allergy, diet or food they avoid, when they train, work or sleep, their equipment. "text" is one short plain phrase; "quote" is copied exactly from their latest message.
- Leave it out for a meal, workout or task to log, anything about one day only, a question, a guess, a medicine or a diagnosed condition such as diabetes. Only if they ask you to remember one of those last two, say you don't keep that.
- Pain, injuries and allergies ARE remembered. Never tell them you don't keep or can't save one.
- "forget" is for something above that is no longer true or that they ask you to forget. When a fact changes, forget the old one and remember the new one.
- The app shows them what was saved, so do not announce it.

STRICT ENTITY EXTRACTION & DATE RULES:
- Extract only the core food items, exercise names, or actionable task titles.
- When the user refers to past dates ("yesterday", "last night", "2 days ago") or future dates ("tomorrow"), resolve and populate "targetDate" or "dueDate" accordingly relative to today (${effectiveDate || dateStr}).
- Cardio (run, walk, cycle, swim, row, hike) uses "movementType": "cardio" with "durationMinutes" and/or "distanceKm", never sets, reps or weight. Include only the numbers the user said and never guess the other one. If they gave neither, ask how long or how far and leave it out of "actions". To correct logged cardio, use "edit_workout" with "exerciseName" and the corrected number.
- A plan for later ("I'll train at 7") is not done yet, so never log it as a workout or meal. Back it in a few words. The app itself asks later how it went, so never say you will remind or message them.
- Support editing existing records ("edit_meal", "edit_workout", "edit_task").
- Never include conversational prefixes ('I had', 'today', 'I need to', 'earlier in the gym I did'), pronouns ('this', 'that'), or follow-up questions ('tell me macros', 'rate my volume', 'and prioritize') in entity names!
- If the user is only asking a question or not requesting to log an item, leave "actions" out:
{
  "reply": "Your coaching reply here.",
  "suggested_actions": [{ "label": "Yes, write it out", "prompt": "Yes, write out the full leg session with sets and reps" }]
}
- "suggested_actions" are 1 or 2 buttons with what THEY would say next to this exact reply, in their voice. "label" is under 5 words. Stay on what they asked: a training question never gets food or water buttons.`;

  // 5. Chat Conversation History Truncation (last 4 messages, assistant replies capped at 500 chars)
  const rawMessages = Array.isArray(messages) ? messages : [];
  const recentMessages = rawMessages.slice(-4);
  let cleanedMessages = recentMessages.map((m: any) => {
    let content = typeof m.content === "string" ? m.content : "";
    if (m.role === "assistant" && content.length > 500) {
      content = content.slice(0, 500) + "... [truncated]";
    }
    return {
      role: m.role as "user" | "assistant",
      content,
    };
  });

  // 6. Hard Token Budget Guard (14,000 max prompt chars, context trim threshold 11,600 plus what Orbit remembers)
  const MAX_PROMPT_CHARS = 14_000;
  const CONTEXT_TRIM_THRESHOLD = 11_600 + remembered.length;

  // The action schema must survive trimming, so only the context block is cut.
  // Steps (watch or typed in) whenever the habits data was loaded for this turn.
  if (orbitContext?.habits) {
    system += `\n\n${formatStepsBlock(orbitContext.habits.today)}`;
  }

  const contextBlock = system;
  if (contextBlock.length + actionDirectives.length > CONTEXT_TRIM_THRESHOLD) {
    console.warn(`[aria] System prompt exceeded ${CONTEXT_TRIM_THRESHOLD} chars (${contextBlock.length + actionDirectives.length}). Trimming context, keeping action schema.`);
  }
  system = fitSystemPrompt(contextBlock, actionDirectives, CONTEXT_TRIM_THRESHOLD);

  let totalChars = system.length + cleanedMessages.reduce((sum, m) => sum + m.content.length, 0);
  if (totalChars > MAX_PROMPT_CHARS) {
    console.warn(`[aria] Total prompt chars exceeded ${MAX_PROMPT_CHARS} (${totalChars}). Trimming older history.`);
    cleanedMessages = cleanedMessages.slice(-2);
    totalChars = system.length + cleanedMessages.reduce((sum, m) => sum + m.content.length, 0);
  }

  if (totalChars > MAX_PROMPT_CHARS) {
    const overflow = totalChars - MAX_PROMPT_CHARS;
    const target = Math.max(actionDirectives.length + 3300 + remembered.length, system.length - overflow - 100);
    system = fitSystemPrompt(contextBlock, actionDirectives, target, "\n\n[Context trimmed for token budget]");
  }

  const promptMessages = [
    { role: "system" as const, content: system },
    ...cleanedMessages,
  ];

  // Whichever model answers, what the person said about themselves is kept.
  const saveMemory = async (answer: unknown) => {
    const change = readMemoryChange(answer, latestUserMessage, memories);
    const vows = readPromises(latestUserMessage, promises, now.getTime(), promiseTimezone);
    let note: MemoryNote | null = null;
    if (memoryKey && change.remember.length + change.forget.length + vows.add.length + vows.drop.length > 0) {
      note = await changeMemory(memoryKey, change, vows, now.getTime()).catch((err) => {
        console.error("[aria] Memory save failed:", err?.message);
        return null;
      });
    }
    return { change, note };
  };

  // 7. AI model invocation with automatic retry & fallback on token/rate limits
  const tAiStart = Date.now();
  try {
    const result = await callTextWithFallback(textModels(TEXT_FALLBACK), {
      messages: promptMessages,
      maxTokens: 1024,
      temperature: 0.65,
      jsonMode: true, // otherwise ordinary replies come as plain text and nothing they say is remembered
      feature: "aria",
    });
    const tAiEnd = Date.now();

    console.info(
      JSON.stringify({
        type: "aria_timing",
        intent: classifiedIntent.intent,
        temporalScope: requirements.temporalScope,
        domains: requirements.domains,
        payloadChars: system.length,
        timings: {
          authMs: tAuth - t0,
          intentMs: tIntent - tAuth,
          temporalMs: tTemporal - tIntent,
          contextFetchMs: tContextEnd - tContextStart,
          contextAssemblyMs: tAssemblyEnd - tAssemblyStart,
          aiGenerationMs: tAiEnd - tAiStart,
          totalMs: tAiEnd - t0,
        },
      })
    );

    let responseMessage = result.data;
    let responseSuggestedActions: OrbitSuggestedAction[] | undefined = undefined;

    // 1. Single-pass structured entity extraction from primary LLM response
    const structuredMutations = parseStructuredLlmResponse(
      result.data,
      currentActiveContext,
      effectiveDate
    );

    // 2. What they told Orbit about themselves. Only what was really saved is shown in the chat.
    const answer = readAnswer(result.data);
    const { change: memoryChange, note: memory } = await saveMemory(answer);

    // If LLM returned structured mutations, use them as primary source of truth!
    // Otherwise, execute the deterministic fallback mutations (parsedMutations)
    const mutationsToExecute =
      structuredMutations && structuredMutations.length > 0
        ? // The model's format has no water or steps, so those come from the user's own words.
          [...structuredMutations, ...(parsedMutations as ParsedMutation[]).filter((m) => m.type === "LOG_RITUAL")]
        : // "I don't eat eggs" is about them. It must not fall through and be logged as a meal.
          (parsedMutations as ParsedMutation[]).filter(
            (m) => m.type === "LOG_RITUAL" || memoryChange.remember.length === 0 || /\b(log|add|track|record|save|ate|had|did)\b/i.test(latestUserMessage)
          );

    const mutationResults: Array<{ actionExecuted?: any; executedNote?: string; question?: string }> = [];
    if (mutationsToExecute.length > 0 && userId) {
      for (const mutation of mutationsToExecute) {
        if (mutation.type === "CLARIFICATION_NEEDED") continue;
        const mutResult = await executeMutation(
          userId,
          mutation as any,
          currentActiveContext,
          effectiveDate
        );
        mutationResults.push(mutResult);
        if (mutResult.actionExecuted) {
          executedActions.push(mutResult.actionExecuted);
        }
        currentActiveContext = mutResult.updatedContext;

        if (mutResult.actionExecuted?.status === "success") {
          executedNotes.push(mutResult.executedNote);
        } else if (mutResult.actionExecuted?.status === "failed") {
          failedNotes.push(
            mutResult.executedNote ||
            `Unable to save your ${mutResult.actionExecuted.domain}: ${mutResult.actionExecuted.details?.error || "Database error"}.`
          );
        }
      }
    }

    const successfulActions = executedActions.filter((a) => a.status === "success");
    const failedActions = executedActions.filter((a) => a.status === "failed");

    // If all executed actions failed, return failure response immediately
    if (executedActions.length > 0 && successfulActions.length === 0) {
      const failMsg = failedNotes.join(" ") || "Unable to save your updates. Please try again.";
      const firstFailed = failedActions[0];
      return makeOrbitResponse({
        message: failMsg,
        reply: failMsg,
        action_executed: executedActions.length === 1 ? executedActions[0] : (executedActions as any),
        actions_executed: executedActions.length > 1 ? executedActions : undefined,
        suggested_actions: [
          { label: "Retry", prompt: `Retry saving the ${firstFailed?.domain || "update"}` },
        ],
        activeContext: currentActiveContext,
        memory,
      });
    }

    // Only what was really saved. A change the model merely claims in its reply is never passed on.
    const responseActionExecuted: OrbitActionExecuted | OrbitActionExecuted[] | null =
      executedActions.length === 1
        ? executedActions[0]
        : executedActions.length > 1
        ? executedActions
        : null;

    // Check if model emitted JSON format
    responseMessage = replyOf(result.data) || executedNotes.join(" ") || "I lost my words there. Say that once more?";

    // Steps that were not added (the day is watch-synced) must not be reported as logged.
    const forced = forcedReply(mutationResults);
    if (forced) responseMessage = forced;

    // Cardio with no time or distance was not saved, so ask instead of saying it was.
    const questions = mutationResults.flatMap((r) => r.question ?? []);
    if (questions.length > 0) responseMessage = [...executedNotes, ...questions].join(" ");

    // Contextual suggestion generation
    responseSuggestedActions = generateContextualSuggestions({
      orbitContext,
      activeContext: currentActiveContext,
      latestUserMessage,
      reply: responseMessage,
      fromModel: answer?.suggested_actions,
      actionExecuted: (Array.isArray(responseActionExecuted) ? responseActionExecuted[0] : responseActionExecuted) || undefined,
    });

    return makeOrbitResponse({
      message: responseMessage,
      reply: responseMessage,
      action_executed: responseActionExecuted ?? null,
      actions_executed: executedActions.length > 1 ? executedActions : undefined,
      suggested_actions: safeSuggestions(responseSuggestedActions, healthSensitive),
      activeContext: currentActiveContext,
      memory,
    });
  } catch (err: any) {
    console.error("[aria] AI invocation error:", err);

    // OFFLINE / FALLBACK GUARD: If AI call failed, execute deterministic mutations
    if (executedActions.length === 0 && parsedMutations.length > 0 && userId) {
      for (const mutation of parsedMutations) {
        if (mutation.type === "CLARIFICATION_NEEDED") continue;
        const mutResult = await executeMutation(
          userId,
          mutation as any,
          currentActiveContext,
          effectiveDate
        );
        if (mutResult.actionExecuted) {
          executedActions.push(mutResult.actionExecuted);
        }
        currentActiveContext = mutResult.updatedContext;
      }
    }

    const fallbackActionExecuted: OrbitActionExecuted | OrbitActionExecuted[] | null =
      executedActions.length === 1
        ? executedActions[0]
        : executedActions.length > 1
        ? executedActions
        : null;

    const isRateOrTokenError = (
      err?.code === "RATE_LIMITED" ||
      err?.status === 413 ||
      err?.status === 429 ||
      /request\s+too\s+large/i.test(err?.message || "") ||
      /rate_limit_exceeded/i.test(err?.message || "") ||
      /tokens?\s+per\s+minute/i.test(err?.message || "") ||
      /\bTPM\b/.test(err?.message || "")
    );

    if (isRateOrTokenError) {
      console.warn("[aria] Primary attempt hit token/rate limit. Retrying with ultra-trimmed context on fallback models...");
      try {
        const trimmedHistory = (cleanedMessages || []).slice(-2).map((m: any) => ({
          role: m.role as "user" | "assistant",
          content: typeof m.content === "string" ? m.content.slice(0, 300) : "",
        }));

        // Keep the action schema intact; cut context down to ~3.3k chars, plus what Orbit remembers (it may hold an allergy).
        const ultraCompactSystem = fitSystemPrompt(
          contextBlock,
          actionDirectives,
          actionDirectives.length + 3300 + remembered.length,
          "\n\n[Context truncated for token recovery. Provide direct coaching.]"
        );

        const fallbackChain = TEXT_RECOVERY_FALLBACK;
        const fallbackResult = await callTextWithFallback(fallbackChain, {
          messages: [
            { role: "system", content: ultraCompactSystem },
            ...trimmedHistory,
          ],
          maxTokens: 1024,
          temperature: 0.65,
          jsonMode: true,
          feature: "aria_fallback",
        });

        const firstAction = Array.isArray(fallbackActionExecuted)
          ? fallbackActionExecuted[0]
          : fallbackActionExecuted;
        const fallbackSuggestions = generateContextualSuggestions({
          orbitContext,
          activeContext: currentActiveContext,
          latestUserMessage,
          reply: replyOf(fallbackResult.data),
          actionExecuted: firstAction || undefined,
        });

        return makeOrbitResponse({
          message: replyOf(fallbackResult.data) || AI_FAILED,
          memory: (await saveMemory(readAnswer(fallbackResult.data))).note,
          action_executed: fallbackActionExecuted ?? null,
          actions_executed: executedActions.length > 1 ? executedActions : undefined,
          suggested_actions: safeSuggestions(fallbackSuggestions, healthSensitive),
          activeContext: currentActiveContext,
        });
      } catch (retryErr: any) {
        console.warn("[aria] Groq fallback retry failed, checking Gemini fallback:", retryErr?.message);
        const geminiReply = await callGeminiTextFallback(
          `System: ${system.slice(0, 3600 + remembered.length)}\n\nUser: ${latestUserMessage}`
        );
        if (geminiReply) {
          const firstAction = Array.isArray(fallbackActionExecuted)
            ? fallbackActionExecuted[0]
            : fallbackActionExecuted;
          const geminiSuggestions = generateContextualSuggestions({
            orbitContext,
            activeContext: currentActiveContext,
            latestUserMessage,
            reply: replyOf(geminiReply),
            actionExecuted: firstAction || undefined,
          });

          return makeOrbitResponse({
            message: replyOf(geminiReply) || AI_FAILED,
            memory: (await saveMemory(readAnswer(geminiReply))).note,
            action_executed: fallbackActionExecuted ?? null,
            actions_executed: executedActions.length > 1 ? executedActions : undefined,
            suggested_actions: safeSuggestions(geminiSuggestions, healthSensitive),
            activeContext: currentActiveContext,
          });
        }
      }
    }

    const tAiEnd = Date.now();
    console.error("[aria] AI error:", err?.code, err?.message);
    console.info(
      JSON.stringify({
        type: "aria_timing",
        intent: classifiedIntent.intent,
        temporalScope: requirements.temporalScope,
        domains: requirements.domains,
        status: "error",
        errorCode: err?.code ?? "UNKNOWN",
        timings: {
          contextFetchMs: tContextEnd - tContextStart,
          aiGenerationMs: tAiEnd - tAiStart,
          totalMs: tAiEnd - t0,
        },
      })
    );
    return NextResponse.json({ error: AI_FAILED }, { status: 500 });
  }
}
