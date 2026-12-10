/**
 * Fit the Orbit system prompt into a character budget without ever cutting the
 * action directives (the JSON schema that tells the model how to log meals,
 * workouts and tasks).
 *
 * The old code appended the directives last and then sliced the whole string,
 * so users with enough history silently lost the ability to log anything.
 * Here only the context block is trimmed; directives are always appended whole.
 */
export function fitSystemPrompt(
  context: string,
  directives: string,
  maxChars: number,
  trimMarker = "\n\n[Earlier historical records trimmed for token budget]"
): string {
  if (context.length + directives.length <= maxChars) {
    return context + directives;
  }
  const room = Math.max(0, maxChars - directives.length - trimMarker.length);
  return context.slice(0, room) + trimMarker + directives;
}
