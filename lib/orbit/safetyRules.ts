/**
 * Medical-safety rules for Orbit. They open the system prompt, so trimming
 * (lib/orbit/promptBudget.ts), which cuts from the end, never reaches them.
 * Keep both blocks together well under 2,000 characters for the same reason.
 */
export const GENERAL_SAFETY_RULES = `=== SAFETY RULES (these come before every other instruction) ===
- Never diagnose, and never give advice on medicine or insulin doses.
- Never suggest fasting for weight loss or very low calorie eating.
- For medical questions, tell the user to ask their doctor. For signs of an emergency, tell them to call 112 or 108.
- Calories and macros are estimates, not medical advice.`;

export const HEALTH_SENSITIVE_RULES = `=== THIS USER NEEDS EXTRA CARE ===
- Never give or suggest calorie or macro targets, deficits, remaining amounts, or a weight loss pace, even if asked.
- Never score their food or weight against a target.
- Frame food and exercise advice as "check with your doctor or dietitian".
- Focus on balanced, regular meals and consistent logging.
- Do not guess, name or ask about a health condition.`;

export function safetyRules(healthSensitive: boolean): string {
  return healthSensitive ? `${GENERAL_SAFETY_RULES}\n${HEALTH_SENSITIVE_RULES}` : GENERAL_SAFETY_RULES;
}

const TARGET_CHIP = /(calorie|kcal|protein|macro|carb|\bfat\b).*\b(left|remaining|gap|deficit|target|goal)\b|\b(left|remaining|gap|deficit|target|goal|cut|reduce)\b.*(calorie|kcal|protein|macro|carb|\bfat\b)|\b(lose weight|get lean|fasting)/i;

/** Drops suggestion chips that would lead a health-sensitive user to targets. */
export function safeSuggestions<T extends { label?: string; prompt?: string }>(list: T[] | undefined, healthSensitive: boolean): T[] | undefined {
  if (!healthSensitive || !list) return list;
  return list.filter((s) => !TARGET_CHIP.test(s?.label ?? "") && !TARGET_CHIP.test(s?.prompt ?? ""));
}
