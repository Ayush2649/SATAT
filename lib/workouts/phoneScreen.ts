/** Which of Train's screens a phone shows. Computers show everything at once and do not use this. */

export type PhoneMode = "home" | "live" | "list" | "summary";

/**
 * `mode` is what was asked for; what is really open decides. A workout that
 * cannot be done one exercise at a time (a past day, a saved one, only cardio)
 * opens as the full list, and with nothing open there is only the home.
 */
export function phoneScreenFor(
  mode: PhoneMode,
  at: { showingTodaySummary: boolean; hasAnything: boolean; canLive: boolean },
): PhoneMode {
  if (at.showingTodaySummary) return mode === "list" || mode === "summary" ? "summary" : "home";
  if (mode === "live") return at.canLive ? "live" : at.hasAnything ? "list" : "home";
  return mode === "summary" ? "home" : mode;
}
